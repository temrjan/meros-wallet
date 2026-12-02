/**
 * UnlockPinScreen — Phase 4 M4.1.
 *
 * Production unlock for the locked-but-has-wallet branch. Replaces the
 * Phase 3 placeholder. Flow per design doc § 4.8 line 380-385:
 *
 *   user enters 6 digits → verifyPin(pinHash, digits) — Argon2id, ~200-500ms
 *     mismatch → setShowError (PinDots drives red-flash + internal shake
 *                via the `error` prop — single shake, no outer wrapper) +
 *                clear digits + pinAttemptsStore.recordFailedAttempt() →
 *                if lockout active, PinPad disables + countdown ticks 1s
 *     match    → pinAttemptsStore.resetAttempts() → unlockSecretViaPin(PIN)
 *                (the PIN record; no system prompt once it exists) →
 *                walletHandle.unlockWallet(secret) →
 *                walletStore.refresh() → RootNavigator routes Tabs
 *
 * `KeyPermanentlyInvalidated` recovery (§ 5.6): when reading the biometric
 * record
 * throws с kind='crypto_failed' AND nativeMessage contains
 * 'Key permanently invalidated' (Android — typically after adding/removing
 * fingerprints или Face ID), we render а Recovery banner с CTA "Use
 * recovery phrase" → handle.lockWallet() + navigate to ImportPhrase, which
 * lives in this same locked stack. The banner sits above the PIN pad, which
 * stays usable: the PIN opens the wallet through its own record, which a
 * biometric change does not touch, and the biometric button is hidden. Nothing
 * is wiped: the old keystore stays until the import writes the new one, and
 * the old unlock records until the new PIN is confirmed after that. Backing
 * out before the import is written leaves the old wallet and PIN as they
 * were; once it is written, neither the old PIN nor the old biometric record
 * opens the wallet until ConfirmPin writes the new records.
 *
 * **Re-enabling biometry after a correct PIN.** When the biometric record
 * turned out invalidated in this lock cycle, a correct PIN does not go
 * straight to the wallet: once the wallet accepted the secret, the screen asks
 * whether to use biometry again. Order: PIN → secret from the PIN record →
 * `unlockWallet(secret)` → question → answer → `refresh()`. The wallet takes
 * the secret first so that only a secret it has just accepted can be written
 * into a new biometric record; `refresh()` comes last because it unmounts this
 * screen. "Yes" re-creates the record from that secret, "No" turns biometry
 * off, system Back leaves both as they are. The secret stays a local of the
 * unlock call — never state, a ref or a store — and is dropped once the answer
 * is handled. The question is unreachable without the PIN: the only way in is
 * the match branch of `handleVerifyResult`, after `unlockWallet` succeeded.
 *
 * The same question comes when this cycle's read found a record that cannot
 * serve as the biometric factor while biometry is on: none at all (a
 * cancelled system prompt on "Yes", a failed write at setup), one outside a
 * biometric-protected storage (a wallet set up before any fingerprint was
 * enrolled), or one of the wrong shape. Only its text differs. A cancelled
 * prompt on the automatic read is not such a record: the record is there,
 * and nothing is asked.
 *
 * While the question is open the wallet is open in Rust but the phase is still
 * `locked`, so the shell's auto-lock does not see it. The screen applies the
 * same rule (`useAutoLock`) for that time: when it fires, Rust is locked, the
 * question closes without an answer and the call returns without `refresh()`,
 * which drops the secret and leaves the PIN pad. Only a new PIN opens the
 * wallet then.
 *
 * **Argon2 spinner threshold (§ 5.1 line 483):** verifyPin can take
 * 200-500ms на mid-range Android. Below 200ms — no spinner (avoids
 * flash). Beyond 200ms — full-screen SpinnerOverlay locks the PinPad
 * so the user sees progress. Implemented via а setTimeout cancellation
 * pattern: timer set on verify start, cleared if verify resolves
 * within 200ms.
 *
 * **Lock-back:** N/A — system-back exits the app on the root screen
 * (Android default). No BackHandler binding here.
 *
 * **Import stays in the locked branch:** the wallet phase remains `locked`
 * while the owner types the phrase (Welcome is not used here — it clears
 * the stored PIN on mount, which would break the old wallet if the import
 * is abandoned).
 *
 * **Biometric unlock is a standalone auth path:** tapping "Unlock with
 * Fingerprint" authenticates directly against the device Keystore-bound
 * secret. The app PIN is not required on this path. This is an intentional
 * security model ratified by the Captain — device biometry is treated as a
 * sufficient factor, not as a shortcut after PIN entry. That holds only for
 * a record whose key needs biometry: the read here
 * (`retrieveBiometricUnlockSecret`) refuses any other. If the device has
 * no enrolled biometry, or this cycle's read found the record invalidated
 * or unusable, the CTA is hidden and the PIN path remains the only unlock
 * option.
 *
 * **DEV panel:** `_qaForcePhase` buttons preserved для QA — stripped
 * в M4.4 prod build.
 */

