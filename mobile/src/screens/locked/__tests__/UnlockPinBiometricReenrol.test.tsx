/**
 * UnlockPinScreen — the question "use biometry again?" after a correct PIN
 * when the biometric record turned out invalidated, and the recovery banner
 * text.
 *
 * What is real here: `unlockSecret.ts` except the PIN path (so reading,
 * dropping and writing the biometric record run the production code against
 * the stateful `__mocks__/react-native-keychain.ts`, which models Android's
 * invalidated key), the wallet, PIN-setup and PIN-attempt stores, and the
 * screen. What is faked: `verifyPin` (Argon2), `unlockSecretViaPin` (returns
 * a fixed test string for the right PIN), the Rust handle (a two-fact fake:
 * opened or not, and with which secret), and the presentational components.
 *
 * Outcomes are read where the owner would meet them: the biometric record in
 * the keychain, `biometricOptIn` in the store, the wallet phase, and the text
 * on screen. The secret is a test string; nothing here generates one.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { BackHandler, Platform } from 'react-native';

const mockNavigationObj = { navigate: jest.fn(), dispatch: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigationObj,
}));

/** The right PIN; any other is wrong. */
const PIN = '123456';
const WRONG_PIN = '654321';

jest.mock('../../../lib/pinHash', () => ({
  verifyPin: async (_hash: string, pin: string) => pin === '123456',
}));

/** Test stand-in for the wallet secret — a fixed string, never generated. */
const mockWalletSecret = '0123456789abcdef'.repeat(4);

const mockUnlockSecretViaPin = jest.fn();
jest.mock('../../../lib/unlockSecret', () => ({
  ...jest.requireActual('../../../lib/unlockSecret'),
  unlockSecretViaPin: (...args: unknown[]) => mockUnlockSecretViaPin(...args),
}));

/** The Rust side: whether the wallet is open, and with what it was opened. */
const mockRust: { openedWith: string | null } = { openedWith: null };
jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: () => ({
    hasWallet: async () => true,
    isWalletUnlocked: async () => mockRust.openedWith !== null,
    unlockWallet: async (secret: string) => {
      if (secret !== mockWalletSecret) throw new Error('wrong secret');
      mockRust.openedWith = secret;
    },
    lockWallet: async () => {
      mockRust.openedWith = null;
    },
    getCurrentAddress: async () => '0x1111111111111111111111111111111111111111',
    getWalletBalance: async () => ({
      totalWei: '0',
      approximateTotalFormatted: '~0 ETH',
      chains: [],
      errors: [],
      failedChainIds: [],
    }),
  }),
}));

const mockToastInfo = jest.fn();
const mockToastError = jest.fn();
jest.mock('../../../components', () => ({
  Button: (_props: Record<string, unknown>) => null,
  Spinner: (_props: Record<string, unknown>) => null,
  toast: {
    success: jest.fn(),
    error: (...args: unknown[]) => mockToastError(...args),
    info: (...args: unknown[]) => mockToastInfo(...args),
  },
}));

jest.mock('../../../components/PinPad', () => ({
  PinPad: (_props: Record<string, unknown>) => null,
}));
jest.mock('../../../components/PinDots', () => ({
  PinDots: () => null,
  PASSCODE_LENGTH: 6,
}));

import * as Keychain from 'react-native-keychain';
import { PinPad } from '../../../components/PinPad';
import { usePinAttemptsStore } from '../../../stores/pinAttemptsStore';
import { usePinSetupStore } from '../../../stores/pinSetupStore';
import { useWalletStore } from '../../../stores/walletStore';
import UnlockPinScreen from '../UnlockPinScreen';

const keychain = Keychain as unknown as {
  __resetKeychainMock(): void;
  __setNextBiometryType(type: string | null): void;
  __invalidateKey(service: string): void;
  __skipCallsBeforeError(count: number): void;
  __simulateNextError(args: { code?: string; message: string }): void;
  __getGetCallCounter(service: string): number;
};

