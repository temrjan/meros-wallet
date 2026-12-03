/**
 * UnlockPinScreen — the question "use biometry again?" after a correct PIN
 * when the biometric record turned out invalidated or unusable (missing, with
 * no biometric check, malformed), the record's own unlock path, the auto-lock
 * that covers the wallet while the question is open, and the recovery banner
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
import { AppState, BackHandler, Platform, type AppStateStatus } from 'react-native';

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

/**
 * The Rust side: whether the wallet is open, and with what it was opened;
 * `lockFails` makes the next locks fail and leave it open.
 */
const mockRust: { openedWith: string | null; lockFails: boolean } = {
  openedWith: null,
  lockFails: false,
};
jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: () => ({
    hasWallet: async () => true,
    isWalletUnlocked: async () => mockRust.openedWith !== null,
    unlockWallet: async (secret: string) => {
      if (secret !== mockWalletSecret) throw new Error('wrong secret');
      mockRust.openedWith = secret;
    },
    lockWallet: async () => {
      if (mockRust.lockFails) throw new Error('lock failed');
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
import { useSettingsStore } from '../../../stores/settingsStore';
import { useWalletStore } from '../../../stores/walletStore';
import UnlockPinScreen from '../UnlockPinScreen';

const keychain = Keychain as unknown as {
  __resetKeychainMock(): void;
  __setNextBiometryType(type: string | null): void;
  __invalidateKey(service: string): void;
  __skipCallsBeforeError(count: number): void;
  __simulateNextError(args: { code?: string; message: string }): void;
  __simulateNextRawError(value: unknown): void;
  __getGetCallCounter(service: string): number;
  __setWriteStorage(storage: string): void;
};

/** The storage react-native-keychain falls back to with no biometry enrolled. */
const NO_AUTH = 'KeystoreAESGCM_NoAuth';

/** The biometric record's service — `SERVICE` in `unlockSecret.ts`. */
const BIOMETRIC = 'com.meroswallet.unlock';
const QUESTION = 'Use Fingerprint to unlock again?';
/** The question when there is no record at all. */
const QUESTION_NO_RECORD = 'Use Fingerprint to unlock?';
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

/** Either form of the question, whatever the biometry is called. */
function anyQuestionShown(tree: Tree): boolean {
  return hasLabel(tree, 'Use PIN only');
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
  await Keychain.setGenericPassword('meroswallet-unlock-user', mockWalletSecret, {
    service: BIOMETRIC,
  });
  keychain.__invalidateKey(BIOMETRIC);
}

let backHandlers: Array<() => boolean | null | undefined>;
/** Back handlers registered and not yet removed. */
let liveBackHandlers: Set<() => boolean | null | undefined>;
let appStateListeners: Set<(state: AppStateStatus) => void>;

/** Move the app between foreground and background the way RN reports it. */
function setAppState(state: AppStateStatus): void {
  (AppState as { currentState: AppStateStatus }).currentState = state;
  appStateListeners.forEach((listener) => listener(state));
}

beforeEach(() => {
  jest.clearAllMocks();
  // `mapKeychainError` only sorts errors into kinds on Android; the preset
  // defaults to iOS, where every error is `unknown` and no key is "invalidated".
  jest.replaceProperty(Platform, 'OS', 'android');
  backHandlers = [];
  liveBackHandlers = new Set();
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((event, handler) => {
    if (event === 'hardwareBackPress') {
      backHandlers.push(handler);
      liveBackHandlers.add(handler);
    }
    return { remove: () => liveBackHandlers.delete(handler) };
  });
  appStateListeners = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    appStateListeners.add(listener);
    return { remove: () => appStateListeners.delete(listener) };
  });
  (AppState as { currentState: AppStateStatus }).currentState = 'active';
  useSettingsStore.getState().setLockTimeoutSec(30);
  keychain.__resetKeychainMock();
  keychain.__setNextBiometryType(Keychain.BIOMETRY_TYPE.FINGERPRINT);
  mockRust.openedWith = null;
  mockRust.lockFails = false;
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
    await Keychain.setGenericPassword('meroswallet-unlock-user', mockWalletSecret, {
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

describe('auto-lock while the question is open', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  /** Rust locked again, the question gone without an answer, the pad back. */
  async function expectLockedWithoutAnswer(tree: Tree): Promise<void> {
    expect(mockRust.openedWith).toBeNull();
    expect(questionShown(tree)).toBe(false);
    expect(tree.root.findAllByType(PinPad)).toHaveLength(1);
    expect(useWalletStore.getState().phase).toBe('locked');
    expect(usePinSetupStore.getState().biometricOptIn).toBe(true);
    expect(await biometricRecord()).toBe(INVALIDATED);
  }

  it('an unanswered question does not keep the wallet open in Rust for an hour', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);
    expect(questionShown(tree)).toBe(true);
    expect(mockRust.openedWith).not.toBeNull(); // the design: Rust is open while the question waits

    await act(async () => {
      jest.advanceTimersByTime(60 * 60 * 1000);
      await drain();
    });

    // The same bound auto-lock gives an unlocked wallet (default 30 s): Rust
    // locked again, no way to open it with one tap.
    expect(mockRust.openedWith).toBeNull();
  });

  it('locks at the inactivity timeout, not before; the call ends and the next correct PIN asks again', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);

    await act(async () => {
      jest.advanceTimersByTime(29_000);
      await drain();
    });
    expect(questionShown(tree)).toBe(true);
    expect(mockRust.openedWith).toBe(mockWalletSecret);

    await act(async () => {
      jest.advanceTimersByTime(2_000);
      await drain();
    });
    await expectLockedWithoutAnswer(tree);

    // The first unlock call has finished: a new PIN starts a new one, and the
    // question comes back for it.
    await typePin(tree, PIN);
    expect(mockUnlockSecretViaPin).toHaveBeenCalledTimes(2);
    expect(questionShown(tree)).toBe(true);
    await press(tree, 'Use PIN only');
    expect(useWalletStore.getState().phase).toBe('unlocked');
  });

  it('leaving for the background past the timeout locks on the return', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);

    act(() => setAppState('background'));
    // In the background the inactivity check is off, so only the return can lock.
    await act(async () => {
      jest.advanceTimersByTime(31_000);
      await drain();
    });
    expect(mockRust.openedWith).toBe(mockWalletSecret);

    await act(async () => {
      setAppState('active');
      await drain();
    });
    await expectLockedWithoutAnswer(tree);
  });

  it('a lock that fails under the question still leaves the wallet closed to the app until a new PIN', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);
    mockRust.lockFails = true;

    await act(async () => {
      jest.advanceTimersByTime(31_000);
      await drain();
    });

    expect(questionShown(tree)).toBe(false);
    expect(tree.root.findAllByType(PinPad)).toHaveLength(1);
    expect(useWalletStore.getState().phase).toBe('locked');
  });

  it('also covers the answer while the system prompt for "Use Fingerprint" is up', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);
    // The write waits for the owner at the system prompt.
    let finishWrite: (() => void) | undefined;
    const realSet = Keychain.setGenericPassword;
    jest.spyOn(Keychain, 'setGenericPassword').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => {
        finishWrite = resolve;
      });
      return realSet(...args);
    });
    await press(tree, 'Use Fingerprint');
    expect(finishWrite).toBeDefined();
    expect(mockRust.openedWith).toBe(mockWalletSecret);

    await act(async () => {
      jest.advanceTimersByTime(31_000);
      await drain();
    });
    expect(mockRust.openedWith).toBeNull();

    await act(async () => {
      finishWrite?.();
      await drain();
    });
    expect(useWalletStore.getState().phase).toBe('locked');
    expect(tree.root.findAllByType(PinPad)).toHaveLength(1);
  });

  it('a short trip to the background leaves the question open', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);

    act(() => setAppState('background'));
    await act(async () => {
      jest.advanceTimersByTime(10_000);
      await drain();
    });
    await act(async () => {
      setAppState('active');
      await drain();
    });

    expect(questionShown(tree)).toBe(true);
    expect(mockRust.openedWith).toBe(mockWalletSecret);
  });

  it('"Never" keeps the question open in the foreground and after the background, as it keeps an unlocked wallet', async () => {
    useSettingsStore.getState().setLockTimeoutSec(0);
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);

    await act(async () => {
      jest.advanceTimersByTime(60 * 60 * 1000);
      await drain();
    });
    act(() => setAppState('background'));
    await act(async () => {
      jest.advanceTimersByTime(60 * 60 * 1000);
      setAppState('active');
      await drain();
    });

    expect(questionShown(tree)).toBe(true);
    expect(mockRust.openedWith).toBe(mockWalletSecret);
  });
});

