/**
 * WalletScreen — wallet home: the `Assets` list, the hero with its
 * distribution legend, the network filter sheet, entry into `Send` from an
 * asset row, and the `Activity` segment: lazy history loading, the
 * focus-guarded pending poll, day groups, and the landing after a send.
 *
 * `useWallet` is mocked so each test sets the balance directly. The network
 * store is the real one (spied setters keep the real behaviour), and so is
 * the activity store: its `fetch()` is wrapped by a spy that calls the real
 * one, which reaches the mocked `WalletHandle.getTransactionHistory`.
 *
 * Navigation is mocked with route params tests can replace and a focus flag
 * tests can flip. The landing after a send on the real navigators is
 * covered by `navigation/__tests__/sendLanding.test.tsx`; the landing
 * tests here only pin down how this screen treats the params it is given.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type { TransactionHistoryEntry } from 'react-native-rustok-bridge';
import WalletScreen from '../WalletScreen';
import { TransactionRow } from '../../../components/TransactionRow';
import { mount } from '../../../testing/mount';
import { useWallet } from '../../../hooks/useWallet';
import { useActivityStore } from '../../../stores/activityStore';
import { useNetworkStore, type PortfolioFilter } from '../../../stores/networkStore';

jest.mock('../../../hooks/useWallet', () => ({
  useWallet: jest.fn(),
}));

const mockGetTransactionHistory = jest.fn(
  async (_opts?: unknown): Promise<{
    transactions: TransactionHistoryEntry[];
    errors: string[];
  }> => ({ transactions: [], errors: [] }),
);
jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: () => ({
    getTransactionHistory: mockGetTransactionHistory,
    setChainId: jest.fn(async () => undefined),
  }),
}));

const mockNavigate = jest.fn();
let mockRouteParams: { segment?: 'assets' | 'activity' } | undefined;
let mockFocused = true;
// One object for every render, as the navigator gives a screen.
const mockNavigation = {
  navigate: mockNavigate,
  goBack: jest.fn(),
};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ key: 'Wallet', name: 'Wallet', params: mockRouteParams }),
  useIsFocused: () => mockFocused,
}));

const mockedUseWallet = jest.mocked(useWallet);
const refresh = jest.fn(() => Promise.resolve());

const real = useNetworkStore.getState();
let setExecutionChainIdSpy: jest.Mock<void, [bigint]>;
let setShowTestnetsSpy: jest.Mock<void, [boolean]>;
// Captured once: a spy installed with `jest.spyOn` on the state object
// would be copied into the next state object by the store's own `set()`.
const realFetch = useActivityStore.getState().fetch;
let fetchSpy: jest.Mock<Promise<void>, []>;

const ETH = 1_000_000_000_000_000_000n;

const NAMES: Record<string, [string, boolean]> = {
  '1': ['Ethereum', false],
  '42161': ['Arbitrum One', false],
  '8453': ['Base', false],
  '10': ['Optimism', false],
  '324': ['zkSync Era', false],
  '11155111': ['Sepolia', true],
  '421614': ['Arbitrum Sepolia', true],
};

/** Balance from `[chainId, wei]` pairs; `failed` chains are left out of `chains`, as Rust does. */
function balanceOf(
  totalWei: bigint,
  entries: ReadonlyArray<readonly [bigint, bigint]>,
  failed: ReadonlyArray<bigint> = [],
) {
  return {
    totalWei: totalWei.toString(),
    approximateTotalFormatted: '',
    chains: entries.map(([chainId, wei]) => {
      const [chainName, testnet] = NAMES[chainId.toString()] ?? ['Unknown', false];
      return {
        chainId,
        chainName,
        balanceWei: wei.toString(),
        balanceFormatted: '',
        testnet,
      };
    }),
    errors: failed.map((id) => `${id.toString()}: down`),
    failedChainIds: [...failed],
  };
}

/**
 * Base 3 ETH, Ethereum 1 ETH, Arbitrum One and zkSync Era empty, Optimism
 * failed, Sepolia 5 ETH. Mainnet total 4 ETH.
 */
const MIXED = balanceOf(
  4n * ETH,
  [
    [1n, 1n * ETH],
    [42161n, 0n],
    [8453n, 3n * ETH],
    [324n, 0n],
    [11155111n, 5n * ETH],
    [421614n, 0n],
  ],
  [10n],
);