/** The biometric record's service — `SERVICE` in `unlockSecret.ts`. */
const BIOMETRIC = 'com.rustok.unlock';
const QUESTION = 'Use Fingerprint to unlock again?';
const NOT_SET_UP = 'Biometric unlock is not set up. Use your PIN to unlock.';

type Tree = renderer.ReactTestRenderer;

async function drain(times = 50): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
  }
}

async function mount(): Promise<Tree> {
  let tree!: Tree;
  await act(async () => {
    tree = renderer.create(<UnlockPinScreen />);
    await drain();
  });
  return tree;
}

async function typePin(tree: Tree, pin: string): Promise<void> {
  for (const digit of pin) {
    await act(async () => {
      tree.root.findByType(PinPad).props.onPressDigit(digit);
      await Promise.resolve();
    });
  }
  await act(async () => {
    await drain();
  });
}

async function press(tree: Tree, label: string): Promise<void> {
  await act(async () => {
    tree.root.find((n) => n.props?.accessibilityLabel === label).props.onPress();
    await drain();
  });
}

/** Every string rendered as text, in order. */
function screenText(tree: Tree): string[] {
  const out: string[] = [];
  for (const node of tree.root.findAll((n) => typeof n.type === 'string')) {
    const children = ([] as unknown[]).concat(node.props.children);
    for (const child of children) {
      if (typeof child === 'string') out.push(child);
    }
  }
  return out;
}

function questionShown(tree: Tree): boolean {
  return screenText(tree).includes(QUESTION);
}

function hasLabel(tree: Tree, label: string): boolean {
  return tree.root.findAll((n) => n.props?.accessibilityLabel === label).length > 0;
}

/** What reading the biometric record gives now: its secret, or why not. */
async function biometricRecord(): Promise<string> {
  try {
    const result = await Keychain.getGenericPassword({ service: BIOMETRIC });
    return result === false ? 'absent' : result.password;
  } catch (e: unknown) {
    return e instanceof Error ? e.message : String(e);
  }
}

const INVALIDATED = 'Wrapped error: Key permanently invalidated';

/** A wallet whose biometric record the platform invalidated. */
async function seedInvalidatedRecord(): Promise<void> {
  await Keychain.setGenericPassword('rustok-unlock-user', mockWalletSecret, {
    service: BIOMETRIC,
  });
  keychain.__invalidateKey(BIOMETRIC);
}

let backHandlers: Array<() => boolean | null | undefined>;