describe('the question when biometry is on but there is no record', () => {
  it('no record + correct PIN: the question says biometry is not set up, without "again"', async () => {
    const tree = await mount();
    expect(await biometricRecord()).toBe('absent');

    await typePin(tree, PIN);

    const text = screenText(tree);
    expect(text).toContain(QUESTION_NO_RECORD);
    expect(text).toContain('Fingerprint unlock is not set up for this wallet.');
    expect(text.join('\n')).not.toMatch(/again/);
    expect(text.join('\n')).toMatch(/You can change this later in Settings\./);
    expect(useWalletStore.getState().phase).toBe('locked');
    expect(mockRust.openedWith).toBe(mockWalletSecret);
  });

  it('"Use Fingerprint" writes the record with the secret the PIN opened and opens the wallet', async () => {
    const tree = await mount();
    await typePin(tree, PIN);

    await press(tree, 'Use Fingerprint');

    expect(await biometricRecord()).toBe(mockWalletSecret);
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(usePinSetupStore.getState().biometricOptIn).toBe(true);
  });

  it('"Use PIN only" turns biometry off and opens the wallet; nothing is written', async () => {
    const tree = await mount();
    await typePin(tree, PIN);

    await press(tree, 'Use PIN only');

    expect(usePinSetupStore.getState().biometricOptIn).toBe(false);
    expect(await biometricRecord()).toBe('absent');
    expect(useWalletStore.getState().phase).toBe('unlocked');
  });

  it('a cancelled automatic prompt on an existing record is not "no record": no question', async () => {
    await Keychain.setGenericPassword('meroswallet-unlock-user', mockWalletSecret, {
      service: BIOMETRIC,
    });
    keychain.__skipCallsBeforeError(1);
    keychain.__simulateNextError({ code: 'E_CRYPTO_FAILED', message: 'code: 10, msg: Cancel' });
    const tree = await mount();

    await typePin(tree, PIN);

    expect(anyQuestionShown(tree)).toBe(false);
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(await biometricRecord()).toBe(mockWalletSecret);
  });

  it('another read error is not "no record" either: no question', async () => {
    keychain.__skipCallsBeforeError(1);
    keychain.__simulateNextError({ code: 'E_KEYSTORE_ACCESS_ERROR', message: 'keystore unavailable' });
    const tree = await mount();

    await typePin(tree, PIN);

    expect(anyQuestionShown(tree)).toBe(false);
    expect(useWalletStore.getState().phase).toBe('unlocked');
  });

  it('no record + wrong PIN: no question, the wallet stays closed', async () => {
    const tree = await mount();
    // The read found no record, and nothing is asked before a PIN.
    expect(anyQuestionShown(tree)).toBe(false);

    await typePin(tree, WRONG_PIN);

    expect(anyQuestionShown(tree)).toBe(false);
    expect(mockUnlockSecretViaPin).not.toHaveBeenCalled();
    expect(mockRust.openedWith).toBeNull();
    expect(useWalletStore.getState().phase).toBe('locked');
  });

  it('no record on a device without biometry: no question', async () => {
    keychain.__setNextBiometryType(null);
    const tree = await mount();

    await typePin(tree, PIN);

    expect(anyQuestionShown(tree)).toBe(false);
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(await biometricRecord()).toBe('absent');
  });

  it('no record with biometry turned off: nothing is read and nothing is asked', async () => {
    usePinSetupStore.getState().setBiometricOptIn(false);
    const tree = await mount();

    await typePin(tree, PIN);

    expect(keychain.__getGetCallCounter(BIOMETRIC)).toBe(0);
    expect(anyQuestionShown(tree)).toBe(false);
    expect(useWalletStore.getState().phase).toBe('unlocked');
  });
});

