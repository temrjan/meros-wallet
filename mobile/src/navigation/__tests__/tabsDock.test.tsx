/**
 * The two tabs, the `Swap` button and the Transaction Inspector route — on
 * the real navigators.
 *
 * Runs the real NavigationContainer, UnlockedNavigator, TabsNavigator,
 * CustomTabBar, SettingsStackNavigator, WalletScreen, SettingsScreen and
 * TxGuardScreen, with the real stores. The bridge is a mock `WalletHandle`;
 * `SmartAccountSection` (its own suite) renders nothing; the toast is a mock
 * so the coming-soon message can be read.
 *
 * Navigation outcomes are read from the navigator's own state, not from a
 * mocked `navigate`.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { BackHandler } from 'react-native';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import type { TransactionHistoryEntry } from 'react-native-rustok-bridge';

jest.mock('../../screens/tabs/SmartAccountSection', () => ({
  SmartAccountSection: () => null,
}));
jest.mock('../../components/Toast', () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn(), hide: jest.fn() },
}));

const SEPOLIA = 11155111n;
const BALANCE = {
  totalWei: '0',
  approximateTotalFormatted: '~0 ETH',
  chains: [
    {
      chainId: SEPOLIA,
      chainName: 'Sepolia',
      balanceWei: '2000000000000000000',
      balanceFormatted: '2',
      testnet: true,
    },
  ],
  errors: [],
  failedChainIds: [],
};
const ADDRESS = '0x97beed7ff45dfe2d5802686821a0196070cf1951';

const mockHandle = {
  getTransactionHistory: jest.fn(async () => ({
    transactions: [] as TransactionHistoryEntry[],
    errors: [] as string[],
  })),
  hasWallet: jest.fn(async () => true),
  isWalletUnlocked: jest.fn(async () => true),
  getCurrentAddress: jest.fn(async () => ADDRESS),
  getWalletBalance: jest.fn(async () => BALANCE),
  lockWallet: jest.fn(async () => undefined),
};
jest.mock('../../lib/walletHandle', () => ({
  getWalletHandle: () => mockHandle,
}));

import UnlockedNavigator from '../UnlockedNavigator';
import { SWAP_SOON_MESSAGE } from '../CustomTabBar';
import { toast } from '../../components/Toast';
import { useActivityStore } from '../../stores/activityStore';
import { useWalletStore } from '../../stores/walletStore';
import { useNetworkStore } from '../../stores/networkStore';
import type { UnlockedParamList } from '../types';

async function flushAll(): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await Promise.resolve();
  }
}

function sentTx(hash: string, status: 'pending' | 'confirmed'): TransactionHistoryEntry {
  return {
    txHash: hash,
    chainId: SEPOLIA,
    chainName: 'Sepolia',
    from: ADDRESS,
    to: '0x1111111111111111111111111111111111111111',
    valueFormatted: '0.5',
    timestamp: BigInt(Math.floor(Date.now() / 1000)),
    timeAgo: 'just now',
    status,
    direction: 'sent',
  };
}

type Tree = renderer.ReactTestRenderer;

/** Labels of the dock tabs, in display order (the wallet's own segment tabs are not in the dock). */
function dockTabs(tree: Tree): Array<{ label: string; selected: boolean }> {
  return tree.root
    .findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'tablist')
    .flatMap((list) =>
      list.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'tab'),
    )
    .map((t) => ({
      label: t.props.accessibilityLabel as string,
      selected: (t.props.accessibilityState as { selected: boolean }).selected,
    }));
}