/** Every mainnet empty; only Sepolia holds funds. Mainnet total 0. */
const EMPTY_MAINNETS = balanceOf(0n, [
  [1n, 0n],
  [42161n, 0n],
  [8453n, 0n],
  [10n, 0n],
  [324n, 0n],
  [11155111n, 5n * ETH],
]);

function setWallet(balance: ReturnType<typeof balanceOf> | undefined) {
  mockedUseWallet.mockReturnValue({
    phase: 'unlocked',
    address: '0x97beed7ff45dfe2d5802686821a0196070cf1951',
    balance,
    error: undefined,
    refresh,
  });
}

function setFilter(filter: PortfolioFilter, showTestnets = false) {
  useNetworkStore.setState({ portfolioFilter: filter, showTestnets });
}

function byLabel(tree: renderer.ReactTestRenderer, label: string) {
  return tree.root.findByProps({ accessibilityLabel: label });
}

function hasLabel(tree: renderer.ReactTestRenderer, label: string): boolean {
  return tree.root.findAllByProps({ accessibilityLabel: label }).length > 0;
}

/** Every string rendered in the tree (host nodes only, so each once). */
function texts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string')
    .map((n) => String(n.props.children));
}

async function press(tree: renderer.ReactTestRenderer, label: string) {
  await act(async () => {
    byLabel(tree, label).props.onPress();
  });
}

