/**
 * The two ways out of a wallet the owner can no longer use as is:
 * "Start over with new wallet" on the lost-phrase screen and
 * "Use recovery phrase" on the locked screen.
 *
 * Runs the real NavigationContainer, RootNavigator, the locked, onboarding
 * and unlocked navigators, ShowPhraseScreen, UnlockPinScreen,
 * ImportPhraseScreen, CreatePinScreen and ConfirmPinScreen, with the real
 * wallet, onboarding and PIN-setup stores.
 * TabsNavigator is stubbed (it would pull in WalletScreen → HomeBanner →
 * balance UI, covered elsewhere).
 *
 * The bridge is a small fake that keeps the two facts the routing depends
 * on, with the meaning they have in Rust (`crates/core/src/wallet.rs`):
 * `hasWallet()` reports whether a keystore file is on disk, `lockWallet()`
 * only drops the in-memory key and leaves the file, and `wipeWallet()`
 * removes the file. The root switch then follows `walletStore.hydrate()`
 * exactly as the app does.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';
import {
  NavigationContainer,
  createNavigationContainerRef,
  type NavigationContainerRefWithCurrent,
  type ParamListBase,
} from '@react-navigation/native';

jest.mock('../TabsNavigator', () => ({
  __esModule: true,
  default: function TabsStub() {
    return null;
  },
}));

const ADDRESS = '0x1111111111111111111111111111111111111111';

/** What is on disk and in memory on the Rust side. */
const mockRust = { keystoreOnDisk: true, unlocked: true };

const mockHandle = {
  hasWallet: jest.fn(async () => mockRust.keystoreOnDisk),
  isWalletUnlocked: jest.fn(async () => mockRust.unlocked),
  lockWallet: jest.fn(async () => {
    mockRust.unlocked = false;
  }),
  wipeWallet: jest.fn(async () => {
    mockRust.keystoreOnDisk = false;
    mockRust.unlocked = false;
  }),
  getCurrentAddress: jest.fn(async () =>
    mockRust.unlocked ? ADDRESS : undefined,
  ),
  getWalletBalance: jest.fn(async () => ({
    totalWei: '0',
    approximateTotalFormatted: '~0 ETH',
    chains: [],
    errors: [],
    failedChainIds: [],
  })),
  revealMnemonicForOnboarding: jest.fn(),
  importWalletFromMnemonic: jest.fn(),
  unlockWallet: jest.fn(),
};
jest.mock('../../lib/walletHandle', () => ({
  getWalletHandle: () => mockHandle,
}));

const mockRetrieveUnlockSecret = jest.fn();
const mockWipeUnlockSecret = jest.fn();
const mockGetOrCreateUnlockSecret = jest.fn();
const mockGenerateUnlockSecret = jest.fn();
const mockStorePinRecord = jest.fn();
const mockReplaceBiometricSecret = jest.fn();
jest.mock('../../lib/unlockSecret', () => {
  class MockUnlockSecretException extends Error {
    override readonly name = 'UnlockSecretException';
    readonly kind: string;
    readonly nativeCode: string | undefined;
    readonly nativeMessage: string | undefined;
    constructor(
      kind: string,
      nativeCode: string | undefined,
      nativeMessage: string | undefined,
    ) {
      super(nativeMessage ?? `mock ${kind}`);
      this.kind = kind;
      this.nativeCode = nativeCode;
      this.nativeMessage = nativeMessage;
    }
  }
  return {
    retrieveUnlockSecret: (...args: unknown[]) =>
      mockRetrieveUnlockSecret(...args),
    // The unlock screen's own read; one double for both keeps every expectation.
    retrieveBiometricUnlockSecret: (...args: unknown[]) =>
      mockRetrieveUnlockSecret(...args),
    wipeUnlockSecret: (...args: unknown[]) => mockWipeUnlockSecret(...args),
    getOrCreateUnlockSecret: (...args: unknown[]) =>
      mockGetOrCreateUnlockSecret(...args),
    generateUnlockSecret: (...args: unknown[]) =>
      mockGenerateUnlockSecret(...args),
    unlockSecretViaPin: jest.fn(),
    storePinRecord: (...args: unknown[]) => mockStorePinRecord(...args),
    replaceBiometricSecret: (...args: unknown[]) =>
      mockReplaceBiometricSecret(...args),
    UnlockSecretException: MockUnlockSecretException,
  };
});

