/**
 * Settings → Recovery phrase — on the real navigators.
 *
 * Runs the real NavigationContainer, UnlockedNavigator, TabsNavigator,
 * SettingsStackNavigator, SettingsScreen and BackupPhraseNavigator, with the
 * real `pinSetupStore`. The three backup screens are stubs (the row decides
 * where to go; what the screens do is covered by their own suites), the
 * Wallet tab is a stub, and `SmartAccountSection` renders nothing.
 *
 * The outcome is read from the navigator: the focused route and the
 * backup modal's screen, or, for a backed-up wallet, a navigation state
 * that did not change at all.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';

jest.mock('../../screens/tabs/WalletScreen', () => ({
  __esModule: true,
  default: function WalletStub() {
    return null;
  },
}));
jest.mock('../../screens/tabs/SmartAccountSection', () => ({
  SmartAccountSection: () => null,
}));
jest.mock('../../screens/onboarding/KeepItSafeScreen', () => ({
  __esModule: true,
  default: function KeepItSafeStub() {
    return null;
  },
}));
jest.mock('../../screens/onboarding/ShowPhraseScreen', () => ({
  __esModule: true,
  default: function ShowPhraseStub() {
    return null;
  },
}));
jest.mock('../../screens/onboarding/QuizScreen', () => ({
  __esModule: true,
  default: function QuizStub() {
    return null;
  },
}));
jest.mock('../../components/Toast', () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn(), hide: jest.fn() },
}));
jest.mock('../../lib/walletHandle', () => ({
  getWalletHandle: () => ({ lockWallet: jest.fn(async () => undefined) }),
}));

import UnlockedNavigator from '../UnlockedNavigator';
import { usePinSetupStore } from '../../stores/pinSetupStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import type { UnlockedParamList } from '../types';

async function flushAll(): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await Promise.resolve();
  }
}

type Tree = renderer.ReactTestRenderer;

/** The Recovery phrase row: the element whose label starts with it. */
function recoveryRow(tree: Tree): renderer.ReactTestInstance {
  const rows = tree.root.findAll(
    (n) =>
      typeof n.props.accessibilityLabel === 'string' &&
      n.props.accessibilityLabel.startsWith('Recovery phrase, ') &&
      'onPress' in n.props,
  );
  if (rows[0] === undefined) throw new Error('no Recovery phrase row');
  return rows[0];
}

async function openSettings(): Promise<{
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
  await act(async () => {
    ref.navigate('Tabs', { screen: 'Settings', params: { screen: 'SettingsMain' } });
    await flushAll();
  });
  expect(ref.getCurrentRoute()?.name).toBe('SettingsMain');
  return { tree, ref };
}

async function pressRecovery(tree: Tree): Promise<void> {
  const row = recoveryRow(tree);
  await act(async () => {
    // A row that opens nothing has no handler; pressing it is then a no-op.
    (row.props.onPress as (() => void) | undefined)?.();
    await flushAll();
  });
}

describe('Settings → Recovery phrase on the real navigators', () => {
  beforeEach(() => {
    useOnboardingStore.setState({ promptBackupOnUnlock: false });
  });

  it('backed up: shows "Backed up" and pressing the row changes nothing', async () => {
    usePinSetupStore.setState({ phraseBackupPending: false, phraseBackupLost: false });
    const { tree, ref } = await openSettings();
    expect(recoveryRow(tree).props.accessibilityLabel).toBe('Recovery phrase, Backed up');

    const before = JSON.stringify(ref.getRootState());
    await pressRecovery(tree);

    expect(JSON.stringify(ref.getRootState())).toBe(before);
    expect(ref.getCurrentRoute()?.name).toBe('SettingsMain');
  });

  it('backup pending: opens the backup modal at KeepItSafe', async () => {
    usePinSetupStore.setState({ phraseBackupPending: true, phraseBackupLost: false });
    const { tree, ref } = await openSettings();
    expect(recoveryRow(tree).props.accessibilityLabel).toBe(
      'Recovery phrase, Not backed up yet',
    );

    await pressRecovery(tree);

    const root = ref.getRootState();
    expect(root.routes[root.index]?.name).toBe('BackupPhrase');
    expect(ref.getCurrentRoute()?.name).toBe('KeepItSafe');
  });

  it('phrase lost: shows "Unavailable — move funds" and opens the modal at ShowPhrase', async () => {
    usePinSetupStore.setState({ phraseBackupPending: true, phraseBackupLost: true });
    const { tree, ref } = await openSettings();
    expect(recoveryRow(tree).props.accessibilityLabel).toBe(
      'Recovery phrase, Unavailable — move funds',
    );

    await pressRecovery(tree);

    const root = ref.getRootState();
    expect(root.routes[root.index]?.name).toBe('BackupPhrase');
    expect(ref.getCurrentRoute()?.name).toBe('ShowPhrase');
  });
});
