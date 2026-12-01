/**
 * WalletScreen — wallet home: the `Assets` list, the hero with its
 * distribution legend, the network filter sheet, entry into `Send` from an
 * asset row, and the rule that this screen never reads transaction history.
 *
 * `useWallet` is mocked so each test sets the balance directly. The network
 * store is the real one (spied setters keep the real behaviour), and so is
 * the activity store: its `fetch()` would reach the mocked
 * `WalletHandle.getTransactionHistory`, which every test expects to stay
 * at zero calls.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import WalletScreen from '../WalletScreen';
import { mount } from '../../../testing/mount';
import { useWallet } from '../../../hooks/useWallet';
import { useActivityStore } from '../../../stores/activityStore';
import { useNetworkStore, type PortfolioFilter } from '../../../stores/networkStore';

jest.mock('../../../hooks/useWallet', () => ({
  useWallet: jest.fn(),
}));

const mockGetTransactionHistory = jest.fn(async () => ({
  transactions: [],
  errors: [],
}));
jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: () => ({
    getTransactionHistory: mockGetTransactionHistory,
    setChainId: jest.fn(async () => undefined),
  }),
}));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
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

/** Every string rendered in the tree. */
function texts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => typeof n.props.children === 'string')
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
    mockGetTransactionHistory.mockClear();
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

  afterEach(() => {
    useActivityStore.setState({ fetch: realFetch });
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
});