const { UnlockSecretException: MockedException } = jest.requireMock(
  '../../lib/unlockSecret',
) as {
  UnlockSecretException: new (
    kind: string,
    nativeCode: string | undefined,
    nativeMessage: string | undefined,
  ) => Error;
};

import * as Keychain from 'react-native-keychain';
import RootNavigator from '../RootNavigator';
import ConfirmPinScreen from '../../screens/onboarding/ConfirmPinScreen';
import CreatePinScreen from '../../screens/onboarding/CreatePinScreen';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { usePinSetupStore } from '../../stores/pinSetupStore';
import { useWalletStore } from '../../stores/walletStore';

const PIN_HASH = '$argon2id$v=19$m=65536,t=3,p=4$YWJj$ZGVm';
const keychainMock = Keychain as unknown as {
  __setNextBiometryType: (type: string | null) => void;
};

const mockAlert = jest.spyOn(Alert, 'alert');

async function flushAll(): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
  }
}

type NavRef = NavigationContainerRefWithCurrent<ParamListBase>;

function currentRouteName(ref: NavRef): string | undefined {
  return ref.getCurrentRoute()?.name;
}

/** The pressable node carrying `label`, whatever wrapper renders it. */
function pressable(tr: renderer.ReactTestRenderer, label: string) {
  const node = tr.root.findAll(
    (n) =>
      n.props?.accessibilityLabel === label &&
      typeof n.props?.onPress === 'function',
  )[0];
  if (node === undefined) throw new Error(`no pressable "${label}"`);
  return node;
}

async function mountApp(): Promise<{
  tr: renderer.ReactTestRenderer;
  ref: NavRef;
}> {
  await act(async () => {
    await useWalletStore.getState().hydrate();
  });
  const ref = createNavigationContainerRef<ParamListBase>();
  let tr!: renderer.ReactTestRenderer;
  await act(async () => {
    tr = renderer.create(
      <NavigationContainer ref={ref}>
        <RootNavigator />
      </NavigationContainer>,
    );
    await flushAll();
  });
  return { tr, ref };
}

const VALID_MNEMONIC =
  'abandon ability able about above absent absorb abstract absurd abuse access accident';
const FIRST_SECRET = 'c1'.repeat(32);
const SECOND_SECRET = 'c2'.repeat(32);
const NEW_PIN = '222222';

/** A locked wallet whose biometric record the device has invalidated. */
function lockedWithInvalidatedBiometrics(): void {
  mockRust.keystoreOnDisk = true;
  mockRust.unlocked = false;
  keychainMock.__setNextBiometryType('Fingerprint');
  mockRetrieveUnlockSecret.mockRejectedValue(
    new MockedException(
      'crypto_failed',
      undefined,
      'Key permanently invalidated',
    ),
  );
}

async function openImportFromLockedScreen(
  tr: renderer.ReactTestRenderer,
): Promise<void> {
  await act(async () => {
    pressable(tr, 'Use recovery phrase').props.onPress();
    await flushAll();
  });
  const input = tr.root.findAll(
    (n) =>
      n.props?.accessibilityLabel ===
        'Recovery phrase, 12 words separated by spaces' &&
      typeof n.props?.onChangeText === 'function',
  )[0];
  await act(async () => {
    input?.props.onChangeText(VALID_MNEMONIC);
    await flushAll();
  });
}

async function pressRestore(tr: renderer.ReactTestRenderer): Promise<void> {
  await act(async () => {
    pressable(tr, 'Restore wallet from recovery phrase').props.onPress();
    await flushAll();
  });
}

/** What the owner sees on the import screen: busy overlay, input, button. */
function importScreenState(tr: renderer.ReactTestRenderer) {
  const input = tr.root.findAll(
    (n) =>
      n.props?.accessibilityLabel ===
        'Recovery phrase, 12 words separated by spaces' &&
      typeof n.props?.onChangeText === 'function',
  )[0];
  const restore = pressable(tr, 'Restore wallet from recovery phrase');
  return {
    busyOverlay:
      tr.root.findAll((n) => n.props?.accessibilityLabel === 'Importing wallet')
        .length > 0,
    inputEditable: input?.props.editable,
    restoreDisabled: restore.props.disabled,
  };
}

