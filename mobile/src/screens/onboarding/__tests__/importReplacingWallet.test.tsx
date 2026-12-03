/**
 * Importing a recovery phrase over a locked wallet.
 *
 * "Use recovery phrase" is offered on the locked screen after the biometric
 * unlock record reported "Key permanently invalidated". The import screen it
 * opens must reach Rust anyway, and the stored unlock records of the old
 * wallet must stay as they are until the new keystore is on disk.
 *
 * Runs the real `unlockSecret` module on the keychain mock: a mock of the
 * unlock-secret helpers would hide exactly the read of the old record this
 * file is about. `__invalidateKey` makes the old biometric record behave as
 * on Android: the entry still exists, every read or write of it fails.
 *
 * The finished path continues into the real `ConfirmPinScreen`, which
 * writes the new secret to both records once the new PIN is confirmed.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import * as Keychain from 'react-native-keychain';

// Same input-dependent KDF stand-in as `pinRecord.test.ts`: a constant key
// would let a wrong PIN open a record.
jest.mock('react-native-argon2', () => ({
  __esModule: true,
  default: jest.fn(async (pin: string, saltHex: string) => {
    /* eslint-disable no-bitwise -- an FNV/xorshift stand-in needs bitwise
       mixing; this is a test stub for a KDF, not production crypto. */
    let acc = 0x811c9dc5;
    for (const ch of `${pin}|${saltHex}`) {
      acc = Math.imul(acc ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    }
    let out = '';
    let state = acc;
    while (out.length < 64) {
      state = Math.imul(state ^ (state >>> 15), 0x2545f491) >>> 0;
      out += state.toString(16).padStart(8, '0');
    }
    /* eslint-enable no-bitwise */
    return { rawHash: out.slice(0, 64), encodedHash: '$argon2id$stub' };
  }),
}));

const mockNavigate = jest.fn();
// Stable objects: ConfirmPin lists `navigation` in an effect's dependencies.
const mockNavigationObj = { navigate: mockNavigate, goBack: jest.fn() };
const mockRouteObj = {
  params: { expectedHash: '$argon2id$stub', walletAlreadyCreated: true },
};
jest.mock('@react-navigation/native', () => {
  const ReactActual = jest.requireActual<typeof React>('react');
  return {
    useNavigation: () => mockNavigationObj,
    useRoute: () => mockRouteObj,
    // The screen is focused once, when it mounts.
    useFocusEffect: (cb: () => void) => ReactActual.useEffect(cb, []),
  };
});

// The PIN hash check is not what this file is about.
jest.mock('../../../lib/pinHash', () => ({
  verifyPin: jest.fn(async () => true),
}));

const mockImportWalletFromMnemonic = jest.fn();
jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: () => ({
    importWalletFromMnemonic: mockImportWalletFromMnemonic,
    // Read by walletStore.refresh() at the end of the ConfirmPin commit:
    // the import left the new wallet unlocked.
    hasWallet: async () => true,
    isWalletUnlocked: async () => true,
    getCurrentAddress: async () => '0xabc123',
    getWalletBalance: async () => undefined,
  }),
}));

// Same bridge stand-in as ImportPhraseScreen.test.tsx: the screen's catch
// branch needs `BindingsError.Wallet` to exist.
jest.mock('react-native-meros-bridge', () => {
  class MockWalletError extends Error {
    inner: { kind: number };
    constructor(kind: number) {
      super('MockWalletError');
      this.inner = { kind };
    }
  }
  return {
    BindingsError: { Wallet: MockWalletError },
    WalletErrorKind: { InvalidMnemonic: 7 },
    // The activity store reads the chain list when it loads.
    supportedChains: () => [],
  };
});

const mockToastError = jest.fn();
const mockToastInfo = jest.fn();
jest.mock('../../../components', () => ({
  Button: jest.fn(() => null),
  Spinner: jest.fn(() => null),
  toast: {
    success: jest.fn(),
    error: (...args: unknown[]) => mockToastError(...args),
    info: (...args: unknown[]) => mockToastInfo(...args),
  },
}));

type PinPadCapture = { onPressDigit?: (digit: string) => void };
const pinPadProps: PinPadCapture = {};
jest.mock('../../../components/PinPad', () => ({
  PinPad: (props: PinPadCapture) => {
    Object.assign(pinPadProps, props);
    return null;
  },
}));
jest.mock('../../../components/PinDots', () => ({
  PinDots: () => null,
  PASSCODE_LENGTH: 6,
}));