describe('WalletScreen', () => {
  beforeEach(() => {
    mockedUseWallet.mockReset();
    mockNavigate.mockReset();
    mockGetTransactionHistory.mockReset();
    mockGetTransactionHistory.mockResolvedValue({ transactions: [], errors: [] });
    mockRouteParams = undefined;
    mockFocused = true;
    useActivityStore.setState({
      phase: 'idle',
      entries: [],
      errors: [],
      error: undefined,
      inFlight: undefined,
    });
    refresh.mockClear();
    setExecutionChainIdSpy = jest.fn((id: bigint) => real.setExecutionChainId(id));
    setShowTestnetsSpy = jest.fn((show: boolean) => real.setShowTestnets(show));
    useNetworkStore.setState({
      setExecutionChainId: setExecutionChainIdSpy,
      setShowTestnets: setShowTestnetsSpy,
    });
    real.setExecutionChainId(1n);
    setFilter('all');
    fetchSpy = jest.fn(() => realFetch());
    useActivityStore.setState({ fetch: fetchSpy });
    setWallet(MIXED);
  });

  it('lists funded chains largest first, then failed chains, with zeros collapsed', async () => {
    const tree = await mount(<WalletScreen />);
    const rows = tree.root
      .findAllByProps({ accessibilityRole: 'button' })
      // Host nodes only: each Pressable also matches as its composite.
      .filter((n) => typeof n.type === 'string')
      .map((n) => String(n.props.accessibilityLabel))
      .filter((l) => l.startsWith('Ether on ') || l.startsWith('Zero balances'));
    expect(rows).toEqual([
      'Ether on Base',
      'Ether on Ethereum',
      'Ether on Optimism',
      'Zero balances (2)',
    ]);
    expect(texts(tree)).not.toContain('Testnets · not counted in total');
  });

  it('expands the zero balances accordion', async () => {
    const tree = await mount(<WalletScreen />);
    expect(hasLabel(tree, 'Ether on Arbitrum One')).toBe(false);

    await press(tree, 'Zero balances (2)');

    expect(hasLabel(tree, 'Ether on Arbitrum One')).toBe(true);
    expect(hasLabel(tree, 'Ether on zkSync Era')).toBe(true);
  });

  it('a failed chain shows "Couldn\'t refresh" and does not open Send', async () => {
    const tree = await mount(<WalletScreen />);
    const optimism = byLabel(tree, 'Ether on Optimism');
    expect(
      optimism
        .findAll((n) => typeof n.props.children === 'string')
        .map((n) => n.props.children),
    ).toContain("Couldn't refresh");
    expect(optimism.props.disabled).toBe(true);

    await press(tree, 'Ether on Optimism');

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(setExecutionChainIdSpy).not.toHaveBeenCalled();
  });

  it('tapping a healthy row sets the execution chain and opens Send on it', async () => {
    const tree = await mount(<WalletScreen />);

    await press(tree, 'Ether on Base');

    expect(setExecutionChainIdSpy).toHaveBeenCalledWith(8453n);
    expect(useNetworkStore.getState().executionChainId).toBe(8453n);
    expect(mockNavigate).toHaveBeenCalledWith('Send', { chainId: '8453' });
  });

  it('a zero mainnet total shows no distribution bar or legend, no NaN, and flat zeros', async () => {
    setWallet(EMPTY_MAINNETS);
    const tree = await mount(<WalletScreen />);

    expect(hasLabel(tree, 'Network distribution')).toBe(false);
    expect(
      tree.root.findAll((n) => /%$/.test(String(n.props.accessibilityLabel))),
    ).toHaveLength(0);
    expect(texts(tree).join(' ')).not.toMatch(/NaN/);
    expect(hasLabel(tree, 'Ether on Ethereum')).toBe(true);
    expect(
      tree.root.findAll((n) =>
        String(n.props.accessibilityLabel).startsWith('Zero balances'),
      ),
    ).toHaveLength(0);
  });

  it('a legend button filters to its chain and a second tap returns to all', async () => {
    const tree = await mount(<WalletScreen />);
    expect(hasLabel(tree, 'Network distribution')).toBe(true);

    await press(tree, 'Base 75%');
    expect(useNetworkStore.getState().portfolioFilter).toBe('eip155:8453');
    expect(hasLabel(tree, 'Ether on Ethereum')).toBe(false);
    expect(hasLabel(tree, 'Ether on Base')).toBe(true);

    await press(tree, 'Base 75%');
    expect(useNetworkStore.getState().portfolioFilter).toBe('all');
    expect(hasLabel(tree, 'Ether on Ethereum')).toBe(true);
  });

  it('a single-chain filter shows that chain in the hero', async () => {
    setFilter('eip155:8453');
    const tree = await mount(<WalletScreen />);
    expect(texts(tree)).not.toContain('Total · mainnets only');
    expect(byLabel(tree, 'Balance amount').props.children).toBe('3.000000');
  });

  // A failed chain's balance is unknown: never shown as zero.
  it('a filter on a failed chain shows a dash in the hero, not zero', async () => {
    setFilter('eip155:10');
    const tree = await mount(<WalletScreen />);
    expect(byLabel(tree, 'Balance amount').props.children).toBe('—');
  });

  it('the network sheet tile of a failed chain says it could not refresh', async () => {
    const tree = await mount(<WalletScreen />);
    const tile = byLabel(tree, 'Optimism');
    const tileTexts = tile
      .findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string')
      .map((n) => String(n.props.children));
    expect(tileTexts).toContain("Couldn't refresh");
    expect(tileTexts.join(' ')).not.toMatch(/\bETH\b/);
  });

  it('the hero offers a retry when a shown chain failed', async () => {
    const tree = await mount(<WalletScreen />);
    expect(texts(tree)).toContain("Partial — Optimism didn't respond");

    await press(tree, 'Retry balance refresh');

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the retry line under a filter on a healthy chain', async () => {
    setFilter('eip155:8453');
    const tree = await mount(<WalletScreen />);
    expect(texts(tree)).toContain("Partial — Optimism didn't respond");
  });

  it('shows no retry line when no visible chain failed', async () => {
    // Only the hidden Arbitrum Sepolia failed.
    setWallet(balanceOf(1n * ETH, [[1n, 1n * ETH]], [421614n]));
    const tree = await mount(<WalletScreen />);
    expect(hasLabel(tree, 'Retry balance refresh')).toBe(false);
  });

  it('Show testnets in the sheet calls setShowTestnets and reveals the testnet section', async () => {
    const tree = await mount(<WalletScreen />);
    expect(hasLabel(tree, 'Ether on Sepolia')).toBe(false);

    await act(async () => {
      tree.root
        .findAllByProps({ accessibilityLabel: 'Show testnets' })[0]!
        .props.onValueChange(true);
    });

    expect(setShowTestnetsSpy).toHaveBeenCalledWith(true);
    expect(texts(tree)).toContain('Testnets · not counted in total');
    expect(hasLabel(tree, 'Ether on Sepolia')).toBe(true);
    expect(hasLabel(tree, 'Ether on Arbitrum Sepolia')).toBe(true);
  });

  it('a sheet tile sets the filter', async () => {
    const tree = await mount(<WalletScreen />);
    await press(tree, 'Ethereum');
    expect(useNetworkStore.getState().portfolioFilter).toBe('eip155:1');
    await press(tree, 'All networks');
    expect(useNetworkStore.getState().portfolioFilter).toBe('all');
  });

  it('opening and pull-to-refresh refresh the wallet only, with no history calls', async () => {
    const tree = await mount(<WalletScreen />);

    await act(async () => {
      await tree.root.findByProps({ refreshing: false }).props.onRefresh();
    });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(mockGetTransactionHistory).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shows the load error with a retry while no balance has arrived', async () => {
    mockedUseWallet.mockReturnValue({
      phase: 'unlocked',
      address: undefined,
      balance: undefined,
      error: 'rpc 503',
      refresh,
    });
    const tree = await mount(<WalletScreen />);
    expect(texts(tree)).toContain('rpc 503');
    await press(tree, 'Retry loading balance');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  // After a failed in-place refresh the previous balance stays on screen
  // with a mark next to it; a successful refresh removes the mark.
  it('marks a failed refresh next to the kept balance until a refresh succeeds', async () => {
    const tree = await mount(<WalletScreen />);
    expect(hasLabel(tree, 'Balance refresh failed, retry')).toBe(false);

    mockedUseWallet.mockReturnValue({
      phase: 'unlocked',
      address: '0x97beed7ff45dfe2d5802686821a0196070cf1951',
      balance: MIXED,
      error: 'rpc 503',
      refresh,
    });
    await act(async () => {
      tree.update(<WalletScreen />);
    });
    expect(hasLabel(tree, 'Balance refresh failed, retry')).toBe(true);
    expect(byLabel(tree, 'Balance amount').props.children).toBe('4.000000');

    await press(tree, 'Balance refresh failed, retry');
    expect(refresh).toHaveBeenCalledTimes(1);

    setWallet(MIXED);
    await act(async () => {
      tree.update(<WalletScreen />);
    });
    expect(hasLabel(tree, 'Balance refresh failed, retry')).toBe(false);
    expect(byLabel(tree, 'Balance amount').props.children).toBe('4.000000');
  });

  describe('Activity segment', () => {
    const SELF = '0x97beed7ff45dfe2d5802686821a0196070cf1951';
    // Local wall-clock "now" for the day-group tests.
    const NOW = new Date(2026, 11, 1, 12, 0, 0);

    function tx(
      hash: string,
      chainId: bigint,
      at: Date,
      status: 'pending' | 'confirmed' = 'confirmed',
    ): TransactionHistoryEntry {
      return {
        txHash: hash,
        chainId,
        chainName: NAMES[chainId.toString()]?.[0] ?? 'Unknown',
        from: SELF,
        to: '0xaaaa1111bbbb2222cccc3333dddd4444eeee5555',
        valueFormatted: '0.01 ETH',
        timestamp: BigInt(Math.floor(at.getTime() / 1000)),
        timeAgo: '',
        status,
        direction: 'sent',
      };
    }

    function history(...transactions: TransactionHistoryEntry[]) {
      mockGetTransactionHistory.mockResolvedValue({ transactions, errors: [] });
    }

    function shownHashes(tree: renderer.ReactTestRenderer): string[] {
      return tree.root
        .findAllByType(TransactionRow)
        .map((n) => (n.props.entry as TransactionHistoryEntry).txHash);
    }

    async function tick(ms: number) {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    }

    afterEach(() => {
      jest.useRealTimers();
    });

    it('switching to Activity loads the history once; Assets never does', async () => {
      const tree = await mount(<WalletScreen />);
      expect(mockGetTransactionHistory).not.toHaveBeenCalled();

      await press(tree, 'Activity tab');
      expect(mockGetTransactionHistory).toHaveBeenCalledTimes(1);

      // Tapping the open segment again does not reload.
      await press(tree, 'Activity tab');
      expect(mockGetTransactionHistory).toHaveBeenCalledTimes(1);

      await press(tree, 'Assets tab');
      await act(async () => {
        await tree.root.findByProps({ refreshing: false }).props.onRefresh();
      });
      expect(mockGetTransactionHistory).toHaveBeenCalledTimes(1);
    });

    it('pull-to-refresh on Activity refreshes the wallet and the history', async () => {
      const tree = await mount(<WalletScreen />);
      await press(tree, 'Activity tab');
      refresh.mockClear();

      await act(async () => {
        await tree.root.findByProps({ refreshing: false }).props.onRefresh();
      });

      expect(refresh).toHaveBeenCalledTimes(1);
      expect(mockGetTransactionHistory).toHaveBeenCalledTimes(2);
    });

    it('shows up to six entries under Today, Yesterday and Earlier', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(NOW);
      history(
        tx('0xt1', 1n, new Date(2026, 11, 1, 11, 0)),
        tx('0xt2', 8453n, new Date(2026, 11, 1, 0, 5)),
        tx('0xy1', 1n, new Date(2026, 10, 30, 23, 55)),
        tx('0xy2', 1n, new Date(2026, 10, 30, 0, 0)),
        tx('0xe1', 8453n, new Date(2026, 10, 29, 23, 59)),
        tx('0xe2', 1n, new Date(2026, 10, 20, 9, 0)),
        tx('0xe3', 1n, new Date(2026, 10, 19, 9, 0)),
        tx('0xe4', 1n, new Date(2026, 10, 18, 9, 0)),
      );
      const tree = await mount(<WalletScreen />);
      await press(tree, 'Activity tab');

      const headers = texts(tree).filter((t) =>
        ['Today', 'Yesterday', 'Earlier'].includes(t),
      );
      expect(headers).toEqual(['Today', 'Yesterday', 'Earlier']);
      expect(shownHashes(tree)).toEqual(['0xt1', '0xt2', '0xy1', '0xy2', '0xe1', '0xe2']);
    });

    it('applies the portfolio filter to the loaded entries without a new request', async () => {
      history(tx('0xeth', 1n, new Date()), tx('0xbase', 8453n, new Date()));
      const tree = await mount(<WalletScreen />);
      await press(tree, 'Activity tab');
      expect(shownHashes(tree)).toEqual(['0xeth', '0xbase']);

      await act(async () => {
        real.setPortfolioFilter('eip155:8453');
      });
      expect(shownHashes(tree)).toEqual(['0xbase']);
      expect(mockGetTransactionHistory).toHaveBeenCalledTimes(1);
    });

    it('the Recent activity link opens the full history screen', async () => {
      history(tx('0xa', 1n, new Date()));
      const tree = await mount(<WalletScreen />);
      expect(hasLabel(tree, 'Recent activity')).toBe(false);

      await press(tree, 'Activity tab');
      await press(tree, 'Recent activity');

      expect(mockNavigate).toHaveBeenCalledWith('RecentActivity');
    });

    it('shows the empty state when no entry is visible', async () => {
      const tree = await mount(<WalletScreen />);
      await press(tree, 'Activity tab');
      expect(texts(tree)).toContain('Nothing here yet');
      // Under All the copy does not speak of "this network".
      expect(texts(tree)).toContain('No transactions yet.');
      expect(texts(tree)).not.toContain('No transactions on this network.');
    });

    describe('history that did not load', () => {
      function historyWithErrors(errors: string[], ...transactions: TransactionHistoryEntry[]) {
        mockGetTransactionHistory.mockResolvedValue({ transactions, errors });
      }

      it('a filter on a chain whose history failed shows the failure, not an empty network', async () => {
        historyWithErrors(['Base: timeout'], tx('0xeth', 1n, new Date()));
        setFilter('eip155:8453');
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Activity tab');

        expect(texts(tree)).toContain("Couldn't load history for: Base");
        expect(texts(tree)).not.toContain('No transactions on this network.');
        expect(texts(tree)).not.toContain('Nothing here yet');
      });

      it('All names the chain that did not answer and still lists the others', async () => {
        historyWithErrors(['Optimism: timeout'], tx('0xeth', 1n, new Date()));
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Activity tab');

        expect(texts(tree)).toContain("Couldn't load history for: Optimism");
        expect(shownHashes(tree)).toEqual(['0xeth']);
      });

      it('All with nothing loaded says the other networks are empty', async () => {
        historyWithErrors(['Optimism: timeout']);
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Activity tab');

        expect(texts(tree)).toContain("Couldn't load history for: Optimism");
        expect(texts(tree)).toContain('No transactions on the other networks.');
      });

      it('an error that names no chain still shows a general line', async () => {
        historyWithErrors(['explorer unavailable']);
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Activity tab');

        expect(texts(tree)).toContain("Couldn't load history for some networks");
      });

      it('a single-network filter with no failure says that network has no transactions', async () => {
        historyWithErrors([], tx('0xeth', 1n, new Date()));
        setFilter('eip155:8453');
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Activity tab');

        expect(texts(tree)).toContain('No transactions on this network.');
      });

      it('a single-network filter with an error that names no chain does not claim that network is empty', async () => {
        historyWithErrors(['explorer unavailable'], tx('0xeth', 1n, new Date()));
        setFilter('eip155:8453');
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Activity tab');

        expect(texts(tree)).toContain("Couldn't load history for some networks");
        expect(texts(tree)).not.toContain('No transactions on this network.');
        expect(texts(tree)).not.toContain('Nothing here yet');
      });

      it('a hidden testnet failure shows nothing', async () => {
        historyWithErrors(['Sepolia: timeout']);
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Activity tab');

        expect(hasLabel(tree, 'History failed')).toBe(false);
        expect(texts(tree)).toContain('No transactions yet.');
      });
    });

    describe('pending poll', () => {
      async function openWithPending(): Promise<renderer.ReactTestRenderer> {
        jest.useFakeTimers();
        history(tx('0xpend', 1n, new Date(), 'pending'));
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Activity tab');
        mockGetTransactionHistory.mockClear();
        fetchSpy.mockClear();
        return tree;
      }

      it('polls every 5 s while focused on Activity with a pending entry', async () => {
        await openWithPending();
        // One tick per step: each fetch settles before the next tick.
        await tick(5_000);
        await tick(5_000);
        await tick(5_000);
        expect(fetchSpy).toHaveBeenCalledTimes(3);
        expect(mockGetTransactionHistory).toHaveBeenCalledTimes(3);
      });

      it('does not poll once the screen loses focus', async () => {
        const tree = await openWithPending();
        mockFocused = false;
        await act(async () => {
          tree.update(<WalletScreen />);
        });
        await tick(15_000);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(mockGetTransactionHistory).not.toHaveBeenCalled();
      });

      it('does not poll on Assets', async () => {
        const tree = await openWithPending();
        await press(tree, 'Assets tab');
        await tick(15_000);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(mockGetTransactionHistory).not.toHaveBeenCalled();
      });

      it('skips a tick while a fetch is in flight', async () => {
        await openWithPending();
        await act(async () => {
          useActivityStore.setState({ inFlight: new AbortController() });
        });
        await tick(5_000);
        expect(fetchSpy).not.toHaveBeenCalled();

        await act(async () => {
          useActivityStore.setState({ inFlight: undefined });
        });
        await tick(5_000);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
      });

      it('refreshes the balance once the last pending entry settles, then stops polling', async () => {
        await openWithPending();
        refresh.mockClear();
        history(tx('0xpend', 1n, new Date(), 'confirmed'));

        await tick(5_000);
        expect(refresh).toHaveBeenCalledTimes(1);

        fetchSpy.mockClear();
        await tick(15_000);
        expect(fetchSpy).not.toHaveBeenCalled();
      });
    });

    describe('landing after a send', () => {
      it('opens Activity and loads the history once per params object', async () => {
        mockRouteParams = { segment: 'activity' };
        const tree = await mount(<WalletScreen />);

        expect(byLabel(tree, 'Activity tab').props.accessibilityState).toEqual({
          selected: true,
        });
        expect(mockGetTransactionHistory).toHaveBeenCalledTimes(1);

        // A re-render with the same params object is not a new landing.
        await press(tree, 'Assets tab');
        await act(async () => {
          tree.update(<WalletScreen />);
        });
        expect(byLabel(tree, 'Activity tab').props.accessibilityState).toEqual({
          selected: false,
        });
        expect(mockGetTransactionHistory).toHaveBeenCalledTimes(1);
      });

      // Same mounted screen, a new params object with the same value: what
      // the real navigator hands over on a second send.
      it('a second landing with the same value opens Activity again', async () => {
        mockRouteParams = { segment: 'activity' };
        const tree = await mount(<WalletScreen />);
        await press(tree, 'Assets tab');

        mockRouteParams = { segment: 'activity' };
        await act(async () => {
          tree.update(<WalletScreen />);
        });

        expect(byLabel(tree, 'Activity tab').props.accessibilityState).toEqual({
          selected: true,
        });
        expect(mockGetTransactionHistory).toHaveBeenCalledTimes(2);
      });
    });
  });
});