/** Type `pin` on the PIN pad of the mounted `screen`. */
async function enterPin(
  tr: renderer.ReactTestRenderer,
  screen: React.ComponentType,
  pin: string,
): Promise<void> {
  const root = tr.root.findByType(screen);
  for (const digit of pin) {
    await act(async () => {
      root
        .findAll(
          (n) =>
            n.props?.accessibilityLabel === `Digit ${digit}` &&
            typeof n.props?.onPress === 'function',
        )[0]
        ?.props.onPress();
      await flushAll();
    });
  }
  await act(async () => {
    await flushAll();
    await flushAll();
  });
}

describe('wallet recovery paths', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAlert.mockImplementation(() => {});
    mockWipeUnlockSecret.mockResolvedValue(undefined);
    useOnboardingStore.getState().reset();
    usePinSetupStore.getState().clearAll();
    usePinSetupStore.getState().setPinHash(PIN_HASH);
    useWalletStore.setState({
      phase: 'loading',
      address: undefined,
      balance: undefined,
      error: undefined,
    });
    keychainMock.__setNextBiometryType(null);
  });

  it('confirming "Wipe and restart" on the lost-phrase screen lands on Welcome with no wallet left', async () => {
    mockRust.keystoreOnDisk = true;
    mockRust.unlocked = true;
    // A created wallet whose one-shot reveal is already spent.
    usePinSetupStore.getState().setPhraseBackupPending(true);
    usePinSetupStore.getState().setPhraseBackupLost(true);
    let confirmWipe: (() => void) | undefined;
    mockAlert.mockImplementation((...args: unknown[]) => {
      const buttons = args[2] as Array<{ text: string; onPress?: () => void }>;
      confirmWipe = buttons.find((b) => b.text === 'Wipe and restart')?.onPress;
    });

    const { tr, ref } = await mountApp();
    expect(useWalletStore.getState().phase).toBe('unlocked');
    await act(async () => {
      ref.navigate('BackupPhrase', { screen: 'ShowPhrase' });
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('ShowPhrase');

    await act(async () => {
      pressable(tr, 'Start over with new wallet').props.onPress();
      await flushAll();
    });
    expect(confirmWipe).toBeDefined();
    await act(async () => {
      confirmWipe?.();
      await flushAll();
    });

    expect(useWalletStore.getState().phase).toBe('no_wallet');
    expect(currentRouteName(ref)).toBe('Welcome');
    expect(mockRust.keystoreOnDisk).toBe(false);
  });

  it('"Use recovery phrase" on the locked screen opens the import screen and wipes nothing', async () => {
    mockRust.keystoreOnDisk = true;
    mockRust.unlocked = false;
    // The device security changed: the biometric record no longer opens.
    keychainMock.__setNextBiometryType('Fingerprint');
    mockRetrieveUnlockSecret.mockRejectedValue(
      new MockedException(
        'crypto_failed',
        undefined,
        'Key permanently invalidated',
      ),
    );

    const { tr, ref } = await mountApp();
    expect(useWalletStore.getState().phase).toBe('locked');
    expect(currentRouteName(ref)).toBe('UnlockPin');

    await act(async () => {
      pressable(tr, 'Use recovery phrase').props.onPress();
      await flushAll();
    });

    expect(currentRouteName(ref)).toBe('ImportPhrase');
    expect(mockHandle.wipeWallet).toHaveBeenCalledTimes(0);
    expect(mockWipeUnlockSecret).toHaveBeenCalledTimes(0);
    expect(usePinSetupStore.getState().pinHash).toBe(PIN_HASH);
    expect(mockRust.keystoreOnDisk).toBe(true);
  });

  it('an import abandoned before it writes leaves the old wallet and PIN in place', async () => {
    mockRust.keystoreOnDisk = true;
    mockRust.unlocked = false;
    keychainMock.__setNextBiometryType('Fingerprint');
    mockRetrieveUnlockSecret.mockRejectedValue(
      new MockedException(
        'crypto_failed',
        undefined,
        'Key permanently invalidated',
      ),
    );

    const { tr, ref } = await mountApp();
    await act(async () => {
      pressable(tr, 'Use recovery phrase').props.onPress();
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('ImportPhrase');

    // The owner backs out without restoring, then the app starts again.
    await act(async () => {
      ref.goBack();
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('UnlockPin');
    await act(async () => {
      await useWalletStore.getState().hydrate();
      await flushAll();
    });

    expect(useWalletStore.getState().phase).toBe('locked');
    expect(mockHandle.importWalletFromMnemonic).toHaveBeenCalledTimes(0);
    expect(mockHandle.wipeWallet).toHaveBeenCalledTimes(0);
    expect(mockWipeUnlockSecret).toHaveBeenCalledTimes(0);
    expect(usePinSetupStore.getState().pinHash).toBe(PIN_HASH);
    expect(mockRust.keystoreOnDisk).toBe(true);
  });

  it('a second press while the import runs starts no second import', async () => {
    lockedWithInvalidatedBiometrics();
    let finishImport!: (address: string) => void;
    mockGenerateUnlockSecret.mockReturnValue(FIRST_SECRET);
    mockHandle.importWalletFromMnemonic.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          finishImport = resolve;
        }),
    );

    const { tr, ref } = await mountApp();
    await openImportFromLockedScreen(tr);
    await pressRestore(tr);

    expect(importScreenState(tr)).toEqual({
      busyOverlay: true,
      inputEditable: false,
      restoreDisabled: true,
    });
    // The screen's own handler, as a press that got through would call it.
    await pressRestore(tr);
    expect(mockHandle.importWalletFromMnemonic).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishImport(ADDRESS);
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('CreatePin');
    expect(mockHandle.importWalletFromMnemonic).toHaveBeenCalledTimes(1);
  });

  it('back from CreatePin after an import, the import screen works again and the new PIN seals the last import', async () => {
    lockedWithInvalidatedBiometrics();
    mockGenerateUnlockSecret
      .mockReturnValueOnce(FIRST_SECRET)
      .mockReturnValueOnce(SECOND_SECRET);
    // Rust leaves the imported wallet unlocked.
    mockHandle.importWalletFromMnemonic.mockImplementation(async () => {
      mockRust.unlocked = true;
      return ADDRESS;
    });
    mockStorePinRecord.mockResolvedValue(undefined);
    mockReplaceBiometricSecret.mockResolvedValue(undefined);

    const { tr, ref } = await mountApp();
    await openImportFromLockedScreen(tr);
    await pressRestore(tr);
    expect(currentRouteName(ref)).toBe('CreatePin');

    // The owner goes back from CreatePin to the import screen, which the
    // stack kept mounted underneath.
    await act(async () => {
      ref.goBack();
      await flushAll();
    });
    expect(currentRouteName(ref)).toBe('ImportPhrase');
    expect(importScreenState(tr)).toEqual({
      busyOverlay: false,
      inputEditable: true,
      restoreDisabled: false,
    });

    // The phrase is still there; importing it again goes through.
    await pressRestore(tr);
    expect(currentRouteName(ref)).toBe('CreatePin');
    expect(
      mockHandle.importWalletFromMnemonic.mock.calls.map((call) => call[1]),
    ).toEqual([FIRST_SECRET, SECOND_SECRET]);

    await enterPin(tr, CreatePinScreen, NEW_PIN);
    expect(currentRouteName(ref)).toBe('ConfirmPin');
    await enterPin(tr, ConfirmPinScreen, NEW_PIN);

    // Both unlock records get the secret of the keystore now on disk.
    expect(mockStorePinRecord.mock.calls).toEqual([[SECOND_SECRET, NEW_PIN]]);
    expect(mockReplaceBiometricSecret.mock.calls).toEqual([[SECOND_SECRET]]);
    expect(useOnboardingStore.getState().replacementSecret).toBeNull();
    expect(useWalletStore.getState().phase).toBe('unlocked');
  });
});
