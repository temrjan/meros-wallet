/**
 * SendScreen — render-smoke + interaction + per-chain balance isolation tests.
 *
 * Pure JS validation lives in `ethAmount.test.ts`; this file verifies
 * that the screen wires those predicates (and the selected chain's own
 * balance from `balance.chains`, never cross-chain `totalWei`) into the
 * Review CTA's `disabled` state and hands off to ConfirmSend with the
 * canonical wei-string param plus the chosen chain id.
 *
 * The initial-chain table covers the funded-chain pick: an empty or failed
 * execution chain is replaced by the visible healthy chain with the most
 * ETH, a funded healthy one is kept, and hidden testnets never win.
 *
 * All state-changing interactions go through `await act(async () => …)`
 * — without that wrapper React schedules the state-update microtask
 * past test teardown, hitting Jest's "import after teardown" microtask
 * race.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import SendScreen from '../SendScreen';
import { mount as sharedMount } from '../../../testing/mount';
import { useWallet } from '../../../hooks/useWallet';
import { useNetworkStore } from '../../../stores/networkStore';

jest.mock('../../../hooks/useWallet', () => ({
  useWallet: jest.fn(),
}));

const mockNavigate = jest.fn();
// Route params of the mounted screen; `undefined` = opened without a chain.
let mockRouteParams: { chainId?: string } | undefined;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    goBack: jest.fn(),
    navigate: mockNavigate,
  }),
  useRoute: () => ({ key: 'Send', name: 'Send', params: mockRouteParams }),
}));

const mockedUseWallet = jest.mocked(useWallet);
const refresh = jest.fn(() => Promise.resolve());

const realSetExecutionChainId = useNetworkStore.getState().setExecutionChainId;
let setExecutionChainIdSpy: jest.Mock<void, [bigint]>;

const ONE_ETH_WEI = 1_000_000_000_000_000_000n;

const CHAIN_META: Record<string, { chainName: string; testnet: boolean }> = {
  '1': { chainName: 'Ethereum', testnet: false },
  '42161': { chainName: 'Arbitrum One', testnet: false },
  '8453': { chainName: 'Base', testnet: false },
  '10': { chainName: 'Optimism', testnet: false },
  '324': { chainName: 'zkSync Era', testnet: false },
  '11155111': { chainName: 'Sepolia', testnet: true },
};

/**
 * Balance fixture from `[chainId, wholeEth]` pairs. Chains listed in
 * `failed` are left out of `chains`, as Rust does for a chain whose RPC
 * endpoints all failed.
 */
function balanceOf(
  entries: ReadonlyArray<readonly [bigint, bigint]>,
  failed: ReadonlyArray<bigint> = [],
) {
  return {
    totalWei: '0',
    approximateTotalFormatted: '~0 ETH',
    chains: entries
      .filter(([id]) => !failed.includes(id))
      .map(([chainId, eth]) => {
        const meta = CHAIN_META[chainId.toString()];
        return {
          chainId,
          chainName: meta?.chainName ?? 'Unknown',
          balanceWei: (eth * ONE_ETH_WEI).toString(),
          balanceFormatted: eth.toString(),
          testnet: meta?.testnet ?? false,
        };
      }),
    errors: failed.map((id) => `${id.toString()}: rpc down`),
    failedChainIds: [...failed],
  };
}

function walletWith(balance: ReturnType<typeof balanceOf> | undefined) {
  return {
    phase: 'unlocked' as const,
    address: '0xdead',
    balance,
    error: undefined,
    refresh,
  };
}
const SAMPLE_BALANCE = {
  // Cross-chain sum includes 5 Sepolia ETH, while Ethereum has 2 ETH and Base has 0 ETH.
  totalWei: (7n * ONE_ETH_WEI).toString(),
  approximateTotalFormatted: '~7.0 ETH',
  chains: [
    {
      chainId: 1n,
      chainName: 'Ethereum',
      balanceWei: (2n * ONE_ETH_WEI).toString(),
      balanceFormatted: '2',
      testnet: false,
    },
    {
      chainId: 8453n,
      chainName: 'Base',
      balanceWei: '0',
      balanceFormatted: '0',
      testnet: false,
    },
    {
      chainId: 11155111n,
      chainName: 'Sepolia',
      balanceWei: (5n * ONE_ETH_WEI).toString(),
      balanceFormatted: '5',
      testnet: true,
    },
  ],
  errors: [],
  failedChainIds: [],
};

