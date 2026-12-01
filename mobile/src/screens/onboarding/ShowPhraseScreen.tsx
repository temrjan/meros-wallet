/**
 * ShowPhraseScreen — Phase 4 M3.2.
 *
 * Most security-sensitive screen в Phase 4 — plaintext BIP-39 mnemonic
 * exists в JS heap from `revealMnemonicForOnboarding` return until Quiz
 * pass clears it via `onboardingStore.clearMnemonic()`. Compensating
 * controls: FLAG_SECURE on MainActivity (Phase 2) bounds screen-capture
 * leakage; encrypted-at-rest на disk via Rust keystore. No explicit
 * zeroize possible in JS — relies on GC reclaim после `step='done'`.
 *
 * Lives only in the backup modal (`BackupPhraseNavigator`), i.e. after the
 * wallet is unlocked.
 *
 * **Lock-back enforced** per § 5.5 line 647-648: `useFocusEffect` +
 * `BackHandler.addEventListener('hardwareBackPress', ...)` consumes
 * Android back-press; navigator-level `gestureEnabled: false` removes the
 * swipe gesture. While the words are in memory the user MUST proceed
 * через Quiz. In `reveal_unavailable` hardware back performs the same
 * safe exit as "Keep using this wallet"; on the PIN step, before anything
 * is revealed, it leaves like "Not now" unless a PIN check is running.
 *
 * **Mount logic:**
 *   - `step === 'idle'` and `pinSetupStore.phraseBackupLost` → go straight
 *     to reveal_unavailable without calling Rust (the reveal is known to be
 *     spent).
 *   - `step === 'idle'` otherwise → take the unlock secret from the
 *     biometric record (`retrieveBiometricUnlockSecret`, which accepts only a
 *     record under biometric protection) and call
 *     `walletHandle.revealMnemonicForOnboarding`. When the read gives no
 *     secret for any reason — the owner cancelled the system prompt or chose
 *     its "Use PIN", the key was invalidated, the record is missing,
 *     unprotected or malformed, biometry is locked out — or biometry is
 *     turned off, the PIN step comes first (`RevealPinPrompt`): a correct PIN
 *     opens the PIN record (`unlockSecretViaPin`) and the reveal goes on the
 *     same way. The reveal is never called before a correct PIN; wrong PINs
 *     count against the unlock screen's limiter; the secret stays a local of
 *     the call. Success persists
 *     `phraseBackupLost = true` (the words are now erased on disk; the quiz
 *     clears it), MnemonicAlreadyRevealed persists the same flag and shows
 *     reveal_unavailable, other errors → fatal toast + modal closed.
 *   - `step === 'mnemonic_revealed'` → render 12-word grid + copy + Continue.
 *   - `step === 'reveal_unavailable'` → render the lost-phrase warning with
 *     a safe exit ("Keep using this wallet": back to Tabs, nothing wiped)
 *     and a destructive "Start over with new wallet" behind a confirmation.
 *     Confirming deletes the wallet in Rust (keystore + phrase file) BEFORE
 *     anything else; if that fails the owner sees an error and the unlock
 *     secret, PIN and flags stay, so the wallet still on disk still opens.
 *
 * **Clipboard hygiene:**
 *   - `Clipboard.setString(mnemonic)` on copy press.
 *   - 30s `setTimeout` clears clipboard via `setString('')`.
 *   - User-facing hint warns about OEM keyboard clipboard caching.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CommonActions,
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Clipboard from '@react-native-clipboard/clipboard';
import {
  BindingsError,
  WalletErrorKind,
} from 'react-native-rustok-bridge';
import { Button, Spinner, toast } from '../../components';
import { useOnboarding } from '../../hooks/useOnboarding';
import { verifyPin } from '../../lib/pinHash';
import {
  retrieveBiometricUnlockSecret,
  unlockSecretViaPin,
  wipeUnlockSecret,
} from '../../lib/unlockSecret';
import { getWalletHandle } from '../../lib/walletHandle';
import { forgetWalletActivity } from '../../stores/activityStore';
import { usePinAttemptsStore } from '../../stores/pinAttemptsStore';
import { usePinSetupStore } from '../../stores/pinSetupStore';
import { useWalletStore } from '../../stores/walletStore';
import type { BackupPhraseStackParamList } from '../../navigation/types';
import { RevealPinPrompt, type RevealPinResult } from './RevealPinPrompt';

type Nav = NativeStackNavigationProp<BackupPhraseStackParamList, 'ShowPhrase'>;

const CLIPBOARD_TIMEOUT_MS = 30_000;

function isMnemonicAlreadyRevealed(err: unknown): boolean {
  return (
    err instanceof BindingsError.Wallet &&
    err.inner.kind === WalletErrorKind.MnemonicAlreadyRevealed
  );
}

// Persist that the one-shot reveal is spent. A failed MMKV write must not
// hide the words or the warning from the user; without the flag the loss
// is rediscovered on the next reveal attempt (MnemonicAlreadyRevealed).
function markPhraseBackupLost(): void {
  try {
    usePinSetupStore.getState().setPhraseBackupLost(true);
  } catch {
    // See above.
  }
}

function ShowPhraseScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const { state, setMnemonicRevealed, setRevealUnavailable, reset } =
    useOnboarding();
  const walletAddress = useWalletStore((s) => s.address);
  const refreshWallet = useWalletStore((s) => s.refresh);
  const clipboardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revealStarted = useRef(false);
  /** The biometric record cannot give the secret: the PIN step is on screen. */
  const [pinNeeded, setPinNeeded] = useState(false);
  /** A PIN on the PIN step is being checked, or has passed and reveals. */
  const pinCheckRunning = useRef(false);

  // Close the modal back to Tabs. `Tabs` is not a route of this stack, so
  // the reset bubbles up to UnlockedNavigator (same as QuizScreen's pass).
  const returnToWallet = useCallback(() => {
    navigation.dispatch(
      CommonActions.reset({ index: 0, routes: [{ name: 'Tabs' }] }),
    );
  }, [navigation]);

  // Safe exit from reveal_unavailable: keys, PIN and stored flags are left
  // untouched, so the HomeBanner keeps warning that the phrase is gone.
  // `revealStarted` is latched first so the `idle` that `reset()` produces
  // cannot start a reveal while this screen is being dismissed.
  const keepUsingWallet = useCallback(() => {
    revealStarted.current = true;
    reset();
    returnToWallet();
  }, [reset, returnToWallet]);

  // Lock-back: consume Android hardware back-press while focused. In
  // reveal_unavailable there is nothing to protect, so back takes the same
  // safe exit as the primary button. On the PIN step nothing is revealed
  // yet, so back leaves too — but not while a PIN check may still reveal.
  const step = state.step;
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (step === 'reveal_unavailable') keepUsingWallet();
        else if (step === 'idle' && pinNeeded && !pinCheckRunning.current) {
          returnToWallet();
        }
        return true;
      });
      return () => sub.remove();
    }, [step, pinNeeded, keepUsingWallet, returnToWallet]),
  );

  // Cleanup clipboard timer on unmount — prevents Clipboard.setString('')
  // firing from a stale closure if user navigates away mid-timeout.
  useEffect(() => {
    return () => {
      if (clipboardTimer.current !== null) {
        clearTimeout(clipboardTimer.current);
      }
    };
  }, []);

  const failReveal = useCallback(() => {
    toast.error('Could not reveal recovery phrase. Returning to home.');
    returnToWallet();
  }, [returnToWallet]);

  // The one-shot reveal, whichever record gave the secret.
  const revealWith = useCallback(
    async (address: string, secret: string): Promise<void> => {
      try {
        const mnemonic = await getWalletHandle().revealMnemonicForOnboarding(
          address,
          secret,
        );
        setMnemonicRevealed(address, mnemonic);
        markPhraseBackupLost();
      } catch (err: unknown) {
        if (isMnemonicAlreadyRevealed(err)) {
          markPhraseBackupLost();
          setRevealUnavailable(address);
          return;
        }
        failReveal();
      }
    },
    [setMnemonicRevealed, setRevealUnavailable, failReveal],
  );

  // Trigger reveal on idle mount. `revealStarted` ref makes the call
  // idempotent — single reveal per component lifetime, regardless of
  // re-render or React strict-mode double-fire.
  useEffect(() => {
    if (state.step !== 'idle') return;
    if (walletAddress === undefined) return;
    if (revealStarted.current) return;
    revealStarted.current = true;
    if (usePinSetupStore.getState().phraseBackupLost) {
      setRevealUnavailable(walletAddress);
      return;
    }
    if (usePinSetupStore.getState().biometricOptIn === false) {
      setPinNeeded(true);
      return;
    }
    (async () => {
      let secret: string;
      try {
        secret = await retrieveBiometricUnlockSecret();
      } catch {
        // Whatever kept the record from giving the secret, the same correct
        // PIN that guards the unlock screen can: no failure here strands the
        // owner without a way to save the phrase.
        setPinNeeded(true);
        return;
      }
      await revealWith(walletAddress, secret);
    })().catch(() => {});
  }, [state.step, walletAddress, setRevealUnavailable, revealWith]);

  // The PIN step's check. The reveal runs only past a matching PIN and a
  // secret the PIN record gave; a wrong PIN counts against the same limiter
  // as the unlock screen and reveals nothing.
  const revealWithPin = useCallback(
    async (pin: string): Promise<RevealPinResult> => {
      const pinHash = usePinSetupStore.getState().pinHash;
      if (pinHash === null || walletAddress === undefined) {
        failReveal();
        return 'done';
      }
      pinCheckRunning.current = true;
      let match: boolean;
      try {
        match = await verifyPin(pinHash, pin);
      } catch (err: unknown) {
        pinCheckRunning.current = false;
        throw err;
      }
      if (!match) {
        usePinAttemptsStore.getState().recordFailedAttempt();
        pinCheckRunning.current = false;
        return 'wrong';
      }
      usePinAttemptsStore.getState().resetAttempts();
      let secret: string;
      try {
        secret = await unlockSecretViaPin(pin);
      } catch {
        failReveal();
        return 'done';
      }
      await revealWith(walletAddress, secret);
      return 'done';
    },
    [walletAddress, revealWith, failReveal],
  );

  function handleCopy(): void {
    if (state.step !== 'mnemonic_revealed') return;
    Clipboard.setString(state.mnemonic);
    if (clipboardTimer.current !== null) {
      clearTimeout(clipboardTimer.current);
    }
    clipboardTimer.current = setTimeout(() => {
      Clipboard.setString('');
      clipboardTimer.current = null;
    }, CLIPBOARD_TIMEOUT_MS);
    toast.info(
      'Copied. Some keyboards cache clipboard history — clear manually after use.',
    );
  }

  function handleContinue(): void {
    if (state.step !== 'mnemonic_revealed') return;
    navigation.navigate('Quiz');
  }

  function handleStartOver(): void {
    Alert.alert(
      'Start over with new wallet?',
      'This will wipe your current wallet. Funds in this wallet will be lost. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Wipe and restart',
          style: 'destructive',
          onPress: () => {
            wipeAndReset().catch(() => {});
          },
        },
      ],
    );
  }

  async function wipeAndReset(): Promise<void> {
    // Same latch as in `keepUsingWallet`: no reveal after the wipe starts.
    revealStarted.current = true;
    // The wallet leaves the disk first (Rust removes its operation history,
    // phrase file and keystore). Erasing the unlock secret or the PIN while
    // the keystore is still there would lock its owner out of it, so a
    // failed delete stops here with everything else untouched.
    try {
      await getWalletHandle().wipeWallet();
    } catch {
      toast.error(
        'Could not delete this wallet. It still works with your PIN — try again.',
      );
      return;
    }
    try {
      await getWalletHandle().lockWallet();
    } catch {
      // Best-effort lock — continue с wipe regardless.
    }
    try {
      await wipeUnlockSecret();
    } catch {
      // Best-effort Keychain wipe.
    }
    usePinSetupStore.getState().clearAll();
    forgetWalletActivity();
    reset();
    await refreshWallet();
    // `Welcome` belongs to the onboarding stack, not to this modal, so the
    // untyped action is used; the root switch itself follows the phase
    // that `refreshWallet()` reports.
    navigation.dispatch(CommonActions.navigate({ name: 'Welcome' }));
  }

  if (state.step === 'reveal_unavailable') {
    return (
      <ScrollView
        className="flex-1 bg-canvas"
        // eslint-disable-next-line react-native/no-inline-styles -- safe-area insets are dynamic per device.
        contentContainerStyle={{
          paddingTop: insets.top + 32,
          paddingBottom: insets.bottom + 32,
          paddingHorizontal: 24,
        }}
      >
        <Text
          className="text-ink-primary text-2xl font-semibold mb-4"
          accessibilityRole="header"
        >
          Recovery phrase is no longer available
        </Text>
        <Text className="text-ink-muted text-base mb-2">
          {
            "This wallet's 12-word recovery phrase was already shown once and permanently erased for security. It cannot be displayed or recovered again."
          }
        </Text>
        <Text className="text-ink-primary text-base mb-6">
          {
            'Your wallet still works on this phone. If this wallet holds any funds, transfer them to another wallet first — if this phone is lost, damaged, or reset, any remaining funds will be lost forever.'
          }
        </Text>
        <View className="gap-3">
          <Button
            variant="primary"
            size="lg"
            onPress={keepUsingWallet}
            accessibilityLabel="Keep using this wallet"
          >
            Keep using this wallet
          </Button>
          <Button
            variant="danger"
            size="lg"
            onPress={handleStartOver}
            accessibilityLabel="Start over with new wallet"
          >
            Start over with new wallet
          </Button>
        </View>
      </ScrollView>
    );
  }

  if (state.step !== 'mnemonic_revealed' && pinNeeded) {
    return <RevealPinPrompt onSubmit={revealWithPin} onCancel={returnToWallet} />;
  }

  if (state.step !== 'mnemonic_revealed') {
    return (
      <View
        className="flex-1 bg-canvas items-center justify-center"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <Spinner size="lg" accessibilityLabel="Revealing recovery phrase" />
      </View>
    );
  }

  const words = state.mnemonic.split(' ');

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      // eslint-disable-next-line react-native/no-inline-styles -- safe-area insets are dynamic per device.
      contentContainerStyle={{
        paddingTop: insets.top + 32,
        paddingBottom: insets.bottom + 32,
        paddingHorizontal: 24,
      }}
    >
      <Text
        className="text-ink-primary text-2xl font-semibold mb-2"
        accessibilityRole="header"
      >
        Your recovery phrase
      </Text>
      <Text className="text-ink-muted text-sm mb-6">
        Write these 12 words down in order. They are the only way to restore
        your wallet on another device.
      </Text>
      <View
        className="flex-row flex-wrap mb-6"
        accessibilityRole="list"
        accessibilityLabel="12-word recovery phrase"
      >
        {words.map((word, i) => (
          <View
            key={i}
            className="w-1/3 mb-3 px-1"
            accessibilityLabel={`Word ${i + 1}: ${word}`}
          >
            <View className="rounded-md border border-accent-periwinkle/30 px-3 py-2">
              <Text className="text-ink-muted text-xs">{i + 1}</Text>
              <Text className="text-ink-primary text-base font-medium">
                {word}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <View className="gap-3">
        <Button
          variant="secondary"
          size="lg"
          onPress={handleCopy}
          accessibilityLabel="Copy recovery phrase to clipboard"
        >
          Copy phrase
        </Button>
        <Button
          variant="primary"
          size="lg"
          onPress={handleContinue}
          accessibilityLabel="Continue to verification quiz"
        >
          Continue
        </Button>
      </View>
    </ScrollView>
  );
}

export default ShowPhraseScreen;