import ImportPhraseScreen from '../ImportPhraseScreen';
import ConfirmPinScreen from '../ConfirmPinScreen';
import {
  getOrCreateUnlockSecret,
  retrieveSecretWithPin,
  retrieveUnlockSecret,
  storePinRecord,
} from '../../../lib/unlockSecret';
import * as unlockSecret from '../../../lib/unlockSecret';
import { useOnboardingStore } from '../../../stores/onboardingStore';
import { usePinSetupStore } from '../../../stores/pinSetupStore';
import { useWalletStore } from '../../../stores/walletStore';

const keychainMock = Keychain as unknown as {
  __resetKeychainMock: () => void;
  __invalidateKey: (service: string) => void;
};

const BIOMETRIC_SERVICE = 'com.meroswallet.unlock';
const PIN_SERVICE = 'com.meroswallet.unlock.pin';
const OLD_SECRET = 'ab'.repeat(32);
const OLD_PIN = '111111';
const NEW_PIN = '222222';

const VALID_MNEMONIC =
  'abandon ability able about above absent absorb abstract absurd abuse access accident';

async function flushAll(): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    await Promise.resolve();
  }
}

async function submitValidPhrase(): Promise<void> {
  let tr!: renderer.ReactTestRenderer;
  await act(async () => {
    tr = renderer.create(<ImportPhraseScreen />);
    await flushAll();
  });
  const input = tr.root.findAll(
    (n) =>
      n.props?.accessibilityLabel ===
      'Recovery phrase, 12 words separated by spaces',
  )[0];
  await act(async () => {
    input?.props.onChangeText?.(VALID_MNEMONIC);
    await flushAll();
  });
  const submit = tr.root.findAll(
    (n) =>
      n.props?.accessibilityLabel === 'Restore wallet from recovery phrase',
  )[0];
  await act(async () => {
    submit?.props.onPress?.();
    await flushAll();
  });
}

/** Confirm `NEW_PIN` on the real ConfirmPin screen and let its commit run. */
async function confirmNewPin(): Promise<void> {
  await act(async () => {
    renderer.create(<ConfirmPinScreen />);
    await flushAll();
  });
  for (const digit of NEW_PIN) {
    await act(async () => {
      pinPadProps.onPressDigit?.(digit);
      await flushAll();
    });
  }
  await act(async () => {
    await flushAll();
  });
}

/** The secret the import handed to Rust, i.e. the one its keystore uses. */
function importedSecret(): string {
  return mockImportWalletFromMnemonic.mock.calls[0]?.[1] as string;
}

