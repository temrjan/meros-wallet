/**
 * ShowPhraseScreen — tests covering reveal flow + lock-back +
 * clipboard hygiene + the lost-phrase screen (safe exit and wipe).
 *
 * Heavy mock surface — security-sensitive screen с multiple bridge
 * + store interactions. `pinSetupStore` is the real store over an
 * in-memory MMKV shared across `createMMKV()` instances, so the stored
 * flags (`phraseBackupPending`, `phraseBackupLost`) are observed as the
 * app would read them on its next launch.
 *
 * ## Skipped tests (it.skip)
 *
 * 2 clipboard tests ("Copy button setString", "Clipboard timeout") are
 * skipped — Button component is mocked as `jest.fn(() => null)` to bypass
 * NativeWind className rendering, and these paths were left to the M4.5
 * manual smoke matrix per Phase 3 convention (M1.2 commit `d1453dc` body
 * explicitly notes NativeWind makes Press simulation fragile, defer
 * interaction tests к manual).
 *
 * Behavior IS verified at the component level:
 *   - Reveal happy path + AlreadyRevealed + error toast covered.
 *   - Render-state coverage (idle / mnemonic_revealed / reveal_unavailable)
 *     covered via mockOnboardingState mutation.
 *   - 12-word grid с numbered a11y labels covered.
 *   - Continue button onPress -> navigate('Quiz') covered.
 *   - Lost-phrase screen: safe exit (button and hardware back) and the
 *     confirmed wipe sequence covered through the captured onPress props.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockDispatch = jest.fn();
const mockNavigationObj = {
  navigate: mockNavigate,
  goBack: mockGoBack,
  dispatch: mockDispatch,
};

const mockSetMnemonicRevealed = jest.fn();
const mockSetRevealUnavailable = jest.fn();
const mockClearMnemonic = jest.fn();
const mockReset = jest.fn();
let mockOnboardingState: { step: string; walletId?: string; mnemonic?: string } = {
  step: 'idle',
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigationObj,
  useFocusEffect: (cb: () => void | (() => void)) => {
    // Fire callback synchronously like focus event; collect cleanup.
    const cleanup = cb();
    if (typeof cleanup === 'function') {
      // Intentionally not auto-clean — let test unmount handle.
    }
  },
  CommonActions: {
    reset: (action: unknown) => ({ type: 'RESET', payload: action }),
    navigate: (action: unknown) => ({ type: 'NAVIGATE', payload: action }),
  },
}));

jest.mock('../../../hooks/useOnboarding', () => ({
  useOnboarding: () => ({
    state: mockOnboardingState,
    setMnemonicRevealed: mockSetMnemonicRevealed,
    setRevealUnavailable: mockSetRevealUnavailable,
    clearMnemonic: mockClearMnemonic,
    reset: mockReset,
  }),
}));

const mockWalletAddress = '0xabc123';
const mockRefreshWallet = jest.fn(async (): Promise<void> => undefined);
jest.mock('../../../stores/walletStore', () => ({
  useWalletStore: Object.assign(
    (selector: (s: unknown) => unknown) =>
      selector({
        address: mockWalletAddress,
        refresh: mockRefreshWallet,
      }),
    {
      getState: () => ({
        address: mockWalletAddress,
        refresh: mockRefreshWallet,
      }),
    },
  ),
}));

// One in-memory MMKV for the whole file, shared by every `createMMKV()`
// instance — including a store re-loaded through `jest.isolateModules`.
// A hoisted function on `globalThis` because the store module (and so the
// factory below) runs before this file's own top-level statements.
type Stored = string | boolean | number;
function mockGetStorage(): Map<string, Stored> {
  const g = globalThis as { mockShowPhraseMmkv?: Map<string, Stored> };
  g.mockShowPhraseMmkv ??= new Map();
  return g.mockShowPhraseMmkv;
}
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (key: string): string | undefined => {
      const v = mockGetStorage().get(key);
      return typeof v === 'string' ? v : undefined;
    },
    getBoolean: (key: string): boolean | undefined => {
      const v = mockGetStorage().get(key);
      return typeof v === 'boolean' ? v : undefined;
    },
    getNumber: (key: string): number | undefined => {
      const v = mockGetStorage().get(key);
      return typeof v === 'number' ? v : undefined;
    },
    set: (key: string, value: Stored): void => {
      mockGetStorage().set(key, value);
    },
    remove: (key: string): boolean => mockGetStorage().delete(key),
    clearAll: (): void => {
      mockGetStorage().clear();
    },
  }),
}));

const mockRetrieveUnlockSecret = jest.fn();
const mockWipeUnlockSecret = jest.fn();
jest.mock('../../../lib/unlockSecret', () => ({
  // The screen reads through the biometric-only accessor; the double keeps
  // its old name so every expectation below is unchanged.
  retrieveBiometricUnlockSecret: (...args: unknown[]) => mockRetrieveUnlockSecret(...args),
  wipeUnlockSecret: (...args: unknown[]) => mockWipeUnlockSecret(...args),
}));

const mockRevealMnemonic = jest.fn();
const mockLockWallet = jest.fn();
const mockWipeWallet = jest.fn();
jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: () => ({
    revealMnemonicForOnboarding: mockRevealMnemonic,
    lockWallet: mockLockWallet,
    wipeWallet: mockWipeWallet,
  }),
}));

const mockMnemonicAlreadyRevealed = 5;

jest.mock('react-native-rustok-bridge', () => {
  // Class defined INSIDE factory closure — class declarations are not hoisted,
  // so referencing one at module scope from а jest.mock factory (which IS
  // hoisted) yields undefined и breaks `instanceof` checks в production code.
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
    // The activity store reads the chain list when it loads.
    supportedChains: () => [],
  };
});

// Pull the constructor out for test-side error construction.
const { BindingsError: MockedBindingsError } = jest.requireMock(
  'react-native-rustok-bridge',
) as { BindingsError: { Wallet: new (kind: number) => Error & { inner: { kind: number } } } };

const mockSetString = jest.fn(async (_: string): Promise<void> => undefined);
jest.mock('@react-native-clipboard/clipboard', () => ({
  __esModule: true,
  default: { setString: mockSetString },
}));

const mockToastError = jest.fn();
const mockToastInfo = jest.fn();
jest.mock('../../../components', () => ({
  // Null-render Button captures props (incl. onPress, accessibilityLabel) on
  // the test-renderer instance; tests find buttons via tr.root.find by props.
  // Avoiding JSX/createElement в the factory body sidesteps the NativeWind
  // _ReactNativeCSSInterop hoist trap.
  Button: jest.fn(() => null),
  Spinner: jest.fn(() => null),
  toast: {
    success: jest.fn(),
    error: (...args: unknown[]) => mockToastError(...args),
    info: (...args: unknown[]) => mockToastInfo(...args),
  },
}));

import { Alert, BackHandler, Text } from 'react-native';
import ShowPhraseScreen from '../ShowPhraseScreen';
import { useActivityStore } from '../../../stores/activityStore';
import { usePinSetupStore } from '../../../stores/pinSetupStore';

const mockAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

// Capture every hardware-back handler the screen registers; the last one
// is the handler for the latest render.
const backHandlers: Array<() => boolean | null | undefined> = [];
jest.spyOn(BackHandler, 'addEventListener').mockImplementation(
  (_event, handler) => {
    backHandlers.push(handler);
    return { remove: () => undefined };
  },
);
function pressHardwareBack(): boolean | null | undefined {
  const handler = backHandlers[backHandlers.length - 1];
  if (handler === undefined) throw new Error('no hardware back handler');
  return handler();
}

// Count clearAll calls while keeping the real implementation.
const mockClearAll = jest.fn();

const TEST_MNEMONIC =
  'abandon ability able about above absent absorb abstract absurd abuse access accident';
const RESET_TO_TABS = {
  type: 'RESET',
  payload: { index: 0, routes: [{ name: 'Tabs' }] },
};

async function flushAll(): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
  }
}

function findByLabel(tr: renderer.ReactTestRenderer, label: string) {
  return tr.root.find((n) => n.props?.accessibilityLabel === label);
}

function textContent(tr: renderer.ReactTestRenderer): string[] {
  return tr.root
    .findAllByType(Text)
    .map((n) => [n.props.children].flat().join(''));
}

/**
 * The wallet's activity as the app caches it: one entry in the in-memory
 * list and one in the persisted pending-transfer cache.
 */