describe('the question\'s lifetime on the screen', () => {
  it('unmounting with the question open finishes the unlock call: the store follows the open wallet', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    await typePin(tree, PIN);
    expect(questionShown(tree)).toBe(true);
    expect(useWalletStore.getState().phase).toBe('locked');

    await act(async () => {
      tree.unmount();
      await drain();
    });

    // Only the end of the call refreshes the store; nothing was answered.
    expect(useWalletStore.getState().phase).toBe('unlocked');
    expect(usePinSetupStore.getState().biometricOptIn).toBe(true);
    expect(await biometricRecord()).toBe(INVALIDATED);
  });

  it('system Back is taken over only while the question is open', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    expect(liveBackHandlers.size).toBe(0);

    await typePin(tree, PIN);
    expect(questionShown(tree)).toBe(true);
    expect(liveBackHandlers.size).toBe(1);

    await press(tree, 'Use PIN only');
    expect(liveBackHandlers.size).toBe(0);
  });
});

describe('a biometric record with no biometric check (a wallet set up before any fingerprint)', () => {
  async function seedUnprotectedRecord(password = mockWalletSecret): Promise<void> {
    keychain.__setWriteStorage(NO_AUTH);
    await Keychain.setGenericPassword('meroswallet-unlock-user', password, {
      service: BIOMETRIC,
    });
  }

  it('does not open the wallet by itself, and the biometric button is gone', async () => {
    await seedUnprotectedRecord();
    const tree = await mount();

    expect(keychain.__getGetCallCounter(BIOMETRIC)).toBe(1);
    expect(mockRust.openedWith).toBeNull();
    expect(useWalletStore.getState().phase).toBe('locked');
    expect(hasLabel(tree, 'Unlock with Fingerprint')).toBe(false);
  });

  it('after the right PIN: the not-set-up question; "Use Fingerprint" rewrites the record under biometry', async () => {
    await seedUnprotectedRecord();
    const tree = await mount();
    // A fingerprint is enrolled now: the rewrite lands in a biometric storage.
    keychain.__setWriteStorage('KeystoreAESGCM');

    await typePin(tree, PIN);
    expect(screenText(tree)).toContain(QUESTION_NO_RECORD);

    await press(tree, 'Use Fingerprint');

    expect(mockToastInfo).not.toHaveBeenCalled();
    expect(useWalletStore.getState().phase).toBe('unlocked');
    const { retrieveBiometricUnlockSecret } = jest.requireActual('../../../lib/unlockSecret');
    await expect(retrieveBiometricUnlockSecret()).resolves.toBe(mockWalletSecret);
  });

  it('a rewrite that lands outside a biometric storage again is not set up: told so, wallet opens, asked again next lock', async () => {
    await seedUnprotectedRecord();
    const first = await mount();
    await typePin(first, PIN);

    await press(first, 'Use Fingerprint');

    expect(mockToastInfo).toHaveBeenCalledWith(NOT_SET_UP);
    expect(useWalletStore.getState().phase).toBe('unlocked');

    await act(async () => {
      first.unmount();
      mockRust.openedWith = null;
      await useWalletStore.getState().refresh();
    });
    const second = await mount();
    expect(mockRust.openedWith).toBeNull();
    await typePin(second, PIN);
    expect(screenText(second)).toContain(QUESTION_NO_RECORD);
  });

  it('"Use PIN only" turns biometry off and leaves the record in place', async () => {
    await seedUnprotectedRecord();
    const tree = await mount();
    await typePin(tree, PIN);

    await press(tree, 'Use PIN only');

    expect(usePinSetupStore.getState().biometricOptIn).toBe(false);
    expect(await Keychain.hasGenericPassword({ service: BIOMETRIC })).toBe(true);
    expect(useWalletStore.getState().phase).toBe('unlocked');
  });
});

