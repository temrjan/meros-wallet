/**
 * onboardingStore — Phase 4 M3.1.
 *
 * Ephemeral state machine для the post-PIN mnemonic backup flow
 * (ShowPhraseScreen + QuizScreen), plus the one-shot
 * `promptBackupOnUnlock` request. Tracks the discriminated union
 * `BackupState` per design doc § 2 line 189-196:
 *
 *   - idle                  initial / post-Quiz-pass / post-reset
 *   - mnemonic_revealed     ShowPhrase + Quiz active с walletId + mnemonic
 *   - reveal_unavailable    `MnemonicAlreadyRevealed` surfaced — recovery UI
 *   - done                  Quiz passed; mnemonic intentionally absent
 *                            so GC can reclaim the BIP-39 string
 *
 * **Not persisted** (in-memory only — Phase 3 stores all persist via
 * MMKV; this one explicitly opts out per design § 2 line 196). Cleared
 * on app close OR successful Quiz pass.
 *
 * Wrapped-state shape (`{ state: BackupState }`) keeps the discriminated
 * union narrowable from а single field without forcing optional widening
 * on the store interface. Consumers do `useOnboarding().state.step` and
 * narrow via switch / discriminated-union pattern.
 */

import { create } from 'zustand';

export type BackupState =
  | { readonly step: 'idle' }
  | {
      readonly step: 'mnemonic_revealed';
      readonly walletId: string;
      readonly mnemonic: string;
    }
  | { readonly step: 'reveal_unavailable'; readonly walletId: string }
  | { readonly step: 'done' };

interface OnboardingStore {
  state: BackupState;
  /**
   * One-shot request to open the backup modal (`KeepItSafe`) on the next
   * mount of the unlocked navigator. Set only by the create-wallet commit
   * in `ConfirmPinScreen`; consumed (and cleared) by `UnlockedNavigator`,
   * so a later lock → unlock never re-opens the modal. In memory only —
   * an app restart drops it, which is the intended "ask once" behaviour.
   */
  promptBackupOnUnlock: boolean;
  /**
   * The unlock secret of a wallet imported over a locked one, from the
   * moment its keystore is on disk until `ConfirmPinScreen` has written it
   * to both unlock records. Set only by `ImportPhraseScreen` in the locked
   * stack; `null` otherwise. In memory only: if the app stops in between,
   * the old records no longer match the keystore, the recovery banner
   * stays, and the owner imports the phrase again.
   */
  replacementSecret: string | null;
  setMnemonicRevealed: (walletId: string, mnemonic: string) => void;
  setRevealUnavailable: (walletId: string) => void;
  clearMnemonic: () => void;
  setPromptBackupOnUnlock: (value: boolean) => void;
  setReplacementSecret: (secret: string | null) => void;
  /** Returns the pending prompt request and clears it in the same step. */
  consumePromptBackupOnUnlock: () => boolean;
  reset: () => void;
}

export const useOnboardingStore = create<OnboardingStore>((set, get) => ({
  state: { step: 'idle' },
  promptBackupOnUnlock: false,
  replacementSecret: null,
  setMnemonicRevealed: (walletId, mnemonic) =>
    set({ state: { step: 'mnemonic_revealed', walletId, mnemonic } }),
  setRevealUnavailable: (walletId) =>
    set({ state: { step: 'reveal_unavailable', walletId } }),
  clearMnemonic: () => set({ state: { step: 'done' } }),
  setPromptBackupOnUnlock: (value) => set({ promptBackupOnUnlock: value }),
  setReplacementSecret: (secret) => set({ replacementSecret: secret }),
  consumePromptBackupOnUnlock: () => {
    const requested = get().promptBackupOnUnlock;
    if (requested) set({ promptBackupOnUnlock: false });
    return requested;
  },
  reset: () =>
    set({
      state: { step: 'idle' },
      promptBackupOnUnlock: false,
      replacementSecret: null,
    }),
}));
