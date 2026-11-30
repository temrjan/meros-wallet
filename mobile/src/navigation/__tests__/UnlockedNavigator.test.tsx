/**
 * UnlockedNavigator — backup prompt after wallet creation.
 *
 * Runs the real NavigationContainer, UnlockedNavigator, BackupPhraseNavigator
 * and KeepItSafeScreen. TabsNavigator is stubbed к null-rendering (it would
 * pull в WalletScreen → HomeBanner → bridge mocks — covered elsewhere), and
 * ShowPhrase / Quiz are stubs that count their mounts: a ShowPhrase mount is
 * the moment the one-shot reveal would be spent.
 *
 * The lock → unlock cycle goes through the real RootNavigator driven by
 * `walletStore.phase`; the locked / onboarding / splash branches are stubs.
 * The create-wallet path is exercised the way the app runs it — the
 * onboarding branch replaced by the unlocked one inside an already-mounted
 * container — because a freshly created container takes a different
 * initialization path and hides an overwritten first navigation.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';

jest.mock('../TabsNavigator', () => ({
  __esModule: true,
  default: () => null,
}));

const mockMounts = { showPhrase: 0, quiz: 0 };
jest.mock('../../screens/onboarding/ShowPhraseScreen', () => ({
  __esModule: true,
  default: function ShowPhraseStub() {
    mockMounts.showPhrase += 1;
    return null;
  },
}));
jest.mock('../../screens/onboarding/QuizScreen', () => ({
  __esModule: true,
  default: function QuizStub() {
    mockMounts.quiz += 1;
    return null;
  },
}));
jest.mock('../LockedNavigator', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../OnboardingNavigator', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../screens/SplashScreen', () => ({
  __esModule: true,
  default: () => null,
}));

import UnlockedNavigator from '../UnlockedNavigator';
import RootNavigator from '../RootNavigator';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWalletStore } from '../../stores/walletStore';

const SKIP_LABEL = 'Skip for now — remind me later';

async function flushAll(): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
  }
}

function currentRouteName(ref: {
  getCurrentRoute: () => { name: string } | undefined;
}): string | undefined {
  return ref.getCurrentRoute()?.name;
}

describe('UnlockedNavigator', () => {
  beforeEach(() => {
    mockMounts.showPhrase = 0;
    mockMounts.quiz = 0;
    useOnboardingStore.getState().reset();
  });

  it('renders без throwing', () => {
    expect(() =>
      renderer.create(
        <NavigationContainer>
          <UnlockedNavigator />
        </NavigationContainer>,
      ),
    ).not.toThrow();
  });

  it('a pending backup prompt opens the backup modal at KeepItSafe and is consumed', async () => {
    useOnboardingStore.getState().setPromptBackupOnUnlock(true);
    const ref = createNavigationContainerRef();
    await act(async () => {
      renderer.create(
        <NavigationContainer ref={ref}>
          <UnlockedNavigator />
        </NavigationContainer>,
      );
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('KeepItSafe');
    expect(useOnboardingStore.getState().promptBackupOnUnlock).toBe(false);
    expect(mockMounts.showPhrase).toBe(0);
  });

  it('without a prompt request the unlocked app stays on Tabs', async () => {
    const ref = createNavigationContainerRef();
    await act(async () => {
      renderer.create(
        <NavigationContainer ref={ref}>
          <UnlockedNavigator />
        </NavigationContainer>,
      );
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('Tabs');
    expect(mockMounts.showPhrase).toBe(0);
  });

  it('creating a wallet opens the backup modal when the app switches from onboarding to unlocked', async () => {
    act(() => {
      useWalletStore.setState({ phase: 'no_wallet' });
    });
    const ref = createNavigationContainerRef();
    await act(async () => {
      renderer.create(
        <NavigationContainer ref={ref}>
          <RootNavigator />
        </NavigationContainer>,
      );
      await flushAll();
    });
    expect(currentRouteName(ref)).toBeUndefined();

    // What the create-wallet commit does: request the prompt, then the
    // phase flips to 'unlocked' inside the already-running container.
    await act(async () => {
      useOnboardingStore.getState().setPromptBackupOnUnlock(true);
      useWalletStore.setState({ phase: 'unlocked' });
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('KeepItSafe');
    expect(useOnboardingStore.getState().promptBackupOnUnlock).toBe(false);
    expect(mockMounts.showPhrase).toBe(0);
  });

  it('after skip, locking and unlocking again does not re-open the backup modal', async () => {
    useOnboardingStore.getState().setPromptBackupOnUnlock(true);
    act(() => {
      useWalletStore.setState({ phase: 'unlocked' });
    });
    const ref = createNavigationContainerRef();
    let tr!: renderer.ReactTestRenderer;
    await act(async () => {
      tr = renderer.create(
        <NavigationContainer ref={ref}>
          <RootNavigator />
        </NavigationContainer>,
      );
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('KeepItSafe');

    const skip = tr.root.findAll(
      (n) =>
        n.props?.accessibilityLabel === SKIP_LABEL &&
        typeof n.props?.onPress === 'function',
    )[0];
    if (skip === undefined) throw new Error('no skip button');
    await act(async () => {
      skip.props.onPress();
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('Tabs');

    await act(async () => {
      useWalletStore.setState({ phase: 'locked' });
      await flushAll();
    });
    expect(currentRouteName(ref)).toBeUndefined();

    await act(async () => {
      useWalletStore.setState({ phase: 'unlocked' });
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('Tabs');
    expect(mockMounts.showPhrase).toBe(0);
    expect(mockMounts.quiz).toBe(0);
  });
});
