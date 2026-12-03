/**
 * ShowPhraseScreen — the PIN step: when the biometric record cannot give the
 * unlock secret (the owner refused the system prompt, its key was
 * invalidated, the record is missing, outside a biometric storage or
 * malformed) or biometry is turned off, a correct PIN opens the PIN record
 * and the phrase is revealed.
 *
 * What is real here: `unlockSecret.ts` except the PIN path (so the biometric
 * read runs the production code against the stateful
 * `__mocks__/react-native-keychain.ts`), the onboarding, PIN-setup and
 * PIN-attempt stores, the PIN step and the screen. What is faked: `verifyPin`
 * (Argon2), `unlockSecretViaPin` (a fixed test string for the right PIN), the
 * one-shot reveal in Rust, navigation and the presentational components.
 *
 * Outcomes are read where the owner meets them: whether and with what the
 * reveal was called, the words or the PIN step on screen, the shared attempt
 * limiter, and where navigation went. The secret is a test string; nothing
 * here generates one.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { BackHandler, Platform } from 'react-native';

const mockDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const reactLib = require('react');
  return {
    useNavigation: () => ({ navigate: jest.fn(), dispatch: mockDispatch }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      reactLib.useEffect(cb, [cb]);
    },
    CommonActions: {
      reset: (action: unknown) => ({ type: 'RESET', payload: action }),
      navigate: (action: unknown) => ({ type: 'NAVIGATE', payload: action }),
    },
  };
});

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

const mockWalletAddress = '0xabc123';
jest.mock('../../../stores/walletStore', () => ({
  useWalletStore: Object.assign(
    (selector: (s: unknown) => unknown) =>
      selector({ address: mockWalletAddress, refresh: async () => undefined }),
    { getState: () => ({ address: mockWalletAddress }) },
  ),
}));

const TEST_MNEMONIC =
  'abandon ability able about above absent absorb abstract absurd abuse access accident';

/** The one-shot reveal: records the secret it was called with. */
const mockReveal = jest.fn();
jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: () => ({
    revealMnemonicForOnboarding: (...args: unknown[]) => mockReveal(...args),
    lockWallet: jest.fn(),
    wipeWallet: jest.fn(),
  }),
}));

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
    WalletErrorKind: { MnemonicAlreadyRevealed: 5 },
    supportedChains: () => [],
  };
});
const { BindingsError: MockedBindingsError } = jest.requireMock(
  'react-native-meros-bridge',
) as { BindingsError: { Wallet: new (kind: number) => Error } };