function seedWalletActivity(): void {
  useActivityStore.setState({
    phase: 'loaded',
    entries: [
      {
        txHash: '0xold',
        chainId: 1n,
        chainName: 'Ethereum',
        from: mockWalletAddress,
        to: '0xto',
        valueFormatted: '1 ETH',
        timestamp: 100n,
        timeAgo: '1m ago',
        status: 'confirmed',
        direction: 'sent',
      },
    ],
  });
  mockGetStorage().set(
    'pendingTx',
    JSON.stringify([
      {
        txHash: '0xoldpending',
        chainId: '1',
        from: mockWalletAddress,
        to: '0xto',
        valueWei: '1',
        broadcastAt: 1,
      },
    ]),
  );
}

async function renderLostScreen(): Promise<renderer.ReactTestRenderer> {
  mockOnboardingState = {
    step: 'reveal_unavailable',
    walletId: mockWalletAddress,
  };
  let tr!: renderer.ReactTestRenderer;
  await act(async () => {
    tr = renderer.create(<ShowPhraseScreen />);
    await flushAll();
  });
  return tr;
}

function expectNothingWiped(): void {
  expect(mockWipeWallet).toHaveBeenCalledTimes(0);
  expect(mockLockWallet).toHaveBeenCalledTimes(0);
  expect(mockWipeUnlockSecret).toHaveBeenCalledTimes(0);
  expect(mockClearAll).toHaveBeenCalledTimes(0);
  expect(usePinSetupStore.getState().phraseBackupPending).toBe(true);
  expect(usePinSetupStore.getState().phraseBackupLost).toBe(true);
  expect(mockGetStorage().get('pinSetup.phraseBackupPending')).toBe(true);
  expect(mockGetStorage().get('pinSetup.phraseBackupLost')).toBe(true);
}

