/**
 * ActivityScreen — render smoke. Same pattern as ActionRow.test.tsx
 * (avoids deep tree inspection that can trigger Jest teardown races).
 * The activity and wallet stores are mocked at the module boundary;
 * the network store is the real one, because the screen shows only the
 * entries of its `executionChainId`. Real coverage for the data layer
 * lives in `stores/__tests__/activityStore.test.ts` and physical-device
 * smoke testing.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { useNetworkStore } from '../../../stores/networkStore';

type ActivityPhase = 'idle' | 'loading' | 'loaded' | 'error';
type Entry = {
  txHash: string;
  chainId: bigint;
  chainName: string;
  from: string;
  to: string;
  valueFormatted: string;
  timestamp: bigint;
  timeAgo: string;
  status?: 'pending' | 'confirmed' | 'failed';
};

const mockFetch = jest.fn(async () => undefined);
const mockAbort = jest.fn();
const mockWalletRefresh = jest.fn(async () => undefined);
let mockActivityState: {
  phase: ActivityPhase;
  entries: Entry[];
  error: string | undefined;
} = { phase: 'idle', entries: [], error: undefined };
let mockWalletAddress: string | undefined;

let mockFocused = true;
let mockInFlight: { abort: jest.Mock } | undefined;
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void | (() => void)) => {
    cb();
  },
  useIsFocused: () => mockFocused,
}));

jest.mock('../../../stores/activityStore', () => ({
  useActivityStore: Object.assign(
    (selector: (s: unknown) => unknown) =>
      selector({
        phase: mockActivityState.phase,
        entries: mockActivityState.entries,
        error: mockActivityState.error,
        fetch: mockFetch,
      }),
    {
      getState: () => ({ inFlight: mockInFlight }),
    },
  ),
}));

jest.mock('../../../stores/walletStore', () => ({
  useWalletStore: Object.assign(
    (selector: (s: unknown) => unknown) =>
      selector({ address: mockWalletAddress }),
    {
      getState: () => ({ refresh: mockWalletRefresh }),
    },
  ),
}));

const mockTransactionRow = jest.fn((_props: { entry: Entry }) => null);
jest.mock('../../../components/TransactionRow', () => ({
  TransactionRow: (props: { entry: Entry }) => mockTransactionRow(props),
}));

jest.mock('../../../components/Toast', () => ({
  toast: { error: jest.fn(), info: jest.fn(), success: jest.fn() },
}));

function loadScreen(): React.ComponentType {
  return (
    require('../ActivityScreen') as { default: React.ComponentType }
  ).default;
}

describe('ActivityScreen', () => {
  beforeEach(() => {
    mockFetch.mockClear();
    mockAbort.mockClear();
    mockFocused = true;
    mockInFlight = undefined;
    mockWalletRefresh.mockClear();
    mockTransactionRow.mockClear();
    mockActivityState = { phase: 'idle', entries: [], error: undefined };
    // The fixtures below sit on Sepolia.
    useNetworkStore.setState({ executionChainId: 11155111n });
    mockWalletAddress = '0x6f7c8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f';
    // No jest.resetModules() here (same call is disabled in
    // SettingsScreen.test.tsx): a fresh module registry gives the screen a
    // second `react` copy, and the deferred render then crashes on a null
    // hooks dispatcher when the global afterEach flushes it inside act().
    // The store mocks read mockActivityState lazily at render time, so
    // module re-instantiation buys nothing.
  });

  it('renders the idle phase (Spinner) without throwing', () => {
    const Screen = loadScreen();
    expect(() => renderer.create(<Screen />)).not.toThrow();
  });

  it('renders the loaded-empty state without throwing', () => {
    mockActivityState = { phase: 'loaded', entries: [], error: undefined };
    const Screen = loadScreen();
    expect(() => renderer.create(<Screen />)).not.toThrow();
  });

  it('renders the error state without throwing', () => {
    mockActivityState = {
      phase: 'error',
      entries: [],
      error: 'rpc unreachable',
    };
    const Screen = loadScreen();
    expect(() => renderer.create(<Screen />)).not.toThrow();
  });

  it('renders the loaded-with-rows state without throwing', () => {
    mockActivityState = {
      phase: 'loaded',
      entries: [
        {
          txHash: '0xpending',
          chainId: 11155111n,
          chainName: 'Sepolia',
          from: '0x6f7c8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f',
          to: '0xaaaa1111bbbb2222cccc3333dddd4444eeee5555',
          valueFormatted: '0.001 ETH',
          timestamp: 1_700_000_000n,
          timeAgo: 'Pending',
        },
      ],
      error: undefined,
    };
    const Screen = loadScreen();
    expect(() => renderer.create(<Screen />)).not.toThrow();
  });

  it('lists only the entries of the selected chain from the all-chain store', async () => {
    const row = (txHash: string, chainId: bigint, chainName: string): Entry => ({
      txHash,
      chainId,
      chainName,
      from: '0x6f7c8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f',
      to: '0xaaaa1111bbbb2222cccc3333dddd4444eeee5555',
      valueFormatted: '0.001 ETH',
      timestamp: 1_700_000_000n,
      timeAgo: '1m ago',
      status: 'confirmed',
    });
    mockActivityState = {
      phase: 'loaded',
      entries: [
        row('0xsepolia', 11155111n, 'Sepolia'),
        row('0xbase', 8453n, 'Base'),
      ],
      error: undefined,
    };
    const Screen = loadScreen();
    await act(async () => {
      renderer.create(<Screen />);
    });
    const listed = mockTransactionRow.mock.calls.map(([p]) => p.entry.txHash);
    expect(new Set(listed)).toEqual(new Set(['0xsepolia']));
  });

  it('auto-polls while an entry is pending and refreshes wallet balance once confirmed', async () => {
    jest.useFakeTimers();
    try {
      mockActivityState = {
        phase: 'loaded',
        entries: [
          {
            txHash: '0xpending',
            chainId: 11155111n,
            chainName: 'Sepolia',
            from: '0x6f7c8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f',
            to: '0xaaaa1111bbbb2222cccc3333dddd4444eeee5555',
            valueFormatted: '0.001 ETH',
            timestamp: 1_700_000_000n,
            timeAgo: 'Pending',
            status: 'pending',
          },
        ],
        error: undefined,
      };
      const Screen = loadScreen();
      let tree!: renderer.ReactTestRenderer;
      await act(async () => {
        tree = renderer.create(<Screen />);
      });
      mockFetch.mockClear();

      await act(async () => {
        jest.advanceTimersByTime(5_000);
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockWalletRefresh).not.toHaveBeenCalled();

      mockActivityState = {
        ...mockActivityState,
        entries: [{ ...mockActivityState.entries[0], status: 'confirmed', timeAgo: '1m ago' }],
      };
      await act(async () => {
        tree.update(<Screen />);
      });
      expect(mockWalletRefresh).toHaveBeenCalledTimes(1);

      mockFetch.mockClear();
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(mockFetch).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  // The tab stays mounted while another tab is shown: without focus the
  // pending poll must not run, and a tick never overlaps a fetch in flight.
  describe('pending poll guards', () => {
    const PENDING: Entry = {
      txHash: '0xpending',
      chainId: 11155111n,
      chainName: 'Sepolia',
      from: '0x6f7c8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f',
      to: '0xaaaa1111bbbb2222cccc3333dddd4444eeee5555',
      valueFormatted: '0.001 ETH',
      timestamp: 1_700_000_000n,
      timeAgo: 'Pending',
      status: 'pending',
    };

    async function mountPending(): Promise<void> {
      mockActivityState = { phase: 'loaded', entries: [PENDING], error: undefined };
      const Screen = loadScreen();
      await act(async () => {
        renderer.create(<Screen />);
      });
      mockFetch.mockClear();
    }

    it('does not poll without focus', async () => {
      jest.useFakeTimers();
      try {
        mockFocused = false;
        await mountPending();
        await act(async () => {
          jest.advanceTimersByTime(15_000);
        });
        expect(mockFetch).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('skips a tick while a fetch is in flight', async () => {
      jest.useFakeTimers();
      try {
        mockInFlight = { abort: mockAbort };
        await mountPending();
        await act(async () => {
          jest.advanceTimersByTime(5_000);
        });
        expect(mockFetch).not.toHaveBeenCalled();

        mockInFlight = undefined;
        await act(async () => {
          jest.advanceTimersByTime(5_000);
        });
        expect(mockFetch).toHaveBeenCalledTimes(1);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
