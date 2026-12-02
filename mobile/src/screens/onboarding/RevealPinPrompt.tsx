/**
 * RevealPinPrompt — the PIN step of `ShowPhraseScreen`, shown when the
 * biometric record cannot give the secret (its key was invalidated, there is
 * no record) or biometry is turned off.
 *
 * Collects six digits and hands them to `onSubmit`, which owns the check and
 * everything after it; this component holds no secret and decides nothing.
 * Wrong attempts count against the same limiter as the unlock screen
 * (`pinAttemptsStore`, recorded by the caller), so the pad here follows its
 * lockout: disabled, with the same countdown text, until it expires.
 *
 * Nothing has been revealed at this step, so leaving is safe: "Not now"
 * returns to the wallet with the one-shot reveal unspent. System Back is the
 * screen's own handler, which does the same.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, toast } from '../../components';
import { PinDots, PASSCODE_LENGTH } from '../../components/PinDots';
import { PinPad } from '../../components/PinPad';
import { usePinAttemptsStore } from '../../stores/pinAttemptsStore';

/** Same red-dot window as the unlock screen. */
const SHAKE_DURATION_MS = 300;

/** `wrong` — the PIN did not match; `done` — the caller took over. */
export type RevealPinResult = 'wrong' | 'done';

interface RevealPinPromptProps {
  onSubmit: (pin: string) => Promise<RevealPinResult>;
  onCancel: () => void;
}

export function RevealPinPrompt({ onSubmit, onCancel }: RevealPinPromptProps) {
  const insets = useSafeAreaInsets();
  const lockoutUntil = usePinAttemptsStore((s) => s.lockoutUntil);
  const [digits, setDigits] = useState('');
  const [showError, setShowError] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [lockoutRemaining, setLockoutRemaining] = useState<number | null>(null);
  const shakeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSubmitRef = useRef(onSubmit);
  useEffect(() => {
    onSubmitRef.current = onSubmit;
  });

  useEffect(() => {
    return () => {
      if (shakeTimer.current !== null) clearTimeout(shakeTimer.current);
    };
  }, []);

  // Lockout countdown, driven by the shared limiter's expiry.
  useEffect(() => {
    if (lockoutUntil === null) {
      setLockoutRemaining(null);
      return;
    }
    const tick = (): void => {
      const remaining = lockoutUntil - Date.now();
      setLockoutRemaining(remaining <= 0 ? null : remaining);
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [lockoutUntil]);

  useEffect(() => {
    if (digits.length !== PASSCODE_LENGTH) return;
    let cancelled = false;
    setIsVerifying(true);
    onSubmitRef
      .current(digits)
      .then((result) => {
        // `done`: the caller shows the words or leaves; the pad stays off.
        if (cancelled || result !== 'wrong') return;
        setIsVerifying(false);
        setShowError(true);
        shakeTimer.current = setTimeout(() => setShowError(false), SHAKE_DURATION_MS);
        setDigits('');
      })
      .catch(() => {
        if (cancelled) return;
        setIsVerifying(false);
        toast.error('PIN verification failed. Please try again.');
        setDigits('');
      });
    return () => {
      cancelled = true;
    };
  }, [digits]);

  const padDisabled = isVerifying || lockoutRemaining !== null;
  const lockoutSeconds =
    lockoutRemaining === null ? 0 : Math.ceil(lockoutRemaining / 1000);

  function handlePressDigit(digit: string): void {
    if (padDisabled) return;
    setDigits((prev) => (prev.length < PASSCODE_LENGTH ? prev + digit : prev));
  }

  function handlePressBackspace(): void {
    if (padDisabled) return;
    setDigits((prev) => prev.slice(0, -1));
  }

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
      <View className="flex-1 items-center justify-center px-6">
        <Text
          className="text-ink-primary text-2xl font-semibold mb-2"
          accessibilityRole="header"
        >
          Enter your PIN
        </Text>
        <Text className="text-ink-muted text-base mb-10 text-center">
          Your PIN is needed to show your recovery phrase.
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
        <View className="mt-4">
          <Button
            variant="ghost"
            size="sm"
            disabled={isVerifying}
            onPress={onCancel}
            accessibilityLabel="Not now"
          >
            Not now
          </Button>
        </View>
      </View>
    </ScrollView>
  );
}
