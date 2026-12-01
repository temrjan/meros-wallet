/**
 * Landing after a send — on the real navigators.
 *
 * Runs the real NavigationContainer, UnlockedNavigator, TabsNavigator,
 * WalletScreen, SendScreen and ConfirmSendScreen. The other tabs are
 * stubs; the bridge is a mock `WalletHandle`; the wallet and network
 * stores are the real ones.
 *
 * A confirmed send must return to the existing `Tabs` route (the stack is
 * `['Tabs']` again, so Back has nowhere to go and cannot reopen the
 * confirmed send), open the wallet's Activity segment and load the
 * history — and do it again for a second send in a row.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { ActionDto } from 'react-native-rustok-bridge';

jest.mock('../../screens/tabs/ActivityScreen', () => ({
  __esModule: true,
  default: function ActivityStub() {
    return null;
  },
}));
jest.mock('../../screens/tabs/TxGuardScreen', () => ({
  __esModule: true,
  default: function TxGuardStub() {
    return null;
  },
}));
jest.mock('../SettingsStackNavigator', () => ({
  __esModule: true,
  default: function SettingsStub() {
    return null;
  },
}));
jest.mock('../../components/Toast', () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

const SEPOLIA = 11155111n;
const mockHandle = {
  setChainId: jest.fn(async () => undefined),
  previewSend: jest.fn(async () => ({
    verdict: {
      action: ActionDto.Allow,
      riskScore: 0,
      findings: [],
      description: 'No risks detected.',
    },
    route: {
      chainId: SEPOLIA,
      chainName: 'Sepolia',
      estimatedGas: 21000n,
      maxFeePerGas: '0',
      maxPriorityFeePerGas: '0',
      estimatedCostWei: '21000000000000',
    },
    explanation: 'Routed via Sepolia.',
  })),
  executeOperation: jest.fn(async () => ({
    id: '0xoperationid',
    chainId: SEPOLIA,
    status: 'confirmed',
    path: 'direct_eoa',
    txHash: '0x9d3f04254a5f3b2eef25dcb1c5fa6f3a05dfdd2f76e913cce63e0c0e2c1d4b50',
    error: undefined,
  })),
  getOperationStatus: jest.fn(),
  getTransactionHistory: jest.fn(async () => ({ transactions: [], errors: [] })),
  hasWallet: jest.fn(async () => true),
  isWalletUnlocked: jest.fn(async () => true),
  getCurrentAddress: jest.fn(async () => '0x97beed7ff45dfe2d5802686821a0196070cf1951'),
  getWalletBalance: jest.fn(async () => BALANCE),
};
jest.mock('../../lib/walletHandle', () => ({
  getWalletHandle: () => mockHandle,
}));

import UnlockedNavigator from '../UnlockedNavigator';
import { useWalletStore } from '../../stores/walletStore';
import { useNetworkStore } from '../../stores/networkStore';
import type { UnlockedParamList } from '../types';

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

const CONFIRM_PARAMS = {
  to: '0x97beed7ff45dfe2d5802686821a0196070cf1951',
  amountWei: '500000000000000000',
  chainId: SEPOLIA.toString(),
};

async function flushAll(): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await Promise.resolve();
  }
}

function activityTabs(tree: renderer.ReactTestRenderer): renderer.ReactTestInstance[] {
  return tree.root.findAll(
    (n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Activity tab',
  );
}

describe('landing after a send', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useWalletStore.setState({
      phase: 'unlocked',
      address: '0x97beed7ff45dfe2d5802686821a0196070cf1951',
      balance: BALANCE,
      error: undefined,
    });
    useNetworkStore.setState({ showTestnets: true, portfolioFilter: 'all' });
  });

  it('returns to the one Tabs route, opens Activity, and does it again for a second send', async () => {
    const ref = createNavigationContainerRef<UnlockedParamList>();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <NavigationContainer ref={ref}>
          <UnlockedNavigator />
        </NavigationContainer>,
      );
      await flushAll();
    });

    async function sendOnce(): Promise<void> {
      await act(async () => {
        ref.navigate('Send');
        await flushAll();
      });
      await act(async () => {
        ref.navigate('ConfirmSend', CONFIRM_PARAMS);
        await flushAll();
      });
      expect(ref.getRootState().routes.map((r) => r.name)).toEqual([
        'Tabs',
        'Send',
        'ConfirmSend',
      ]);
      await act(async () => {
        tree.root
          .findByProps({ accessibilityLabel: 'Confirm send' })
          .props.onPress();
        await flushAll();
      });
    }

    // First send.
    await sendOnce();
    expect(mockHandle.executeOperation).toHaveBeenCalledTimes(1);
    expect(ref.getRootState().routes.map((r) => r.name)).toEqual(['Tabs']);
    // Back has nowhere to go: it cannot return to the confirmed send.
    expect(ref.canGoBack()).toBe(false);
    expect(ref.getCurrentRoute()?.name).toBe('Wallet');
    expect(activityTabs(tree)).toHaveLength(1);
    expect(activityTabs(tree)[0]!.props.accessibilityState).toEqual({ selected: true });
    expect(mockHandle.getTransactionHistory).toHaveBeenCalledTimes(1);

    // The user goes back to Assets, then sends again.
    await act(async () => {
      tree.root
        .findAll(
          (n) =>
            n.props.accessibilityLabel === 'Assets tab' &&
            typeof n.props.onPress === 'function',
        )[0]!
        .props.onPress();
      await flushAll();
    });
    expect(activityTabs(tree)[0]!.props.accessibilityState).toEqual({ selected: false });

    await sendOnce();
    expect(mockHandle.executeOperation).toHaveBeenCalledTimes(2);
    expect(ref.getRootState().routes.map((r) => r.name)).toEqual(['Tabs']);
    expect(ref.canGoBack()).toBe(false);
    expect(activityTabs(tree)).toHaveLength(1);
    expect(activityTabs(tree)[0]!.props.accessibilityState).toEqual({ selected: true });
    expect(mockHandle.getTransactionHistory).toHaveBeenCalledTimes(2);
  });
});