beforeEach(() => {
  jest.clearAllMocks();
  // `mapKeychainError` only sorts errors into kinds on Android; the preset
  // defaults to iOS, where every error is `unknown` and no key is "invalidated".
  jest.replaceProperty(Platform, 'OS', 'android');
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((event, handler) => {
    if (event === 'hardwareBackPress') backHandlers.push(handler);
    return { remove: () => undefined };
  });
  keychain.__resetKeychainMock();
  keychain.__setNextBiometryType(Keychain.BIOMETRY_TYPE.FINGERPRINT);
  mockRust.openedWith = null;
  mockUnlockSecretViaPin.mockImplementation(async (pin: string) => {
    if (pin !== PIN) throw new Error('wrong PIN reached the PIN record');
    return mockWalletSecret;
  });
  usePinSetupStore.getState().clearAll();
  usePinSetupStore.getState().setPinHash('$argon2id$test');
  usePinSetupStore.getState().setBiometricOptIn(true);
  usePinAttemptsStore.getState().resetAttempts();
  useWalletStore.setState({ phase: 'locked', address: undefined, balance: undefined, error: undefined });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('question after a correct PIN', () => {
  it('invalidated record + correct PIN: the question is shown, once, before the wallet opens', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    expect(hasLabel(tree, 'Use recovery phrase')).toBe(true);
    expect(questionShown(tree)).toBe(false);

    await typePin(tree, PIN);

    expect(questionShown(tree)).toBe(true);
    expect(hasLabel(tree, 'Use Fingerprint')).toBe(true);
    expect(hasLabel(tree, 'Use PIN only')).toBe(true);
    // The pad and the banner are not on screen under the question.
    expect(tree.root.findAllByType(PinPad)).toHaveLength(0);
    expect(hasLabel(tree, 'Use recovery phrase')).toBe(false);
    // The wallet waits for the answer.
    expect(useWalletStore.getState().phase).toBe('locked');

    await press(tree, 'Use PIN only');
    expect(questionShown(tree)).toBe(false);
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(mockUnlockSecretViaPin).toHaveBeenCalledTimes(1);
  });

  it('"Use Fingerprint" re-creates the record with the very secret the PIN opened, and opens the wallet', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);
    expect(await biometricRecord()).toBe(INVALIDATED);

    await press(tree, 'Use Fingerprint');

    expect(mockUnlockSecretViaPin).toHaveBeenCalledWith(PIN);
    expect(await biometricRecord()).toBe(mockWalletSecret);
    expect(mockRust.openedWith).toBe(mockWalletSecret);
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(usePinSetupStore.getState().biometricOptIn).toBe(true);
    expect(mockToastInfo).not.toHaveBeenCalled();
  });

  it('"Use PIN only" turns biometry off, leaves the record, opens the wallet; the next lock has no prompt, banner or question', async () => {
    await seedInvalidatedRecord();
    const first = await mount();
    await typePin(first, PIN);
    await press(first, 'Use PIN only');

    expect(usePinSetupStore.getState().biometricOptIn).toBe(false);
    expect(await biometricRecord()).toBe(INVALIDATED);
    expect(useWalletStore.getState().phase).toBe('unlocked');

    // Next lock cycle: the wallet is locked, the screen mounts afresh.
    await act(async () => {
      first.unmount();
      mockRust.openedWith = null;
      await useWalletStore.getState().refresh();
    });
    expect(useWalletStore.getState().phase).toBe('locked');
    const readsBefore = keychain.__getGetCallCounter(BIOMETRIC);

    const second = await mount();
    expect(keychain.__getGetCallCounter(BIOMETRIC)).toBe(readsBefore);
    expect(hasLabel(second, 'Use recovery phrase')).toBe(false);
    expect(hasLabel(second, 'Unlock with Fingerprint')).toBe(false);

    await typePin(second, PIN);
    expect(questionShown(second)).toBe(false);
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(keychain.__getGetCallCounter(BIOMETRIC)).toBe(readsBefore);
  });

  it('healthy record + correct PIN: no question, the record is left as it was', async () => {
    await Keychain.setGenericPassword('rustok-unlock-user', mockWalletSecret, {
      service: BIOMETRIC,
    });
    // The automatic prompt is dismissed (the first keychain call on mount is
    // the biometry-type probe, the second is this read).
    keychain.__skipCallsBeforeError(1);
    keychain.__simulateNextError({ code: 'E_CRYPTO_FAILED', message: 'code: 13, msg: Use PIN' });
    const tree = await mount();
    expect(hasLabel(tree, 'Use recovery phrase')).toBe(false);

    await typePin(tree, PIN);

    expect(questionShown(tree)).toBe(false);
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(await biometricRecord()).toBe(mockWalletSecret);
    expect(usePinSetupStore.getState().biometricOptIn).toBe(true);
  });

  it('invalidated record + wrong PIN: no question, the record is untouched, the wallet stays locked', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    expect(hasLabel(tree, 'Use recovery phrase')).toBe(true);

    await typePin(tree, WRONG_PIN);

    expect(questionShown(tree)).toBe(false);
    expect(tree.root.findAllByType(PinPad)).toHaveLength(1);
    expect(mockUnlockSecretViaPin).not.toHaveBeenCalled();
    expect(mockRust.openedWith).toBeNull();
    expect(useWalletStore.getState().phase).toBe('locked');
    expect(await biometricRecord()).toBe(INVALIDATED);
    expect(usePinSetupStore.getState().biometricOptIn).toBe(true);
  });

  it('cancelling the system prompt on "Use Fingerprint": the wallet opens, no new record, no second question or read', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);
    const readsBefore = keychain.__getGetCallCounter(BIOMETRIC);
    // The drop of the dead record goes through; the write is cancelled the way
    // Android reports a dismissed BiometricPrompt.
    keychain.__skipCallsBeforeError(1);
    keychain.__simulateNextError({ code: 'E_CRYPTO_FAILED', message: 'code: 13, msg: Cancel' });

    await press(tree, 'Use Fingerprint');

    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(mockRust.openedWith).toBe(mockWalletSecret);
    expect(mockToastInfo).toHaveBeenCalledWith(NOT_SET_UP);
    expect(questionShown(tree)).toBe(false);
    expect(keychain.__getGetCallCounter(BIOMETRIC)).toBe(readsBefore);
    expect(mockUnlockSecretViaPin).toHaveBeenCalledTimes(1);
    // The dead record had to be dropped before the write; the cancelled write
    // left nothing in its place.
    expect(await Keychain.hasGenericPassword({ service: BIOMETRIC })).toBe(false);
  });

  it('system Back closes the question without an answer: wallet opens, record and opt-in unchanged, asked again next lock', async () => {
    await seedInvalidatedRecord();
    const first = await mount();
    await typePin(first, PIN);
    expect(questionShown(first)).toBe(true);

    const back = backHandlers[backHandlers.length - 1];
    if (back === undefined) throw new Error('no hardware back handler while the question is open');
    let handled: boolean | null | undefined;
    await act(async () => {
      handled = back();
      await drain();
    });

    expect(handled).toBe(true);
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(usePinSetupStore.getState().biometricOptIn).toBe(true);
    expect(await biometricRecord()).toBe(INVALIDATED);

    await act(async () => {
      first.unmount();
      mockRust.openedWith = null;
      await useWalletStore.getState().refresh();
    });
    const second = await mount();
    expect(hasLabel(second, 'Use recovery phrase')).toBe(true);
    await typePin(second, PIN);
    expect(questionShown(second)).toBe(true);
    await press(second, 'Use PIN only');
  });
});

