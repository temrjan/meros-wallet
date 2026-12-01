/**
 * What a failed read of the biometric record (`retrieveUnlockSecret`) means.
 *
 * Three different answers hide behind a rejection, and the screens must not
 * mix them up:
 *   - the record is there, but the platform invalidated its key (Android,
 *     after a biometric enrolment change) — {@link isKeyInvalidatedError};
 *   - there is no record at all — {@link isBiometricRecordMissing};
 *   - anything else, a cancelled system prompt first of all.
 *
 * `unlockSecret.ts` sorts errors into coarse kinds only and leaves telling
 * these apart to the call site. react-native-keychain 10 answers a read of a
 * missing record with `false` and no system prompt, which the wrapper turns
 * into its own exception with no native code; a cancelled prompt arrives as
 * `E_CRYPTO_FAILED` from the native side.
 */

import { UnlockSecretException } from './unlockSecret';

/** The wrapper's message for a read that found no record. */
const NO_BIOMETRIC_RECORD = 'no unlock secret stored for service';

export function isKeyInvalidatedError(err: unknown): boolean {
  return (
    err instanceof UnlockSecretException &&
    err.kind === 'crypto_failed' &&
    typeof err.nativeMessage === 'string' &&
    err.nativeMessage.includes('Key permanently invalidated')
  );
}

export function isBiometricRecordMissing(err: unknown): boolean {
  return (
    err instanceof UnlockSecretException &&
    err.kind === 'unknown' &&
    err.nativeCode === undefined &&
    err.nativeMessage === NO_BIOMETRIC_RECORD
  );
}