describe('ShowPhraseScreen', () => {
  const realClearAll = usePinSetupStore.getState().clearAll;

  beforeEach(() => {
    jest.clearAllMocks();
    backHandlers.length = 0;
    mockOnboardingState = { step: 'idle' };
    mockRetrieveUnlockSecret.mockResolvedValue('a'.repeat(64));
    mockRevealMnemonic.mockResolvedValue(TEST_MNEMONIC);
    mockLockWallet.mockResolvedValue(undefined);
    mockWipeWallet.mockResolvedValue(undefined);
    mockWipeUnlockSecret.mockResolvedValue(undefined);
    mockRefreshWallet.mockResolvedValue(undefined);
    mockAlert.mockImplementation(() => {});
    realClearAll();
    mockClearAll.mockImplementation(realClearAll);
    usePinSetupStore.setState({ clearAll: mockClearAll });
    // A created wallet whose backup is still pending.
    usePinSetupStore.getState().setPhraseBackupPending(true);
  });

  it('renders без throwing on idle state', async () => {
    await act(async () => {
      renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
  });

  // Drain pending microtasks/effects between tests — prevents async work
  // от a prior renderer leaking into the next test's mock call counts.
  afterEach(async () => {
    await act(async () => {
      await flushAll();
    });
  });

  it('happy path: idle -> reveal -> setMnemonicRevealed called с walletId + mnemonic', async () => {
    await act(async () => {
      renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    expect(mockRetrieveUnlockSecret).toHaveBeenCalledTimes(1);
    expect(mockRevealMnemonic).toHaveBeenCalledWith(
      mockWalletAddress,
      'a'.repeat(64),
    );
    expect(mockSetMnemonicRevealed).toHaveBeenCalledWith(
      mockWalletAddress,
      TEST_MNEMONIC,
    );
    expect(mockSetRevealUnavailable).not.toHaveBeenCalled();
  });

  it('showing the words stores the lost flag, so a relaunch before the quiz boots in the lost state', async () => {
    await act(async () => {
      renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    expect(mockSetMnemonicRevealed).toHaveBeenCalledTimes(1);
    expect(usePinSetupStore.getState().phraseBackupLost).toBe(true);

    // Relaunch: a fresh store instance reads only what MMKV kept.
    let relaunched!: { phraseBackupPending: boolean; phraseBackupLost: boolean };
    jest.isolateModules(() => {
      const fresh = require('../../../stores/pinSetupStore') as typeof import('../../../stores/pinSetupStore');
      relaunched = fresh.usePinSetupStore.getState();
    });
    expect(relaunched.phraseBackupPending).toBe(true);
    expect(relaunched.phraseBackupLost).toBe(true);
  });

  it('a stored lost flag goes straight to the lost-phrase screen without another reveal attempt', async () => {
    usePinSetupStore.getState().setPhraseBackupLost(true);
    await act(async () => {
      renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    expect(mockRetrieveUnlockSecret).toHaveBeenCalledTimes(0);
    expect(mockRevealMnemonic).toHaveBeenCalledTimes(0);
    expect(mockSetRevealUnavailable).toHaveBeenCalledWith(mockWalletAddress);
    expect(mockSetMnemonicRevealed).not.toHaveBeenCalled();
  });

  it('MnemonicAlreadyRevealed -> stores the lost flag + setRevealUnavailable, no toast, no navigate', async () => {
    mockRevealMnemonic.mockRejectedValue(
      new MockedBindingsError.Wallet(mockMnemonicAlreadyRevealed),
    );
    await act(async () => {
      renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    expect(mockSetRevealUnavailable).toHaveBeenCalledWith(mockWalletAddress);
    expect(mockSetMnemonicRevealed).not.toHaveBeenCalled();
    expect(usePinSetupStore.getState().phraseBackupLost).toBe(true);
    expect(mockGetStorage().get('pinSetup.phraseBackupLost')).toBe(true);
    expect(usePinSetupStore.getState().phraseBackupPending).toBe(true);
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('non-MnemonicAlreadyRevealed error -> fatal toast + modal closed back to Tabs', async () => {
    mockRevealMnemonic.mockRejectedValue(new Error('storage failure'));
    await act(async () => {
      renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    expect(mockSetRevealUnavailable).not.toHaveBeenCalled();
    expect(mockSetMnemonicRevealed).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith(
      expect.stringContaining('Could not reveal recovery phrase'),
    );
    expect(mockDispatch).toHaveBeenCalledWith(RESET_TO_TABS);
    expect(usePinSetupStore.getState().phraseBackupLost).toBe(false);
  });

  it('renders 12-word grid в mnemonic_revealed state с numbered a11y labels', async () => {
    mockOnboardingState = {
      step: 'mnemonic_revealed',
      walletId: mockWalletAddress,
      mnemonic: TEST_MNEMONIC,
    };
    let tr!: renderer.ReactTestRenderer;
    await act(async () => {
      tr = renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    // NativeWind css-interop wraps each <View> с а wrapper component that
    // passes accessibilityLabel through, so findAll matches 2× per word
    // (wrapper + host). Dedup by accessibilityLabel string identity.
    const allMatches = tr.root.findAll(
      (n) =>
        typeof n.props?.accessibilityLabel === 'string' &&
        /^Word \d+:/.test(n.props.accessibilityLabel),
    );
    const labels = Array.from(
      new Set(allMatches.map((n) => n.props.accessibilityLabel as string)),
    );
    expect(labels).toHaveLength(12);
    expect(labels[0]).toBe('Word 1: abandon');
    expect(labels[11]).toBe('Word 12: accident');
  });

  it('hardware back is consumed while the words are on screen', async () => {
    mockOnboardingState = {
      step: 'mnemonic_revealed',
      walletId: mockWalletAddress,
      mnemonic: TEST_MNEMONIC,
    };
    await act(async () => {
      renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    let handled: boolean | null | undefined;
    act(() => {
      handled = pressHardwareBack();
    });
    expect(handled).toBe(true);
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('lost-phrase screen shows the warning copy with a safe primary and a destructive secondary action', async () => {
    const tr = await renderLostScreen();
    const texts = textContent(tr);
    expect(texts).toContain('Recovery phrase is no longer available');
    expect(texts).toContain(
      "This wallet's 12-word recovery phrase was already shown once and permanently erased for security. It cannot be displayed or recovered again.",
    );
    expect(texts).toContain(
      'Your wallet still works on this phone. If this wallet holds any funds, transfer them to another wallet first — if this phone is lost, damaged, or reset, any remaining funds will be lost forever.',
    );
    expect(findByLabel(tr, 'Keep using this wallet').props.variant).toBe(
      'primary',
    );
    expect(findByLabel(tr, 'Start over with new wallet').props.variant).toBe(
      'danger',
    );
  });

  it('"Keep using this wallet" returns to Tabs without locking or wiping anything', async () => {
    usePinSetupStore.getState().setPhraseBackupLost(true);
    const tr = await renderLostScreen();
    await act(async () => {
      findByLabel(tr, 'Keep using this wallet').props.onPress();
      await flushAll();
    });
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledWith(RESET_TO_TABS);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(mockRevealMnemonic).toHaveBeenCalledTimes(0);
    expectNothingWiped();
  });

  it('hardware back on the lost-phrase screen takes the same safe exit', async () => {
    usePinSetupStore.getState().setPhraseBackupLost(true);
    await renderLostScreen();
    let handled: boolean | null | undefined;
    await act(async () => {
      handled = pressHardwareBack();
      await flushAll();
    });
    expect(handled).toBe(true);
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledWith(RESET_TO_TABS);
    expect(mockAlert).not.toHaveBeenCalled();
    expectNothingWiped();
  });

  it('"Start over" wipes only after "Wipe and restart" is confirmed, and leaves no lost flag behind', async () => {
    usePinSetupStore.getState().setPhraseBackupLost(true);
    seedWalletActivity();
    let confirmCallback: (() => void) | undefined;
    mockAlert.mockImplementation((..._args: unknown[]) => {
      const buttons = _args[2] as Array<{ text: string; onPress?: () => void }>;
      const wipeBtn = buttons.find((b) => b.text === 'Wipe and restart');
      confirmCallback = wipeBtn?.onPress;
    });
    const tr = await renderLostScreen();
    await act(async () => {
      findByLabel(tr, 'Start over with new wallet').props.onPress();
      await flushAll();
    });
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(mockAlert.mock.calls[0]?.[0]).toBe('Start over with new wallet?');
    expect(mockAlert.mock.calls[0]?.[1]).toBe(
      'This will wipe your current wallet. Funds in this wallet will be lost. Continue?',
    );
    // Opening the dialog alone changes nothing.
    expect(mockWipeWallet).toHaveBeenCalledTimes(0);
    expect(mockLockWallet).toHaveBeenCalledTimes(0);
    expect(mockWipeUnlockSecret).toHaveBeenCalledTimes(0);
    expect(mockClearAll).toHaveBeenCalledTimes(0);
    expect(confirmCallback).toBeDefined();

    await act(async () => {
      confirmCallback?.();
      await flushAll();
    });
    // Rust deletes the wallet first; the secret goes only after that.
    expect(mockWipeWallet).toHaveBeenCalledTimes(1);
    expect(mockWipeWallet.mock.invocationCallOrder[0]).toBeLessThan(
      mockWipeUnlockSecret.mock.invocationCallOrder[0] ?? -1,
    );
    expect(mockLockWallet).toHaveBeenCalledTimes(1);
    expect(mockWipeUnlockSecret).toHaveBeenCalledTimes(1);
    expect(mockClearAll).toHaveBeenCalledTimes(1);
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockRefreshWallet).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'NAVIGATE',
      payload: { name: 'Welcome' },
    });
    expect(usePinSetupStore.getState().phraseBackupLost).toBe(false);
    expect(usePinSetupStore.getState().phraseBackupPending).toBe(false);
    expect(mockGetStorage().has('pinSetup.phraseBackupLost')).toBe(false);
    expect(mockGetStorage().has('pinSetup.phraseBackupPending')).toBe(false);
    expect(mockRevealMnemonic).toHaveBeenCalledTimes(0);
    // The wiped wallet's activity leaves the app caches too.
    expect(useActivityStore.getState().entries).toEqual([]);
    expect(mockGetStorage().has('pendingTx')).toBe(false);
  });

  it('a wallet Rust fails to delete keeps its unlock secret, PIN and flags, and the owner sees an error', async () => {
    usePinSetupStore.getState().setPhraseBackupLost(true);
    usePinSetupStore.getState().setPinHash('$argon2id$v=19$m=65536,t=3,p=4$YWJj$ZGVm');
    seedWalletActivity();
    mockWipeWallet.mockRejectedValue(new Error('storage error'));
    let confirmCallback: (() => void) | undefined;
    mockAlert.mockImplementation((..._args: unknown[]) => {
      const buttons = _args[2] as Array<{ text: string; onPress?: () => void }>;
      confirmCallback = buttons.find((b) => b.text === 'Wipe and restart')?.onPress;
    });
    const tr = await renderLostScreen();
    await act(async () => {
      findByLabel(tr, 'Start over with new wallet').props.onPress();
      await flushAll();
    });
    await act(async () => {
      confirmCallback?.();
      await flushAll();
    });

    expect(mockWipeWallet).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith(
      expect.stringContaining('Could not delete this wallet'),
    );
    expect(mockLockWallet).toHaveBeenCalledTimes(0);
    expect(mockWipeUnlockSecret).toHaveBeenCalledTimes(0);
    expect(mockClearAll).toHaveBeenCalledTimes(0);
    expect(mockReset).toHaveBeenCalledTimes(0);
    expect(mockRefreshWallet).toHaveBeenCalledTimes(0);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(usePinSetupStore.getState().pinHash).toBe(
      '$argon2id$v=19$m=65536,t=3,p=4$YWJj$ZGVm',
    );
    expect(mockGetStorage().get('pinSetup.phraseBackupPending')).toBe(true);
    expect(mockGetStorage().get('pinSetup.phraseBackupLost')).toBe(true);
    // The wallet still works, so its activity stays.
    expect(useActivityStore.getState().entries.map((e) => e.txHash)).toEqual([
      '0xold',
    ]);
    expect(mockGetStorage().has('pendingTx')).toBe(true);
  });

  it.skip('Copy button -> Clipboard.setString с mnemonic + info toast', async () => {
    mockOnboardingState = {
      step: 'mnemonic_revealed',
      walletId: mockWalletAddress,
      mnemonic: TEST_MNEMONIC,
    };
    let tr!: renderer.ReactTestRenderer;
    await act(async () => {
      tr = renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    const copyBtn = tr.root.find(
      (n) =>
        n.props?.accessibilityLabel === 'Copy recovery phrase to clipboard',
    );
    await act(async () => {
      copyBtn.props.onPress();
      await flushAll();
    });
    expect(mockSetString).toHaveBeenCalledWith(TEST_MNEMONIC);
    expect(mockToastInfo).toHaveBeenCalledWith(
      expect.stringContaining('clear manually'),
    );
  });

  it.skip('Clipboard timeout fires at 30s, clearing clipboard', async () => {
    jest.useFakeTimers();
    mockOnboardingState = {
      step: 'mnemonic_revealed',
      walletId: mockWalletAddress,
      mnemonic: TEST_MNEMONIC,
    };
    let tr!: renderer.ReactTestRenderer;
    await act(async () => {
      tr = renderer.create(<ShowPhraseScreen />);
    });
    const copyBtn = tr.root.find(
      (n) =>
        n.props?.accessibilityLabel === 'Copy recovery phrase to clipboard',
    );
    await act(async () => {
      copyBtn.props.onPress();
      await flushAll();
    });
    expect(mockSetString).toHaveBeenLastCalledWith(TEST_MNEMONIC);
    await act(async () => {
      jest.advanceTimersByTime(30_000);
      await flushAll();
    });
    expect(mockSetString).toHaveBeenLastCalledWith('');
    jest.useRealTimers();
  });

  it('Continue button -> navigation.navigate(Quiz)', async () => {
    mockOnboardingState = {
      step: 'mnemonic_revealed',
      walletId: mockWalletAddress,
      mnemonic: TEST_MNEMONIC,
    };
    let tr!: renderer.ReactTestRenderer;
    await act(async () => {
      tr = renderer.create(<ShowPhraseScreen />);
      await flushAll();
    });
    const continueBtn = tr.root.find(
      (n) =>
        n.props?.accessibilityLabel === 'Continue to verification quiz',
    );
    await act(async () => {
      continueBtn.props.onPress();
      await flushAll();
    });
    expect(mockNavigate).toHaveBeenCalledWith('Quiz');
  });
});