describe('recovery banner text', () => {
  const NOW = 'Fingerprint unlock stopped working because the fingerprints or face data on this device changed. Your PIN still unlocks your wallet.';
  const FORGOT = 'Forgot your PIN? Restore your wallet with your 12-word recovery phrase.';

  it('says the PIN still works and the phrase is for a forgotten PIN, in Latin letters only', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();

    const text = screenText(tree);
    expect(text).toContain(NOW);
    expect(text).toContain(FORGOT);
    expect(text.join('\n')).not.toMatch(/to set up . new PIN/);
    expect(text.join('\n')).not.toMatch(/[Ѐ-ӿ]/);
    expect(hasLabel(tree, 'Use recovery phrase')).toBe(true);
  });

  it('a wallet whose PIN path reads the dead record is told only the phrase helps', async () => {
    await seedInvalidatedRecord();
    // No PIN record yet: the PIN path falls back to the dead biometric record.
    mockUnlockSecretViaPin.mockImplementation(async () => {
      const { retrieveUnlockSecret } = jest.requireActual('../../../lib/unlockSecret');
      return retrieveUnlockSecret();
    });
    const tree = await mount();
    await typePin(tree, PIN);

    const text = screenText(tree);
    expect(questionShown(tree)).toBe(false);
    expect(text).not.toContain(NOW);
    expect(text).toContain(
      'Fingerprint unlock stopped working because the fingerprints or face data on this device changed.',
    );
    expect(text).toContain('Restore your wallet with your 12-word recovery phrase to set up a new PIN.');
    expect(text.join('\n')).not.toMatch(/[Ѐ-ӿ]/);
    expect(useWalletStore.getState().phase).toBe('locked');
  });
});