async function expectOldRecordsUntouched(): Promise<void> {
  // The PIN record still opens the old wallet's secret with the old PIN…
  await expect(retrieveSecretWithPin(OLD_PIN)).resolves.toBe(OLD_SECRET);
  // …and the biometric record is still the old, invalidated one.
  await expect(Keychain.hasGenericPassword({ service: BIOMETRIC_SERVICE }))
    .resolves.toBe(true);
  await expect(retrieveUnlockSecret()).rejects.toMatchObject({
    nativeMessage: expect.stringContaining('Key permanently invalidated'),
  });
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('importing a recovery phrase over a locked wallet', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    useOnboardingStore.getState().reset();
    mockImportWalletFromMnemonic.mockResolvedValue('0xabc123');
    // The old wallet: locked, with its biometric record and its PIN record.
    useWalletStore.setState({ phase: 'locked' });
    await Keychain.setGenericPassword('meroswallet-unlock-user', OLD_SECRET, {
      service: BIOMETRIC_SERVICE,
    });
    await storePinRecord(OLD_SECRET, OLD_PIN);
  });

  it('with a readable biometric record the import reaches Rust', async () => {
    await submitValidPhrase();
    expect(mockImportWalletFromMnemonic).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('CreatePin', {
      walletAlreadyCreated: true,
    });
  });

  it('with the biometric record invalidated the import still reaches Rust', async () => {
    keychainMock.__invalidateKey(BIOMETRIC_SERVICE);
    await submitValidPhrase();
    expect({
      importCalls: mockImportWalletFromMnemonic.mock.calls.length,
      toasts: mockToastError.mock.calls,
    }).toEqual({ importCalls: 1, toasts: [] });
    expect(mockNavigate).toHaveBeenCalledWith('CreatePin', {
      walletAlreadyCreated: true,
    });
  });

  it('an import that fails in Rust leaves the old records as they were', async () => {
    keychainMock.__invalidateKey(BIOMETRIC_SERVICE);
    mockImportWalletFromMnemonic.mockRejectedValue(new Error('disk full'));
    await submitValidPhrase();
    expect(mockImportWalletFromMnemonic).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith('Import failed. Please try again.');
    expect(useOnboardingStore.getState().replacementSecret).toBeNull();
    await expectOldRecordsUntouched();
  });

  it('a written import keeps the old records until the new PIN is confirmed', async () => {
    keychainMock.__invalidateKey(BIOMETRIC_SERVICE);
    await submitValidPhrase();
    // A new secret, not the old wallet's, and nothing stored yet.
    expect(importedSecret()).toMatch(/^[0-9a-f]{64}$/);
    expect(importedSecret()).not.toBe(OLD_SECRET);
    expect(useOnboardingStore.getState().replacementSecret).toBe(importedSecret());
    await expectOldRecordsUntouched();
  });

  it('confirming the new PIN writes the imported secret to both records', async () => {
    keychainMock.__invalidateKey(BIOMETRIC_SERVICE);
    await submitValidPhrase();
    const secret = importedSecret();

    await confirmNewPin();

    await expect(retrieveSecretWithPin(NEW_PIN)).resolves.toBe(secret);
    await expect(retrieveUnlockSecret()).resolves.toBe(secret);
    expect(useOnboardingStore.getState().replacementSecret).toBeNull();
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(mockToastInfo).not.toHaveBeenCalled();
  });

  it('a failed biometric write still finishes with the PIN on the new wallet', async () => {
    keychainMock.__invalidateKey(BIOMETRIC_SERVICE);
    await submitValidPhrase();
    const secret = importedSecret();
    // Only the biometric write fails (e.g. the owner cancels its prompt).
    const mockedSet = Keychain.setGenericPassword;
    jest
      .spyOn(Keychain, 'setGenericPassword')
      .mockImplementation(async (username, password, options) => {
        if (options?.service === BIOMETRIC_SERVICE) {
          throw Object.assign(new Error('Wrapped error: write cancelled'), {
            code: 'E_CRYPTO_FAILED',
          });
        }
        return mockedSet(username, password, options);
      });

    await confirmNewPin();

    await expect(retrieveSecretWithPin(NEW_PIN)).resolves.toBe(secret);
    expect(mockToastInfo).toHaveBeenCalledWith(
      'Biometric unlock is not set up. Use your PIN to unlock.',
    );
    expect(useOnboardingStore.getState().replacementSecret).toBeNull();
    expect(useWalletStore.getState().phase).toBe('unlocked');
  });

  // ConfirmPin writes the PIN record, then the PIN hash, and only then the
  // biometric record. While the PIN path does not match the new keystore,
  // the old, invalidated biometric record is what keeps "Use recovery
  // phrase" on the locked screen, so it must survive a failed PIN write.
  it('a PIN record that cannot be written leaves the biometric record alone', async () => {
    const OLD_PIN_HASH = '$argon2id$old';
    usePinSetupStore.getState().setPinHash(OLD_PIN_HASH);
    keychainMock.__invalidateKey(BIOMETRIC_SERVICE);
    await submitValidPhrase();
    const secret = importedSecret();
    const replaceBiometric = jest.spyOn(unlockSecret, 'replaceBiometricSecret');
    const mockedSet = Keychain.setGenericPassword;
    jest
      .spyOn(Keychain, 'setGenericPassword')
      .mockImplementation(async (username, password, options) => {
        if (options?.service === PIN_SERVICE) {
          throw Object.assign(new Error('Wrapped error: write failed'), {
            code: 'E_CRYPTO_FAILED',
          });
        }
        return mockedSet(username, password, options);
      });

    await confirmNewPin();

    expect(mockToastError).toHaveBeenCalledWith(
      'Could not save secure key. Please try again.',
    );
    expect(replaceBiometric).not.toHaveBeenCalled();
    await expectOldRecordsUntouched();
    expect(usePinSetupStore.getState().pinHash).toBe(OLD_PIN_HASH);
    // The imported keystore stays on disk: PIN setup can be retried with it.
    expect(useOnboardingStore.getState().replacementSecret).toBe(secret);
    expect(mockNavigate).toHaveBeenLastCalledWith('CreatePin', {
      walletAlreadyCreated: true,
    });
    expect(useWalletStore.getState().phase).toBe('locked');
  });
});

describe('importing a recovery phrase with no wallet on the device', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    keychainMock.__resetKeychainMock();
    useOnboardingStore.getState().reset();
    mockImportWalletFromMnemonic.mockResolvedValue('0xabc123');
    useWalletStore.setState({ phase: 'no_wallet' });
  });

  it('stores the biometric record before the import, as before', async () => {
    await submitValidPhrase();
    expect(mockImportWalletFromMnemonic).toHaveBeenCalledTimes(1);
    await expect(getOrCreateUnlockSecret()).resolves.toBe(importedSecret());
    expect(useOnboardingStore.getState().replacementSecret).toBeNull();
  });
});