import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import * as Keychain from 'react-native-keychain';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, Spinner, toast } from '../../components';
import { PinPad } from '../../components/PinPad';
import { PinDots, PASSCODE_LENGTH } from '../../components/PinDots';
import { useAutoLock } from '../../hooks/useAutoLock';
import {
  isBiometricRecordUnusable,
  isKeyInvalidatedError,
} from '../../lib/biometricRecordErrors';
import { verifyPin } from '../../lib/pinHash';
import {
  // Biometric path keeps the legacy record — that record IS the biometric
  // factor, and finding #11 deliberately leaves it untouched.
  retrieveBiometricUnlockSecret,
  replaceBiometricSecret,
  unlockSecretViaPin,
} from '../../lib/unlockSecret';
import { getWalletHandle } from '../../lib/walletHandle';
import { usePinAttemptsStore } from '../../stores/pinAttemptsStore';
import { usePinSetupStore } from '../../stores/pinSetupStore';
import { useWalletStore } from '../../stores/walletStore';
import type { LockedStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<LockedStackParamList, 'UnlockPin'>;

/** Human-readable label for the device's biometric type. */
function biometryLabel(type: Keychain.BIOMETRY_TYPE | null): string {
  if (type === null) return 'Biometric';
  switch (type) {
    case Keychain.BIOMETRY_TYPE.TOUCH_ID:
      return 'Touch ID';
    case Keychain.BIOMETRY_TYPE.FACE_ID:
      return 'Face ID';
    case Keychain.BIOMETRY_TYPE.FINGERPRINT:
      return 'Fingerprint';
    default:
      return 'Biometric';
  }
}

/** Delay before SpinnerOverlay shows up. Below this — verify likely
 *  resolves silently; above — user sees progress instead of а frozen UI. */
const SPINNER_THRESHOLD_MS = 200;

/** Mismatch shake / red-dot window. Same value as ConfirmPin. */
const SHAKE_DURATION_MS = 300;

/** How the owner left the "use biometry again?" question. */
type ReenrolAnswer = 'yes' | 'no' | 'dismissed';

/** Why the question is asked: the record's key died, or the record cannot serve. */
type ReenrolReason = 'invalidated' | 'unusable';

/** Same text ConfirmPin shows when writing the biometric record fails. */
const BIOMETRIC_NOT_SET_UP = 'Biometric unlock is not set up. Use your PIN to unlock.';

function UnlockPinScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const pinHash = usePinSetupStore((s) => s.pinHash);
  const lockoutUntil = usePinAttemptsStore((s) => s.lockoutUntil);
  const forcePhase = useWalletStore((s) => s._qaForcePhase);
  const biometricOptIn = usePinSetupStore((s) => s.biometricOptIn);

  const [digits, setDigits] = useState('');
  const [showError, setShowError] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [keyInvalidated, setKeyInvalidated] = useState(false);
  /** This cycle's read found the record unusable — the button would be dead. */
  const [recordUnusable, setRecordUnusable] = useState(false);
  /**
   * The invalidation came from the PIN path itself: no PIN record yet, and the
   * old biometric record it falls back to is dead. The PIN cannot open the
   * wallet then, so the banner must not say it can.
   */
  const [pinPathBlocked, setPinPathBlocked] = useState(false);
  /** `asking` — buttons live; `saving` — answer given, its work in progress. */
  const [reenrol, setReenrol] = useState<'closed' | 'asking' | 'saving'>('closed');
  const [reenrolReason, setReenrolReason] = useState<ReenrolReason>('invalidated');
  const [lockoutRemaining, setLockoutRemaining] = useState<number | null>(null);
  const [biometryType, setBiometryType] = useState<Keychain.BIOMETRY_TYPE | null>(null);

  const verifySpinnerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Defends against React strict-mode double-fire and re-render races —
  // once а verify cycle is in-flight для these digits we never re-enter.
  const verifyInFlight = useRef(false);
  /** Guards the once-per-lock-cycle biometric auto-start — see the effect below. */
  const autoPromptFired = useRef(false);
  /**
   * Set when reading the biometric record failed with an invalidated key in
   * this lock cycle (one mount = one cycle). The only trigger of the question.
   */
  const biometricRecordInvalidated = useRef(false);
  /**
   * Set when reading the biometric record in this lock cycle found it
   * unusable — missing, not under biometric protection, or malformed; not a
   * cancelled prompt, not another error. The other trigger of the question.
   */
  const biometricRecordUnusable = useRef(false);
  /**
   * Set when auto-lock fired while the question was open in this unlock call:
   * the wallet is locked again, so the call must not `refresh()` it open.
   */
  const lockedUnderQuestion = useRef(false);
  /**
   * Settles the pending question. Holds the resolver only, never the secret;
   * cleared on the first answer so a second tap or Back does nothing.
   */
  const settleReenrol = useRef<((answer: ReenrolAnswer) => void) | null>(null);

  // Detect available biometric type on mount (skip on simulator where
  // biometry is unavailable).
  useEffect(() => {
    Keychain.getSupportedBiometryType()
      .then((type) => setBiometryType(type))
      .catch(() => setBiometryType(null));
  }, []);

  /**
   * Auto-start biometry once per lock cycle (finding #11).
   *
   * The screen mounts on every transition into `locked`, so "once per mount"
   * IS "once per lock cycle". A cancelled prompt does NOT re-arm: the effect
   * depends only on `[biometryType, biometricOptIn]`, neither of which a
   * cancellation changes, so nothing re-runs and the PIN pad stays reachable.
   * The owner then types the PIN or taps the button.
   *
   * The ref guards the remaining case the dependency list cannot: React's
   * double-invocation of effects under StrictMode. That path is NOT covered
   * by a test — it does not reproduce under the jest renderer, and a test
   * asserting it would pass with the guard removed (verified by mutation),
   * which would make it a decoration rather than a check.
   */
  useEffect(() => {
    if (autoPromptFired.current) return;
    if (biometryType === null) return;
    if (biometricOptIn === false) return;
    autoPromptFired.current = true;
    handleBiometricUnlock(true).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handleBiometricUnlock lives in the component closure; including it would re-run this effect on every render, which is exactly the re-prompt loop the ref guards against.
  }, [biometryType, biometricOptIn]);

  // Cleanup all timers on unmount. A question still open at that point is
  // settled as dismissed, so the unlock call finishes and drops the secret.
  useEffect(() => {
    const timers = shakeTimers.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      if (verifySpinnerTimer.current !== null) {
        clearTimeout(verifySpinnerTimer.current);
      }
      // Reads a ref, so the first render's copy of the function is current.
      answerReenrol('dismissed');
    };
  }, []);

  // The question holds an open wallet while the phase is still `locked`, out
  // of the shell's sight: the same auto-lock applies until it is answered and
  // its work is done.
  useAutoLock(reenrol !== 'closed', lockUnderQuestion);

  // System Back while the question is open closes it without an answer
  // instead of leaving the app with the wallet already open underneath.
  useEffect(() => {
    if (reenrol !== 'asking') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      answerReenrol('dismissed');
      return true;
    });
    return () => sub.remove();
  }, [reenrol]);

  // Lockout countdown — driven off store's lockoutUntil so it reacts
  // immediately к recordFailedAttempt(). Ticks every 1s; clears
  // automatically when expiry reached. Re-enters when lockoutUntil
  // changes (next failed attempt extends).
  useEffect(() => {
    if (lockoutUntil === null) {
      setLockoutRemaining(null);
      return;
    }
    const tick = (): void => {
      const remaining = lockoutUntil - Date.now();
      if (remaining <= 0) {
        setLockoutRemaining(null);
      } else {
        setLockoutRemaining(remaining);
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [lockoutUntil]);

  // Trigger verify on the 6th digit. Cancel flag guards against unmount
  // mid-async.
  useEffect(() => {
    if (digits.length !== PASSCODE_LENGTH) return;
    if (verifyInFlight.current) return;
    if (pinHash === null) {
      toast.error('PIN not configured. Restart the app.');
      setDigits('');
      return;
    }
    verifyInFlight.current = true;
    let cancelled = false;
    verifySpinnerTimer.current = setTimeout(() => {
      if (!cancelled) setIsVerifying(true);
    }, SPINNER_THRESHOLD_MS);

    (async (): Promise<void> => {
      try {
        const match = await verifyPin(pinHash, digits);
        if (cancelled) return;
        await handleVerifyResult(match, digits);
      } catch {
        if (cancelled) return;
        cleanupSpinner();
        toast.error('PIN verification failed. Please try again.');
        setDigits('');
      } finally {
        verifyInFlight.current = false;
      }
    })().catch(() => {});

    return () => {
      cancelled = true;
      cleanupSpinner();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handleVerifyResult lives в the component closure; including it would re-run on every render. Gated by digits.length === PASSCODE_LENGTH.
  }, [digits, pinHash]);

  function cleanupSpinner(): void {
    if (verifySpinnerTimer.current !== null) {
      clearTimeout(verifySpinnerTimer.current);
      verifySpinnerTimer.current = null;
    }
    setIsVerifying(false);
  }

  async function handleVerifyResult(
    match: boolean,
    enteredPin: string,
  ): Promise<void> {
    cleanupSpinner();
    if (!match) {
      // PinDots's `error` prop drives BOTH the red-color flash AND the
      // translateX shake internally (M2.3 component). We do NOT compose
      // an outer `useShake` here — that would produce а double shake
      // (PinDots row shaking inside an already-shaking wrapper).
      setShowError(true);
      const t = setTimeout(() => setShowError(false), SHAKE_DURATION_MS);
      shakeTimers.current.push(t);
      setDigits('');
      usePinAttemptsStore.getState().recordFailedAttempt();
      return;
    }
    // Match path. Resetting attempts BEFORE Keychain prompt is а conscious
    // ordering: even if the user cancels biometric, the PIN was correct
    // and the rate-limit should not punish them on the next attempt.
    usePinAttemptsStore.getState().resetAttempts();
    try {
      const secret = await unlockSecretViaPin(enteredPin);
      await getWalletHandle().unlockWallet(secret);
      // Only here, after a correct PIN and a secret the wallet accepted —
      // see the header. With biometry turned off nothing reads the record, so
      // neither flag is set; the opt-in check states that rule outright.
      const reason: ReenrolReason | null = biometricRecordInvalidated.current
        ? 'invalidated'
        : biometricRecordUnusable.current
          ? 'unusable'
          : null;
      if (reason !== null && usePinSetupStore.getState().biometricOptIn !== false) {
        lockedUnderQuestion.current = false;
        await offerBiometricReenrol(secret, reason);
        if (lockedUnderQuestion.current) {
          // Auto-lock closed the question and locked the wallet: back to the
          // pad, and the secret goes with this call.
          setDigits('');
          return;
        }
      }
      await useWalletStore.getState().refresh();
      // RootNavigator now switches phase='unlocked' → Tabs. Component
      // unmounts; no explicit navigate needed.
    } catch (err: unknown) {
      setDigits('');
      if (isKeyInvalidatedError(err)) {
        setKeyInvalidated(true);
        setPinPathBlocked(true);
        return;
      }
      toast.error('Could not unlock wallet. Please try again.');
    }
  }

  function answerReenrol(answer: ReenrolAnswer): void {
    const settle = settleReenrol.current;
    settleReenrol.current = null;
    settle?.(answer);
  }

  /**
   * Ask once, then act on the answer. Never throws: the wallet is already
   * open in Rust, and the caller must still reach `refresh()` — or, after an
   * auto-lock under the question, its early return.
   */
  async function offerBiometricReenrol(
    secret: string,
    reason: ReenrolReason,
  ): Promise<void> {
    const answer = await new Promise<ReenrolAnswer>((resolve) => {
      settleReenrol.current = resolve;
      setReenrolReason(reason);
      setReenrol('asking');
    });
    setReenrol('saving');
    try {
      if (answer === 'yes') {
        // Drops the dead record, then writes this secret under biometry. On
        // Android the write may raise the system prompt. Cancelling it fails
        // the write after the drop, so no biometric record is left: the
        // invalidated key had to go first, a write over it fails. The PIN
        // keeps working; the owner is told biometry is not set up. The same
        // when the record lands outside a biometric storage (biometry removed
        // meanwhile): the next read refuses it, and the question comes back.
        if (!(await replaceBiometricSecret(secret))) {
          toast.info(BIOMETRIC_NOT_SET_UP);
        }
      } else if (answer === 'no') {
        usePinSetupStore.getState().setBiometricOptIn(false);
      }
    } catch {
      toast.info(BIOMETRIC_NOT_SET_UP);
    } finally {
      setReenrol('closed');
    }
  }

  /**
   * Auto-lock under the open question: lock Rust first, then close the
   * question without an answer. The flag goes up before anything else, so an
   * answer tapped meanwhile cannot `refresh()` the wallet open either.
   */
  function lockUnderQuestion(): void {
    if (lockedUnderQuestion.current) return;
    lockedUnderQuestion.current = true;
    getWalletHandle()
      .lockWallet()
      .catch(() => undefined)
      .then(() => answerReenrol('dismissed'));
  }

  function handlePressDigit(digit: string): void {
    if (isVerifying || lockoutRemaining !== null) return;
    setDigits((prev) =>
      prev.length < PASSCODE_LENGTH ? prev + digit : prev,
    );
  }

  function handlePressBackspace(): void {
    if (isVerifying || lockoutRemaining !== null) return;
    setDigits((prev) => prev.slice(0, -1));
  }

  async function handleRecoveryCta(): Promise<void> {
    try {
      await getWalletHandle().lockWallet();
    } catch {
      // Best-effort lock — proceed regardless. Wallet may already be
      // locked given the failure surface.
    }
    navigation.navigate('ImportPhrase');
  }

  async function handleBiometricUnlock(isAutoPrompt = false): Promise<void> {
    if (isVerifying || lockoutRemaining !== null) return;
    setIsVerifying(true);
    // Standalone unlock path: no PIN verification here. The read accepts only
    // a record in a biometric-protected storage (`BIOMETRY_CURRENT_SET` in
    // unlockSecret.ts); device biometry is treated as a sufficient factor.
    try {
      const secret = await retrieveBiometricUnlockSecret();
      await getWalletHandle().unlockWallet(secret);
      await useWalletStore.getState().refresh();
    } catch (err: unknown) {
      if (isKeyInvalidatedError(err)) {
        biometricRecordInvalidated.current = true;
        setKeyInvalidated(true);
        return;
      }
      if (isBiometricRecordUnusable(err)) {
        biometricRecordUnusable.current = true;
        setRecordUnusable(true);
      }
      if (!isAutoPrompt) {
        toast.error('Biometric unlock failed. Please use your PIN.');
      }
    } finally {
      setIsVerifying(false);
    }
  }

  const label = biometryLabel(biometryType);
  const biometryChanged = `${label} unlock stopped working because the fingerprints or face data on this device changed.`;

  // Shown above the PIN pad, never instead of it: the PIN record still opens
  // the wallet after a biometric change. The one exception is a wallet with no
  // PIN record yet, whose PIN path reads the dead record — then only the
  // recovery phrase helps, and the text says so.
  const recoveryBanner = keyInvalidated ? (
    <View
      accessibilityRole="alert"
      className="rounded-md border border-semantic-danger bg-semantic-danger/10 p-4 mb-6"
    >
      <Text className="text-ink-primary text-lg font-semibold mb-3">
        ⚠ Your device security has changed
      </Text>
      <Text className="text-ink-muted text-sm mb-3">
        {pinPathBlocked
          ? biometryChanged
          : `${biometryChanged} Your PIN still unlocks your wallet.`}
      </Text>
      <Text className="text-ink-muted text-sm mb-4">
        {pinPathBlocked
          ? 'Restore your wallet with your 12-word recovery phrase to set up a new PIN.'
          : 'Forgot your PIN? Restore your wallet with your 12-word recovery phrase.'}
      </Text>
      <Button
        variant="primary"
        size="lg"
        onPress={() => {
          handleRecoveryCta().catch(() => {});
        }}
        accessibilityLabel="Use recovery phrase"
      >
        Use recovery phrase
      </Button>
    </View>
  ) : null;

  const padDisabled = isVerifying || lockoutRemaining !== null;
  const lockoutSeconds =
    lockoutRemaining === null ? 0 : Math.ceil(lockoutRemaining / 1000);

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      // eslint-disable-next-line react-native/no-inline-styles -- safe-area insets are dynamic per device.
      contentContainerStyle={{
        flexGrow: 1,
        paddingTop: insets.top + 32,
        paddingBottom: insets.bottom + 24,
      }}
    >
      {reenrol !== 'closed' ? (
        // Replaces the banner and the pad: the wallet is already open, and the
        // banner's recovery button would lock it again under an open question.
        <View className="flex-1 justify-center px-6">
          <Text
            className="text-ink-primary text-2xl font-semibold mb-3"
            accessibilityRole="header"
          >
            {reenrolReason === 'invalidated'
              ? `Use ${label} to unlock again?`
              : `Use ${label} to unlock?`}
          </Text>
          <Text className="text-ink-muted text-base mb-3">
            {reenrolReason === 'invalidated'
              ? biometryChanged
              : `${label} unlock is not set up for this wallet.`}
          </Text>
          <Text className="text-ink-muted text-base mb-8">
            {reenrolReason === 'invalidated'
              ? 'Turn it back on only if every fingerprint and face saved on this device is yours. You can change this later in Settings.'
              : 'Turn it on only if every fingerprint and face saved on this device is yours. You can change this later in Settings.'}
          </Text>
          <Button
            variant="primary"
            size="lg"
            disabled={reenrol !== 'asking'}
            onPress={() => answerReenrol('yes')}
            accessibilityLabel={`Use ${label}`}
          >
            {`Use ${label}`}
          </Button>
          <View className="mt-3">
            <Button
              variant="secondary"
              size="lg"
              disabled={reenrol !== 'asking'}
              onPress={() => answerReenrol('no')}
              accessibilityLabel="Use PIN only"
            >
              Use PIN only
            </Button>
          </View>
        </View>
      ) : (
        <>
          {recoveryBanner !== null && <View className="px-6">{recoveryBanner}</View>}
          <View className="flex-1 items-center justify-center px-6">
            <Text
              className="text-ink-primary text-2xl font-semibold mb-2"
              accessibilityRole="header"
            >
              Enter your PIN
            </Text>
            <Text className="text-ink-muted text-base mb-10 text-center">
              6 digits to unlock your wallet
            </Text>
            <View className="mb-4">
              <PinDots count={digits.length} error={showError} />
            </View>
            {lockoutRemaining !== null && (
              <Text
                className="text-semantic-danger text-sm mb-6"
                accessibilityLabel={`Lockout — wait ${lockoutSeconds} seconds before retrying`}
                accessibilityLiveRegion="polite"
              >
                Too many attempts — wait {lockoutSeconds}s before retrying
              </Text>
            )}
            {lockoutRemaining === null && <View className="mb-8" />}
            <PinPad
              onPressDigit={handlePressDigit}
              onPressBackspace={handlePressBackspace}
              disabled={padDisabled}
            />
            {/*
              Hidden after an explicit refusal (finding #11, acceptance criterion 3):
              offering the button to someone who just declined ignores their answer.
              `null` — never asked — keeps it visible, so behaviour before the
              consent prompt exists is unchanged. Also hidden once this cycle's
              read found the record invalidated or unusable: it could only fail.
            */}
            {biometryType !== null &&
              biometricOptIn !== false &&
              !keyInvalidated &&
              !recordUnusable && (
              <View className="mt-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    handleBiometricUnlock().catch(() => {});
                  }}
                  accessibilityLabel={`Unlock with ${biometryLabel(biometryType)}`}
                >
                  Unlock with {biometryLabel(biometryType)}
                </Button>
              </View>
            )}
          </View>
        </>
      )}
      {isVerifying && (
        <View
          className="absolute inset-0 items-center justify-center bg-canvas/70"
          accessibilityLabel="Verifying PIN"
          accessibilityLiveRegion="polite"
        >
          <Spinner size="lg" accessibilityLabel="Verifying PIN" />
        </View>
      )}
      {__DEV__ && (
        <View className="px-6 pt-2 gap-2">
          <Text className="text-ink-muted text-xs uppercase mb-1">
            Dev — wallet state
          </Text>
          <Button
            variant="secondary"
            size="sm"
            onPress={() => forcePhase('no_wallet')}
            accessibilityLabel="Set wallet phase to no_wallet"
          >
            No wallet
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onPress={() => forcePhase('locked')}
            accessibilityLabel="Set wallet phase to locked"
          >
            Locked
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onPress={() => forcePhase('unlocked')}
            accessibilityLabel="Set wallet phase to unlocked"
          >
            Unlocked
          </Button>
        </View>
      )}
    </ScrollView>
  );
}

export default UnlockPinScreen;
