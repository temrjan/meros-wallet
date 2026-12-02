/**
 * What a failed read of the biometric record (`retrieveBiometricUnlockSecret`)
 * means.
 *
 * Three different answers hide behind a rejection, and the screens must not
 * mix them up:
 *   - the record is there, but the platform invalidated its key (Android,
 *     after a biometric enrolment change) — {@link isKeyInvalidatedError};
 *   - the record cannot serve as a biometric factor: there is none, it is
 *     not under biometric protection, or it holds something that is not a
 *     secret — {@link isBiometricRecordUnusable};
 *   - anything else, a cancelled system prompt first of all.
 *
 * `unlockSecret.ts` sorts errors into coarse kinds only and leaves telling
 * these apart to the call site. react-native-keychain 10 answers a read of a
 * missing record with `false` and no system prompt; that, a record outside a
 * biometric storage and a record of the wrong shape all become the wrapper's
 * own exceptions with no native code. A cancelled prompt arrives as
 * `E_CRYPTO_FAILED` from the native side.
 */

import { UnlockSecretException } from './unlockSecret';

/** The wrapper's messages for a record that cannot serve (`unlockSecret.ts`). */
const NO_BIOMETRIC_RECORD = 'no unlock secret stored for service';
const UNPROTECTED_RECORD = 'biometric record is not protected by biometry';
const MALFORMED_RECORD_PREFIX = 'retrieved password has unexpected shape';

export function isKeyInvalidatedError(err: unknown): boolean {
  return (
    err instanceof UnlockSecretException &&
    err.kind === 'crypto_failed' &&
    typeof err.nativeMessage === 'string' &&
    err.nativeMessage.includes('Key permanently invalidated')
  );
}

export function isBiometricRecordUnusable(err: unknown): boolean {
  if (
    !(err instanceof UnlockSecretException) ||
    err.kind !== 'unknown' ||
    err.nativeCode !== undefined ||
    typeof err.nativeMessage !== 'string'
  ) {
    return false;
  }
  const message = err.nativeMessage;
  return (
    message === NO_BIOMETRIC_RECORD ||
    message === UNPROTECTED_RECORD ||
    message.startsWith(MALFORMED_RECORD_PREFIX)
  );
}
