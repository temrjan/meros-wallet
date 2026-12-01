/**
 * Navigation types — Phase 3 M3.
 *
 * Central registry of route names and their params for type-safe
 * navigation calls (`navigation.navigate('SettingsMain')` is checked).
 *
 * Phase 3 M3 = navigation skeleton; routes will be wired with real
 * functionality in M4 (state-based root) and Phase 4 (onboarding flow).
 */

import type { NavigatorScreenParams } from '@react-navigation/native';

// Bottom tabs visible to the unlocked user (Wallet / Settings).
// `Wallet` takes an optional `segment`: a finished send lands on
// `{ segment: 'activity' }`, which opens that segment and loads the history.
export type TabsParamList = {
  Wallet: { segment?: 'assets' | 'activity' } | undefined;
  Settings: NavigatorScreenParams<SettingsStackParamList>;
};

// Stack inside the Settings tab — main settings screen, the screens it
// opens, and DEV-only routes. The `__` prefix matches the `_DevHarness` /
// `_ComponentsScreen` file pattern.
export type SettingsStackParamList = {
  SettingsMain: undefined;
  // Manual TxGuard check of a pasted transaction (`TxGuardScreen`), opened
  // from Settings → Advanced.
  TransactionInspector: undefined;
  // PR-3: delegation consent (ADR-001 §5.2.7). `chainId` crosses as a
  // decimal string — bigint route params trip React Navigation's
  // serializable-state warning (same reason ConfirmSend takes
  // `amountWei` as string).
  DelegationConsent: { chainId: string; chainName: string };
  __DevHarness: undefined;
  __ComponentsScreen: undefined;
};

// Onboarding stack — no-wallet branch: Welcome → CreatePin → ConfirmPin
// (create), or Welcome → ImportPhrase → CreatePin → ConfirmPin (import).
//
// The backup screens (KeepItSafe, ShowPhrase, Quiz) are not part of this
// stack: the recovery phrase is never revealed before the first unlock. They
// live in `BackupPhraseStackParamList`, opened as a modal once the new
// wallet is unlocked.
export type OnboardingStackParamList = {
  Welcome: undefined;
  // M4.3 added `walletAlreadyCreated` — set by ImportPhraseScreen after
  // successful wallet import to gate the subsequent PIN-setup atomic commit
  // (skip Rust createWallet step, which would replace the imported keystore
  // with a new wallet). Default behavior (Create flow) leaves
  // the flag undefined → falsy → unchanged commit sequence.
  CreatePin: { walletAlreadyCreated?: boolean } | undefined;  // M2.4 production; M4.3 extended params
  ConfirmPin: { expectedHash: string; walletAlreadyCreated?: boolean };  // M2.5 production; M4.3 extended params
  ImportPhrase: undefined;                       // M4.3 production
};

// Locked stack — rendered when the user has a wallet but it is locked.
// "Use recovery phrase" on UnlockPin continues here with the import screens
// of the onboarding stack (same screens, same params). Nothing is deleted on
// the way: Rust removes the old keystore only after it has written the new
// one, and the old unlock records are replaced only after that, when the new
// PIN is confirmed. Backing out before the import is written leaves the old
// wallet and PIN working.
export type LockedStackParamList = {
  UnlockPin: undefined;
  ImportPhrase: OnboardingStackParamList['ImportPhrase'];
  CreatePin: OnboardingStackParamList['CreatePin'];
  ConfirmPin: OnboardingStackParamList['ConfirmPin'];
};

// Backup-phrase modal stack — the only place the recovery phrase is shown.
// Opened above Tabs in the unlocked state: automatically at `KeepItSafe`
// right after a new wallet is created (see `UnlockedNavigator`), and from
// the HomeBanner CTA while the backup is still pending (`KeepItSafe`), or
// at `ShowPhrase` once the phrase is known to be gone (it then renders
// the `reveal_unavailable` warning).
export type BackupPhraseStackParamList = {
  KeepItSafe: undefined;
  ShowPhrase: undefined;
  Quiz: undefined;
};

// Unlocked root — Phase 4 M4.2. Wraps TabsNavigator + а modal group
// containing BackupPhraseStack so `navigation.navigate('BackupPhrase')`
// from HomeBanner pushes а modal sheet above the tabs. Without this
// wrapper, ShowPhrase + Quiz would only be reachable during initial
// onboarding, breaking the Finding 1 recovery flow.
//
// Phase 5 M3a adds `Receive` as a push-presented screen sibling to
// Tabs. Pushing here (not inside the Tabs navigator) hides the bottom
// tab bar while Receive is in front — matches the design intent for
// full-screen wallet sub-flows. Future M3 milestones add `Send`,
// `Scan`, etc. here too.
//
// Phase 5 M3b adds the `Send` / `ConfirmSend` pair. `Send` is the
// input form; `ConfirmSend` consumes `{ to, amountWei, chainId }` route
// params to drive the preview + broadcast lifecycle. `chainId` is the
// chain the user chose on `Send`, as a decimal string (bigint route params
// trip the serializable-state warning); the preview and the signature are
// both built for it. Both push above Tabs (no tab bar) for the same
// full-screen-flow reason as Receive.
//
// `Send` takes an optional `chainId` (decimal string) when it is opened
// from an asset row on the wallet home: the form then starts on that
// chain, even an empty one, instead of picking a funded chain itself.
//
// `Send` also takes `scanned` from `Scan`: the recipient read from a QR code
// or a pasted link, and the chain id the code named (decimal string), which
// the form only reports and never selects. Each scan hands over a new object;
// the form applies each object once.
//
// `Scan` is pushed above Tabs like Send. `from` says where it was opened:
// from the wallet home a read address replaces `Scan` with a new `Send`;
// from `Send` it goes back to that same `Send` with the new recipient.
export type ScannedRecipient = { address: string; qrChainId?: string };

export type UnlockedParamList = {
  Tabs: NavigatorScreenParams<TabsParamList>;
  Receive: undefined;
  Send: { chainId?: string; scanned?: ScannedRecipient } | undefined;
  Scan: { from: 'wallet' | 'send' };
  ConfirmSend: { to: string; amountWei: string; chainId: string };
  // The full recent history (up to 20 entries per chain), opened from the
  // wallet's Activity segment.
  RecentActivity: undefined;
  BackupPhrase: NavigatorScreenParams<BackupPhraseStackParamList>;
};