describe('which failed reads count as an unusable record', () => {
  it('a malformed record: no unlock by itself, no button, and the not-set-up question after the right PIN', async () => {
    await Keychain.setGenericPassword('meroswallet-unlock-user', 'NOT-A-SECRET', {
      service: BIOMETRIC,
    });
    const tree = await mount();
    expect(mockRust.openedWith).toBeNull();
    expect(hasLabel(tree, 'Unlock with Fingerprint')).toBe(false);

    await typePin(tree, PIN);

    expect(screenText(tree)).toContain(QUESTION_NO_RECORD);
  });

  it('no record: the button is gone after the read', async () => {
    const tree = await mount();
    expect(hasLabel(tree, 'Unlock with Fingerprint')).toBe(false);
  });

  it('an invalidated record: the button is gone after the read', async () => {
    await seedInvalidatedRecord();
    const tree = await mount();
    expect(hasLabel(tree, 'Unlock with Fingerprint')).toBe(false);
  });

  it('control: a cancelled prompt on a protected record keeps the button', async () => {
    await Keychain.setGenericPassword('meroswallet-unlock-user', mockWalletSecret, {
      service: BIOMETRIC,
    });
    keychain.__skipCallsBeforeError(1);
    keychain.__simulateNextError({ code: 'E_CRYPTO_FAILED', message: 'code: 10, msg: Cancel' });
    const tree = await mount();
    expect(hasLabel(tree, 'Unlock with Fingerprint')).toBe(true);
  });

  it('a failure outside the keychain (no native code, another message) is not unusable: button kept, no question', async () => {
    keychain.__skipCallsBeforeError(1);
    keychain.__simulateNextRawError(new Error('bridge unavailable'));
    const tree = await mount();
    expect(hasLabel(tree, 'Unlock with Fingerprint')).toBe(true);

    await typePin(tree, PIN);

    expect(anyQuestionShown(tree)).toBe(false);
    expect(useWalletStore.getState().phase).toBe('unlocked');
  });
});