function swapCount(tree: Tree): number {
  return tree.root.findAll(
    (n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Swap, coming soon',
  ).length;
}

/** Press the first element with this label that takes a press. */
async function press(tree: Tree, label: string): Promise<void> {
  const target = tree.root.findAll(
    (n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function',
  )[0];
  if (target === undefined) throw new Error(`nothing to press: ${label}`);
  await act(async () => {
    target.props.onPress();
    await flushAll();
  });
}

describe('tabs, Swap and Transaction Inspector on the real navigators', () => {
  let backHandlers: Array<() => boolean | null | undefined>;

  beforeEach(() => {
    jest.clearAllMocks();
    backHandlers = [];
    // The container subscribes to the system Back once; keep its handler so
    // the test can press Back the way Android does.
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((event, handler) => {
      if (event === 'hardwareBackPress') backHandlers.push(handler);
      return { remove: () => undefined };
    });
    useWalletStore.setState({ phase: 'unlocked', address: ADDRESS, balance: BALANCE, error: undefined });
    useNetworkStore.setState({ showTestnets: true, portfolioFilter: 'all' });
    useActivityStore.getState().reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function mountApp(): Promise<{
    tree: Tree;
    ref: ReturnType<typeof createNavigationContainerRef<UnlockedParamList>>;
  }> {
    const ref = createNavigationContainerRef<UnlockedParamList>();
    let tree!: Tree;
    await act(async () => {
      tree = renderer.create(
        <NavigationContainer ref={ref}>
          <UnlockedNavigator />
        </NavigationContainer>,
      );
      await flushAll();
    });
    return { tree, ref };
  }

  function segmentTabSelected(tree: Tree, label: string): boolean {
    const tab = tree.root.findAll(
      (n) => n.props.accessibilityLabel === label && n.props.accessibilityRole === 'tab',
    )[0];
    if (tab === undefined) throw new Error(`no tab: ${label}`);
    return (tab.props.accessibilityState as { selected: boolean }).selected;
  }

  it('landing on Activity, then Assets, then round trips through the dock: no second landing', async () => {
    const { tree, ref } = await mountApp();
    await act(async () => {
      ref.navigate('Tabs', { screen: 'Wallet', params: { segment: 'activity' } });
      await flushAll();
    });
    await press(tree, 'Assets tab');
    const callsBefore = mockHandle.getTransactionHistory.mock.calls.length;

    for (let i = 0; i < 3; i += 1) {
      await press(tree, 'Settings');
      await press(tree, 'Wallet');
    }

    // The landing params are not replayed: the wallet stays on Assets and
    // asks for no history.
    expect(segmentTabSelected(tree, 'Activity tab')).toBe(false);
    expect(mockHandle.getTransactionHistory.mock.calls.length).toBe(callsBefore);
  });

  it('the dock is hidden on the smart account consent screen and back on Settings', async () => {
    const { tree, ref } = await mountApp();
    await press(tree, 'Settings');
    expect(swapCount(tree)).toBe(1);

    await act(async () => {
      ref.navigate('Tabs', {
        screen: 'Settings',
        params: {
          screen: 'DelegationConsent',
          params: { chainId: '11155111', chainName: 'Sepolia' },
        },
      });
      await flushAll();
    });
    expect(ref.getCurrentRoute()?.name).toBe('DelegationConsent');
    expect(swapCount(tree)).toBe(0);
    expect(dockTabs(tree)).toEqual([]);

    await press(tree, 'Back');
    expect(swapCount(tree)).toBe(1);
  });

  it('has exactly two tabs, Wallet and Settings, with Wallet selected', async () => {
    const { tree, ref } = await mountApp();

    const tabsRoute = ref.getRootState().routes[0]!;
    expect(tabsRoute.name).toBe('Tabs');
    expect(tabsRoute.state?.routes.map((r) => r.name)).toEqual(['Wallet', 'Settings']);
    expect(dockTabs(tree)).toEqual([
      { label: 'Wallet', selected: true },
      { label: 'Settings', selected: false },
    ]);

    await press(tree, 'Settings');
    expect(ref.getCurrentRoute()?.name).toBe('SettingsMain');
    expect(dockTabs(tree)).toEqual([
      { label: 'Wallet', selected: false },
      { label: 'Settings', selected: true },
    ]);
  });

  it('Swap shows the coming-soon message and leaves the navigation state as it was', async () => {
    const { tree, ref } = await mountApp();
    expect(swapCount(tree)).toBe(1);
    const before = JSON.stringify(ref.getRootState());

    await press(tree, 'Swap, coming soon');

    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledWith(SWAP_SOON_MESSAGE);
    expect(SWAP_SOON_MESSAGE).toBe('Swap is coming soon');
    expect(JSON.stringify(ref.getRootState())).toBe(before);
    expect(ref.getCurrentRoute()?.name).toBe('Wallet');
  });

  it('Transaction Inspector opens the TxGuard check above Settings, and Back returns to Settings', async () => {
    const { tree, ref } = await mountApp();
    await press(tree, 'Settings');

    await press(tree, 'Transaction Inspector');
    expect(ref.getCurrentRoute()?.name).toBe('TransactionInspector');
    expect(
      tree.root.findAllByProps({ accessibilityLabel: 'Analyze transaction' }).length,
    ).toBeGreaterThan(0);
    // The inspector has its own bottom action: the dock is not drawn over it.
    expect(swapCount(tree)).toBe(0);
    expect(dockTabs(tree)).toEqual([]);

    // The header's Back button.
    await press(tree, 'Back');
    expect(ref.getCurrentRoute()?.name).toBe('SettingsMain');
    expect(swapCount(tree)).toBe(1);

    // The system Back.
    await press(tree, 'Transaction Inspector');
    expect(ref.getCurrentRoute()?.name).toBe('TransactionInspector');
    expect(backHandlers).toHaveLength(1);
    let handled: boolean | null | undefined;
    await act(async () => {
      handled = backHandlers[0]!();
      await flushAll();
    });
    expect(handled).toBe(true);
    expect(ref.getCurrentRoute()?.name).toBe('SettingsMain');
    expect(swapCount(tree)).toBe(1);
  });

  it('refreshes the balance exactly once when the last pending send settles', async () => {
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [sentTx('0xpend', 'pending')],
      errors: [],
    });
    const { tree } = await mountApp();
    await press(tree, 'Activity tab');
    expect(useActivityStore.getState().entries.map((e) => e.status)).toEqual(['pending']);

    // The user is on another tab when the history catches up.
    await press(tree, 'Settings');
    mockHandle.getWalletBalance.mockClear();
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [sentTx('0xpend', 'confirmed')],
      errors: [],
    });
    await act(async () => {
      await useActivityStore.getState().fetch();
      await flushAll();
    });

    expect(useActivityStore.getState().entries.map((e) => e.status)).toEqual(['confirmed']);
    expect(mockHandle.getWalletBalance).toHaveBeenCalledTimes(1);
  });
});