const VALID_ADDRESS = '0x97beed7ff45dfe2d5802686821a0196070cf1951';
/** An EIP-55 specification test case, and the same with its first letter's case swapped. */
const CHECKSUMMED_ADDRESS = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const BROKEN_CHECKSUM_ADDRESS = '0x5AAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const CHECKSUM_HINT = 'Address checksum does not match — check it for a typo';

function findByA11y(tree: renderer.ReactTestRenderer, label: string) {
  return tree.root.findByProps({ accessibilityLabel: label });
}

async function changeText(
  tree: renderer.ReactTestRenderer,
  label: string,
  value: string,
) {
  await act(async () => {
    findByA11y(tree, label).props.onChangeText(value);
  });
}

/** Every string rendered under `node`, in order. */
function texts(node: renderer.ReactTestInstance): string[] {
  return node
    .findAll((n) => typeof n.props.children === 'string')
    .map((n) => String(n.props.children));
}

async function press(tree: renderer.ReactTestRenderer, label: string) {
  await act(async () => {
    findByA11y(tree, label).props.onPress();
  });
}

const mount = () => sharedMount(<SendScreen />);

describe('SendScreen', () => {
  beforeEach(() => {
    mockedUseWallet.mockReset();
    mockNavigate.mockReset();
    mockRouteParams = undefined;
    refresh.mockClear();
    // Spy that keeps the real setter, so the store and MMKV still change.
    setExecutionChainIdSpy = jest.fn((id: bigint) => realSetExecutionChainId(id));
    useNetworkStore.setState({
      showTestnets: false,
      setExecutionChainId: setExecutionChainIdSpy,
    });
    realSetExecutionChainId(1n);
    mockedUseWallet.mockReturnValue({
      phase: 'unlocked',
      address: '0xdead',
      balance: SAMPLE_BALANCE,
      error: undefined,
      refresh,
    });
  });

  it('renders without throwing when balance is loaded', async () => {
    await expect(mount()).resolves.toBeDefined();
  });

  it('renders without throwing when balance is still undefined', async () => {
    mockedUseWallet.mockReturnValue({
      phase: 'unlocked',
      address: undefined,
      balance: undefined,
      error: undefined,
      refresh,
    });
    await expect(mount()).resolves.toBeDefined();
  });

  it('keeps the Review button disabled with empty inputs', async () => {
    const tree = await mount();
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(true);
  });

  it('enables Review when address + amount are valid and within selected chain balance', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', VALID_ADDRESS);
    await changeText(tree, 'Amount in ETH', '0.1');
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(false);
  });

  it('keeps Review disabled for a malformed address', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', '0xabc');
    await changeText(tree, 'Amount in ETH', '0.1');
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(true);
  });

  // The recipient check: 0x + 40 hex digits, and the EIP-55 checksum when
  // the digits are in mixed case. A hint under the field says what is wrong.
  it.each([
    ['checksummed mixed case', CHECKSUMMED_ADDRESS, false, null],
    ['all lower case', CHECKSUMMED_ADDRESS.toLowerCase(), false, null],
    ['mixed case with one letter case swapped', BROKEN_CHECKSUM_ADDRESS, true, CHECKSUM_HINT],
    ['not 40 hex digits', '0xabc', true, 'Invalid Ethereum address'],
    ['empty', '', true, null],
  ])('recipient %s (%s): Review disabled is %s, hint %s', async (_name, address, disabled, hint) => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', address);
    await changeText(tree, 'Amount in ETH', '0.1');
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(disabled);
    const hints = tree.root.findAll(
      n => typeof n.type === 'string' && n.props.accessibilityLabel === 'Recipient address error',
    );
    expect(hints.map(n => texts(n).join(''))).toEqual(hint === null ? [] : [hint]);
  });

  it('a broken checksum never reaches ConfirmSend', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', BROKEN_CHECKSUM_ADDRESS);
    await changeText(tree, 'Amount in ETH', '0.1');
    await press(tree, 'Review transaction');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('checks insufficientFunds against the selected chain, not cross-chain totalWei', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', VALID_ADDRESS);
    // Ethereum has 2 ETH while totalWei across chains is 7 ETH: asking for 3 ETH must fail on Ethereum.
    await changeText(tree, 'Amount in ETH', '3');
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(true);
    expect(() => findByA11y(tree, 'Insufficient funds error')).not.toThrow();
  });

  it('blocks Review and disables MAX on an empty chain even when Sepolia holds ETH', async () => {
    // Every visible mainnet is empty; only the hidden Sepolia holds ETH, so
    // the screen stays on the healthy empty Base.
    mockedUseWallet.mockReturnValue(
      walletWith(balanceOf([[1n, 0n], [8453n, 0n], [11155111n, 5n]])),
    );
    realSetExecutionChainId(8453n);
    const tree = await mount();
    expect(useNetworkStore.getState().executionChainId).toBe(8453n);

    expect(findByA11y(tree, 'Use max balance').props.disabled).toBe(true);

    await changeText(tree, 'Recipient address', VALID_ADDRESS);
    await changeText(tree, 'Amount in ETH', '0.1');
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(true);
    expect(() => findByA11y(tree, 'Insufficient funds error')).not.toThrow();
  });

  it('accepts comma-decimal input (HyperOS / EU keyboards)', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', VALID_ADDRESS);
    await changeText(tree, 'Amount in ETH', '1,5');
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(false);
  });

  it('MAX fills the amount with the selected chain balance (not cross-chain total) and surfaces the hint', async () => {
    const tree = await mount();
    await press(tree, 'Use max balance');
    // Ethereum = 2.0 ETH (not 7.0 ETH totalWei) → '2.000000'.
    expect(findByA11y(tree, 'Amount in ETH').props.value).toBe('2.000000');
    expect(() => findByA11y(tree, 'Max balance hint')).not.toThrow();
  });

  it('forwards the canonical wei string when navigating to ConfirmSend', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', VALID_ADDRESS);
    await changeText(tree, 'Amount in ETH', '0.5');
    await press(tree, 'Review transaction');

    expect(mockNavigate).toHaveBeenCalledWith('ConfirmSend', {
      to: VALID_ADDRESS,
      amountWei: '500000000000000000',
      chainId: '1',
    });
  });

  it('starts on funded Base when Ethereum holds 0 ETH and hands Base to ConfirmSend', async () => {
    mockedUseWallet.mockReturnValue(
      walletWith(balanceOf([[1n, 0n], [42161n, 1n], [8453n, 3n]])),
    );
    const tree = await mount();

    expect(setExecutionChainIdSpy).toHaveBeenCalledTimes(1);
    expect(setExecutionChainIdSpy).toHaveBeenCalledWith(8453n);
    expect(useNetworkStore.getState().executionChainId).toBe(8453n);

    await changeText(tree, 'Recipient address', VALID_ADDRESS);
    await changeText(tree, 'Amount in ETH', '2');
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(false);
    await press(tree, 'Review transaction');
    expect(mockNavigate).toHaveBeenCalledWith('ConfirmSend', {
      to: VALID_ADDRESS,
      amountWei: (2n * ONE_ETH_WEI).toString(),
      chainId: '8453',
    });
  });

  it.each([
    {
      name: 'a funded healthy current chain is kept even when another chain holds more',
      current: 1n,
      entries: [[1n, 2n], [8453n, 3n]] as const,
      failed: [] as bigint[],
      showTestnets: false,
      expected: 1n,
    },
    {
      name: 'a failed current chain moves to the funded healthy chain',
      current: 1n,
      entries: [[1n, 0n], [8453n, 1n]] as const,
      failed: [1n],
      showTestnets: false,
      expected: 8453n,
    },
    {
      name: 'equal balances go to the earlier chain in supportedChains order',
      current: 1n,
      entries: [[1n, 0n], [8453n, 1n], [42161n, 1n]] as const,
      failed: [] as bigint[],
      showTestnets: false,
      expected: 42161n,
    },
    {
      name: 'a failed chain is skipped and the funded healthy chain wins',
      current: 1n,
      entries: [[1n, 0n], [8453n, 9n], [10n, 1n]] as const,
      failed: [8453n],
      showTestnets: false,
      expected: 10n,
    },
    {
      name: 'a hidden testnet never wins; an empty healthy current chain is kept',
      current: 8453n,
      entries: [[1n, 0n], [8453n, 0n], [11155111n, 5n]] as const,
      failed: [] as bigint[],
      showTestnets: false,
      expected: 8453n,
    },
    {
      name: 'a visible testnet with the most ETH is picked',
      current: 1n,
      entries: [[1n, 0n], [8453n, 1n], [11155111n, 5n]] as const,
      failed: [] as bigint[],
      showTestnets: true,
      expected: 11155111n,
    },
    {
      name: 'a failed current chain with every visible chain empty moves to the first healthy one',
      current: 1n,
      entries: [[1n, 0n], [42161n, 0n], [8453n, 0n]] as const,
      failed: [1n],
      showTestnets: false,
      expected: 42161n,
    },
    {
      name: 'every visible chain failed falls back to Ethereum',
      current: 8453n,
      entries: [] as const,
      failed: [1n, 42161n, 8453n, 10n, 324n],
      showTestnets: false,
      expected: 1n,
    },
  ])('initial chain: $name', async ({ current, entries, failed, showTestnets, expected }) => {
    mockedUseWallet.mockReturnValue(walletWith(balanceOf(entries, failed)));
    useNetworkStore.setState({ showTestnets });
    realSetExecutionChainId(current);
    await mount();
    expect(useNetworkStore.getState().executionChainId).toBe(expected);
    if (expected === current) {
      expect(setExecutionChainIdSpy).not.toHaveBeenCalled();
    } else {
      expect(setExecutionChainIdSpy).toHaveBeenCalledWith(expected);
    }
  });

  it('picks the chain once the balance loads and not again on a later refresh', async () => {
    mockedUseWallet.mockReturnValue(walletWith(undefined));
    const tree = await mount();
    expect(setExecutionChainIdSpy).not.toHaveBeenCalled();

    mockedUseWallet.mockReturnValue(walletWith(balanceOf([[1n, 0n], [8453n, 1n]])));
    await act(async () => {
      tree.update(<SendScreen />);
    });
    expect(useNetworkStore.getState().executionChainId).toBe(8453n);

    // The user switches back to Ethereum, then a refresh lands with the
    // same funds: the user's pick stands.
    await press(tree, 'Ethereum');
    mockedUseWallet.mockReturnValue(walletWith(balanceOf([[1n, 0n], [8453n, 1n]])));
    await act(async () => {
      tree.update(<SendScreen />);
    });
    expect(useNetworkStore.getState().executionChainId).toBe(1n);
    expect(setExecutionChainIdSpy.mock.calls).toEqual([[8453n], [1n]]);
  });

  it('Send from sheet lists visible chains with balances and disables failed ones', async () => {
    mockedUseWallet.mockReturnValue(
      walletWith(balanceOf([[1n, 2n], [8453n, 0n], [11155111n, 5n]], [42161n])),
    );
    const tree = await mount();

    expect(() => findByA11y(tree, 'Sepolia')).toThrow();
    const arbitrum = findByA11y(tree, 'Arbitrum One');
    expect(arbitrum.props.disabled).toBe(true);
    expect(texts(arbitrum)).toContain("Couldn't refresh");
    expect(texts(findByA11y(tree, 'Ethereum'))).toContain('2.000000 ETH');
    expect(() => findByA11y(tree, 'Ethereum logo')).not.toThrow();

    await press(tree, 'Arbitrum One');
    expect(useNetworkStore.getState().executionChainId).toBe(1n);
    expect(setExecutionChainIdSpy).not.toHaveBeenCalled();
  });

  // Opened from an asset row on the wallet home: the row's chain is the
  // user's pick and stays, even when empty and another chain holds funds.
  it('keeps an empty chain handed over by an asset row', async () => {
    mockRouteParams = { chainId: '8453' };
    mockedUseWallet.mockReturnValue(walletWith(balanceOf([[1n, 2n], [8453n, 0n]])));
    // The asset row has already made Base the execution chain.
    realSetExecutionChainId(8453n);
    const tree = await mount();

    expect(useNetworkStore.getState().executionChainId).toBe(8453n);
    expect(setExecutionChainIdSpy.mock.calls).toEqual([[8453n]]);

    // A later balance refresh does not move it either.
    mockedUseWallet.mockReturnValue(walletWith(balanceOf([[1n, 2n], [8453n, 0n]])));
    await act(async () => {
      tree.update(<SendScreen />);
    });
    expect(useNetworkStore.getState().executionChainId).toBe(8453n);

    await changeText(tree, 'Recipient address', VALID_ADDRESS);
    await changeText(tree, 'Amount in ETH', '0.1');
    expect(findByA11y(tree, 'Review transaction').props.disabled).toBe(true);
  });

  it('ignores a route chain that names no supported chain', async () => {
    mockRouteParams = { chainId: '999999' };
    mockedUseWallet.mockReturnValue(walletWith(balanceOf([[1n, 0n], [8453n, 1n]])));
    await mount();
    expect(useNetworkStore.getState().executionChainId).toBe(8453n);
  });

  it('does not navigate if the user taps Review before inputs are valid', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', VALID_ADDRESS);
    await press(tree, 'Review transaction');
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
