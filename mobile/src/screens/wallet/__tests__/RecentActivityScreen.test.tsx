/**
 * RecentActivityScreen — filter row, the always-shown footer, the
 * "Older transactions" link (direct address page or the chain chooser),
 * and the history requests: one on open, a focus-guarded pending poll that
 * skips ticks while a fetch is in flight, and no request on a filter change.
 *
 * The activity and network stores are the real ones. The history arrives
 * through the real `activityStore.fetch()` (wrapped by a spy) from the
 * mocked `WalletHandle.getTransactionHistory`.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Linking, ScrollView } from 'react-native';
import type { TransactionHistoryEntry } from 'react-native-rustok-bridge';
import RecentActivityScreen from '../RecentActivityScreen';
import { Modal } from '../../../components/Modal';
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

let mockFocused = true;
const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useIsFocused: () => mockFocused,
}));

const ADDRESS = '0x97beed7ff45dfe2d5802686821a0196070cf1951';
const mockedUseWallet = jest.mocked(useWallet);
const realFetch = useActivityStore.getState().fetch;
let fetchSpy: jest.Mock<Promise<void>, []>;
let openURL: jest.SpyInstance;

function tx(
  hash: string,
  chainId: bigint,
  status: 'pending' | 'confirmed' = 'confirmed',
): TransactionHistoryEntry {
  return {
    txHash: hash,
    chainId,
    chainName: '',
    from: ADDRESS,
    to: '0xaaaa1111bbbb2222cccc3333dddd4444eeee5555',
    valueFormatted: '0.01 ETH',
    timestamp: BigInt(Math.floor(Date.now() / 1000)),
    timeAgo: '',
    status,
    direction: 'sent',
  };
}

function history(...transactions: TransactionHistoryEntry[]) {
  mockGetTransactionHistory.mockResolvedValue({ transactions, errors: [] });
}

function setFilter(filter: PortfolioFilter, showTestnets = false) {
  useNetworkStore.setState({ portfolioFilter: filter, showTestnets });
}

function byLabel(tree: renderer.ReactTestRenderer, label: string) {
  return tree.root.findByProps({ accessibilityLabel: label });
}

function chipLabels(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll(
      (n) =>
        typeof n.type === 'string' &&
        String(n.props.accessibilityLabel).startsWith('Filter: '),
    )
    .map((n) => String(n.props.accessibilityLabel).slice('Filter: '.length));
}

function shownHashes(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAllByType(TransactionRow)
    .map((n) => (n.props.entry as TransactionHistoryEntry).txHash);
}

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

async function tick(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe('RecentActivityScreen', () => {
  beforeEach(() => {
    mockFocused = true;
    mockGetTransactionHistory.mockReset();
    history();
    mockedUseWallet.mockReturnValue({
      phase: 'unlocked',
      address: ADDRESS,
      balance: undefined,
      error: undefined,
      refresh: jest.fn(() => Promise.resolve()),
    });
    useActivityStore.setState({
      phase: 'idle',
      entries: [],
      errors: [],
      error: undefined,
      inFlight: undefined,
    });
    fetchSpy = jest.fn(() => realFetch());
    useActivityStore.setState({ fetch: fetchSpy });
    setFilter('all');
    openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  });

  afterEach(() => {
    openURL.mockRestore();
    jest.useRealTimers();
  });

  it('opening the screen loads the history once', async () => {
    await mount(<RecentActivityScreen />);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(mockGetTransactionHistory).toHaveBeenCalledTimes(1);
  });

  it('the filter row is one scrolling row of All and the visible chains, without a scroll indicator', async () => {
    const tree = await mount(<RecentActivityScreen />);
    const row = byLabel(tree, 'Network filters');
    expect(row.type).toBe(ScrollView);
    expect(row.props.horizontal).toBe(true);
    expect(row.props.showsHorizontalScrollIndicator).toBe(false);
    expect(chipLabels(tree)).toEqual([
      'All',
      'Ethereum',
      'Arbitrum One',
      'Base',
      'Optimism',
      'zkSync Era',
    ]);
  });

  it('lists testnet chips only while testnets are shown', async () => {
    setFilter('all', true);
    const tree = await mount(<RecentActivityScreen />);
    expect(chipLabels(tree)).toEqual([
      'All',
      'Ethereum',
      'Arbitrum One',
      'Base',
      'Optimism',
      'zkSync Era',
      'Sepolia',
      'Arbitrum Sepolia',
    ]);
  });

  it('a chip sets the shared portfolio filter and narrows the list without a new request', async () => {
    history(tx('0xeth', 1n), tx('0xbase', 8453n), tx('0xeth2', 1n));
    const tree = await mount(<RecentActivityScreen />);
    expect(shownHashes(tree)).toEqual(['0xeth', '0xbase', '0xeth2']);

    await press(tree, 'Filter: Base');

    expect(useNetworkStore.getState().portfolioFilter).toBe('eip155:8453');
    expect(shownHashes(tree)).toEqual(['0xbase']);
    expect(mockGetTransactionHistory).toHaveBeenCalledTimes(1);
  });

  it('lists every visible entry, not only the six of the wallet preview', async () => {
    history(...Array.from({ length: 9 }, (_, i) => tx(`0x${i}`, 1n)));
    const tree = await mount(<RecentActivityScreen />);
    expect(shownHashes(tree)).toHaveLength(9);
    expect(texts(tree)).toContain('Today');
  });

  it.each([
    ['an empty list', [] as TransactionHistoryEntry[]],
    ['a filled list', [tx('0xa', 1n)]],
  ])('shows both footer lines with %s', async (_name, entries) => {
    history(...entries);
    const tree = await mount(<RecentActivityScreen />);
    expect(texts(tree)).toContain('Showing up to 20 recent transactions per network.');
    expect(texts(tree)).toContain('Older transactions — view in explorer');
  });

  it.each([
    ['eip155:8453' as const, false, 'https://basescan.org'],
    ['eip155:421614' as const, true, 'https://sepolia.arbiscan.io'],
  ])('older transactions on %s open the address page directly', async (filter, testnets, base) => {
    setFilter(filter, testnets);
    const tree = await mount(<RecentActivityScreen />);

    await press(tree, 'Older transactions — view in explorer');

    expect(openURL).toHaveBeenCalledWith(`${base}/address/${ADDRESS}`);
    expect(tree.root.findByType(Modal).props.isOpen).toBe(false);
  });

  it('older transactions on All open the chain chooser, and a chain opens its address page', async () => {
    const tree = await mount(<RecentActivityScreen />);

    await press(tree, 'Older transactions — view in explorer');

    expect(openURL).not.toHaveBeenCalled();
    expect(tree.root.findByType(Modal).props.isOpen).toBe(true);

    await press(tree, 'Open Optimism explorer');

    expect(openURL).toHaveBeenCalledWith(
      `https://optimistic.etherscan.io/address/${ADDRESS}`,
    );
    expect(tree.root.findByType(Modal).props.isOpen).toBe(false);
  });

  it('a filter on a chain whose history failed shows the failure, not an empty network', async () => {
    mockGetTransactionHistory.mockResolvedValue({
      transactions: [tx('0xeth', 1n)],
      errors: ['Base: timeout'],
    });
    setFilter('eip155:8453');
    const tree = await mount(<RecentActivityScreen />);

    expect(texts(tree)).toContain("Couldn't load history for: Base");
    expect(texts(tree)).not.toContain('No transactions on this network.');
    // The footer stays.
    expect(texts(tree)).toContain('Older transactions — view in explorer');
  });

  it('pull-to-refresh reloads the history', async () => {
    const tree = await mount(<RecentActivityScreen />);
    await act(async () => {
      await tree.root.findByProps({ refreshing: false }).props.onRefresh();
    });
    expect(mockGetTransactionHistory).toHaveBeenCalledTimes(2);
  });

  describe('pending poll', () => {
    async function openWithPending(): Promise<renderer.ReactTestRenderer> {
      jest.useFakeTimers();
      history(tx('0xpend', 1n, 'pending'));
      const tree = await mount(<RecentActivityScreen />);
      fetchSpy.mockClear();
      return tree;
    }

    it('polls every 5 s while focused', async () => {
      await openWithPending();
      await tick(5_000);
      await tick(5_000);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('does not poll without focus', async () => {
      const tree = await openWithPending();
      mockFocused = false;
      await act(async () => {
        tree.update(<RecentActivityScreen />);
      });
      await tick(15_000);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('skips a tick while a fetch is in flight', async () => {
      await openWithPending();
      await act(async () => {
        useActivityStore.setState({ inFlight: new AbortController() });
      });
      await tick(5_000);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
});