const mockToastError = jest.fn();
jest.mock('../../../components', () => ({
  Button: (_props: Record<string, unknown>) => null,
  Spinner: (_props: Record<string, unknown>) => null,
  toast: {
    success: jest.fn(),
    error: (...args: unknown[]) => mockToastError(...args),
    info: jest.fn(),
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
import { useOnboardingStore } from '../../../stores/onboardingStore';
import { usePinAttemptsStore } from '../../../stores/pinAttemptsStore';
import { usePinSetupStore } from '../../../stores/pinSetupStore';
import ShowPhraseScreen from '../ShowPhraseScreen';

const keychain = Keychain as unknown as {
  __resetKeychainMock(): void;
  __invalidateKey(service: string): void;
  __simulateNextError(args: { code?: string; message: string }): void;
  __getGetCallCounter(service: string): number;
  __setWriteStorage(storage: string): void;
};

/** The biometric record's service — `SERVICE` in `unlockSecret.ts`. */
const BIOMETRIC = 'com.meroswallet.unlock';
const PIN_STEP = 'Your PIN is needed to show your recovery phrase.';
const WORDS = 'Your recovery phrase';
const RESET_TO_TABS = {
  type: 'RESET',
  payload: { index: 0, routes: [{ name: 'Tabs' }] },
};

type Tree = renderer.ReactTestRenderer;

async function drain(times = 50): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
  }
}

async function mount(): Promise<Tree> {
  let tree!: Tree;
  await act(async () => {
    tree = renderer.create(<ShowPhraseScreen />);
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

function pinStepShown(tree: Tree): boolean {
  return screenText(tree).includes(PIN_STEP);
}

function wordsShown(tree: Tree): boolean {
  return screenText(tree).includes(WORDS);
}

let liveBackHandlers: Array<() => boolean | null | undefined>;

function pressBack(): boolean | null | undefined {
  const handler = liveBackHandlers[liveBackHandlers.length - 1];
  if (handler === undefined) throw new Error('no hardware back handler');
  return handler();
}

async function seedRecord(): Promise<void> {
  await Keychain.setGenericPassword('meroswallet-unlock-user', mockWalletSecret, {
    service: BIOMETRIC,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  // `mapKeychainError` only sorts errors into kinds on Android.
  jest.replaceProperty(Platform, 'OS', 'android');
  liveBackHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    liveBackHandlers.push(handler);
    return {
      remove: () => {
        liveBackHandlers = liveBackHandlers.filter((h) => h !== handler);
      },
    };
  });
  keychain.__resetKeychainMock();
  mockUnlockSecretViaPin.mockImplementation(async (pin: string) => {
    if (pin !== PIN) throw new Error('wrong PIN reached the PIN record');
    return mockWalletSecret;
  });
  mockReveal.mockResolvedValue(TEST_MNEMONIC);
  useOnboardingStore.getState().reset();
  usePinSetupStore.getState().clearAll();
  usePinSetupStore.getState().setPinHash('$argon2id$test');
  usePinSetupStore.getState().setPhraseBackupPending(true);
  usePinSetupStore.getState().setBiometricOptIn(true);
  usePinAttemptsStore.getState().resetAttempts();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the biometric record cannot give the secret', () => {
  it('invalidated record: PIN step, a wrong PIN reveals nothing, the right one reveals with the PIN record\'s secret', async () => {
    await seedRecord();
    keychain.__invalidateKey(BIOMETRIC);
    const tree = await mount();

    expect(mockReveal).not.toHaveBeenCalled();
    expect(pinStepShown(tree)).toBe(true);

    await typePin(tree, WRONG_PIN);
    expect(mockReveal).not.toHaveBeenCalled();
    expect(mockUnlockSecretViaPin).not.toHaveBeenCalled();
    expect(pinStepShown(tree)).toBe(true);

    await typePin(tree, PIN);
    expect(mockUnlockSecretViaPin).toHaveBeenCalledWith(PIN);
    expect(mockReveal).toHaveBeenCalledTimes(1);
    expect(mockReveal).toHaveBeenCalledWith(mockWalletAddress, mockWalletSecret);
    expect(wordsShown(tree)).toBe(true);
    expect(pinStepShown(tree)).toBe(false);
    expect(usePinSetupStore.getState().phraseBackupLost).toBe(true);
  });

  it('no record: PIN step, then the words', async () => {
    const tree = await mount();

    expect(pinStepShown(tree)).toBe(true);
    await typePin(tree, PIN);

    expect(mockReveal).toHaveBeenCalledWith(mockWalletAddress, mockWalletSecret);
    expect(wordsShown(tree)).toBe(true);
  });

  it('biometry turned off: the record is not read at all; PIN step, then the words', async () => {
    usePinSetupStore.getState().setBiometricOptIn(false);
    await seedRecord();
    const tree = await mount();

    expect(keychain.__getGetCallCounter(BIOMETRIC)).toBe(0);
    expect(pinStepShown(tree)).toBe(true);
    await typePin(tree, PIN);

    expect(mockReveal).toHaveBeenCalledWith(mockWalletAddress, mockWalletSecret);
    expect(wordsShown(tree)).toBe(true);
  });

  it('a spent reveal after the right PIN goes to the lost-phrase screen, as on the biometric path', async () => {
    mockReveal.mockRejectedValue(new MockedBindingsError.Wallet(5));
    const tree = await mount();

    await typePin(tree, PIN);

    expect(useOnboardingStore.getState().state.step).toBe('reveal_unavailable');
    expect(usePinSetupStore.getState().phraseBackupLost).toBe(true);
    expect(screenText(tree)).toContain('Recovery phrase is no longer available');
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('a PIN record that fails after a matching PIN reveals nothing and returns home', async () => {
    mockUnlockSecretViaPin.mockRejectedValue(new Error('pin record unreadable'));
    const tree = await mount();

    await typePin(tree, PIN);

    expect(mockReveal).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith(
      'Could not reveal recovery phrase. Returning to home.',
    );
    expect(mockDispatch).toHaveBeenCalledWith(RESET_TO_TABS);
  });
});

describe('wrong PINs on the PIN step', () => {
  it('count against the same limiter as the unlock screen, which then locks the pad', async () => {
    const tree = await mount();

    await typePin(tree, WRONG_PIN);
    expect(usePinAttemptsStore.getState().failedAttempts).toBe(1);
    await typePin(tree, WRONG_PIN);
    await typePin(tree, WRONG_PIN);

    expect(usePinAttemptsStore.getState().failedAttempts).toBe(3);
    expect(usePinAttemptsStore.getState().lockoutUntil).not.toBeNull();
    expect(tree.root.findByType(PinPad).props.disabled).toBe(true);
    expect(
      tree.root.findAll((n) =>
        String(n.props?.accessibilityLabel ?? '').startsWith('Lockout — wait'),
      ).length,
    ).toBeGreaterThan(0);
    expect(mockReveal).not.toHaveBeenCalled();
  });

  it('a lockout started on the unlock screen holds here too', async () => {
    const attempts = usePinAttemptsStore.getState();
    attempts.recordFailedAttempt();
    attempts.recordFailedAttempt();
    attempts.recordFailedAttempt();
    const tree = await mount();

    expect(tree.root.findByType(PinPad).props.disabled).toBe(true);
  });

  it('the right PIN clears the count, as on the unlock screen', async () => {
    const tree = await mount();
    await typePin(tree, WRONG_PIN);
    expect(usePinAttemptsStore.getState().failedAttempts).toBe(1);

    await typePin(tree, PIN);

    expect(usePinAttemptsStore.getState().failedAttempts).toBe(0);
  });
});

describe('the working biometric path is unchanged', () => {
  it('a healthy record reveals with its own secret and never asks for the PIN', async () => {
    await seedRecord();
    const tree = await mount();

    expect(tree.root.findAllByType(PinPad)).toHaveLength(0);
    expect(pinStepShown(tree)).toBe(false);
    expect(mockUnlockSecretViaPin).not.toHaveBeenCalled();
    expect(mockReveal).toHaveBeenCalledWith(mockWalletAddress, mockWalletSecret);
    expect(wordsShown(tree)).toBe(true);
  });

});

describe('the owner refuses the system prompt on a healthy record', () => {
  it.each([
    ['"Use PIN"', 'code: 13, msg: Use PIN'],
    ['a cancel', 'code: 10, msg: Cancel'],
    ['a biometric lockout', 'code: 7, msg: Too many attempts. Try again later.'],
  ])('%s leads to the PIN step, not home; the right PIN reveals', async (_name, message) => {
    await seedRecord();
    keychain.__simulateNextError({ code: 'E_CRYPTO_FAILED', message });
    const tree = await mount();

    expect(mockReveal).not.toHaveBeenCalled();
    expect(pinStepShown(tree)).toBe(true);
    expect(mockDispatch).not.toHaveBeenCalled();

    await typePin(tree, PIN);
    expect(mockReveal).toHaveBeenCalledWith(mockWalletAddress, mockWalletSecret);
    expect(wordsShown(tree)).toBe(true);
  });
});

describe('a record the no-PIN path must not trust', () => {
  it('a record with no biometric check reveals nothing by itself: PIN step, then the words', async () => {
    keychain.__setWriteStorage('KeystoreAESGCM_NoAuth');
    await seedRecord();
    const tree = await mount();

    expect(keychain.__getGetCallCounter(BIOMETRIC)).toBe(1);
    expect(mockReveal).not.toHaveBeenCalled();
    expect(pinStepShown(tree)).toBe(true);

    await typePin(tree, PIN);
    expect(mockUnlockSecretViaPin).toHaveBeenCalledWith(PIN);
    expect(mockReveal).toHaveBeenCalledWith(mockWalletAddress, mockWalletSecret);
  });

  it('a malformed record: PIN step', async () => {
    await Keychain.setGenericPassword('meroswallet-unlock-user', 'NOT-A-SECRET', {
      service: BIOMETRIC,
    });
    const tree = await mount();

    expect(mockReveal).not.toHaveBeenCalled();
    expect(pinStepShown(tree)).toBe(true);
  });
});

describe('leaving the PIN step', () => {
  it('"Not now" returns home with nothing revealed', async () => {
    const tree = await mount();

    await act(async () => {
      tree.root.find((n) => n.props?.accessibilityLabel === 'Not now').props.onPress();
      await drain();
    });

    expect(mockDispatch).toHaveBeenCalledWith(RESET_TO_TABS);
    expect(mockReveal).not.toHaveBeenCalled();
  });

  it('system Back does not leave the PIN step while a matching PIN can still reveal; the words then show', async () => {
    // The PIN matches; reading the PIN record is still pending.
    let release!: (secret: string) => void;
    mockUnlockSecretViaPin.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    const tree = await mount();
    expect(pinStepShown(tree)).toBe(true);
    await typePin(tree, PIN);
    expect(mockUnlockSecretViaPin).toHaveBeenCalledWith(PIN);
    expect(mockReveal).not.toHaveBeenCalled();

    mockDispatch.mockClear();
    let handled: boolean | null | undefined;
    await act(async () => {
      handled = pressBack();
      await drain();
    });
    expect(handled).toBe(true);
    expect(mockDispatch).not.toHaveBeenCalled();

    await act(async () => {
      release(mockWalletSecret);
      await drain();
    });
    expect(mockReveal).toHaveBeenCalledTimes(1);
    expect(wordsShown(tree)).toBe(true);
  });

  it('system Back leaves the PIN step, but is consumed once the words are on screen', async () => {
    const first = await mount();
    expect(pinStepShown(first)).toBe(true);
    let handled: boolean | null | undefined;
    await act(async () => {
      handled = pressBack();
      await drain();
    });
    expect(handled).toBe(true);
    expect(mockDispatch).toHaveBeenCalledWith(RESET_TO_TABS);
    expect(mockReveal).not.toHaveBeenCalled();

    await act(async () => {
      first.unmount();
      await drain();
    });
    mockDispatch.mockClear();
    useOnboardingStore.getState().reset();
    const second = await mount();
    await typePin(second, PIN);
    expect(wordsShown(second)).toBe(true);

    await act(async () => {
      handled = pressBack();
      await drain();
    });
    expect(handled).toBe(true);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(wordsShown(second)).toBe(true);
  });
});
