/**
 * ConfirmSendScreen — Phase 5 M3b.
 *
 * Consumes `{ to, amountWei, chainId }` route params from `SendScreen`,
 * pins Rust to `chainId` and fires `previewSend` on mount, renders the
 * resulting `SendPreview` (to / amount / chain / fee + TxGuard security
 * check), then executes the operation on `chainId` when the user confirms.
 *
 *   ┌──────────────────────┐
 *   │ ← Back  Confirm send │
 *   │  ┌───────────────┐   │  loading → Spinner + "Estimating gas…"
 *   │  │ To       0x…f7│   │  ready   → details card
 *   │  │ Amount   1.5… │   │           + verdict badge (Allow/Warn/Block)
 *   │  │ Network  Eth  │   │  error   → message + Retry
 *   │  │ Fee      0.0… │   │
 *   │  └───────────────┘   │
 *   │  TxGuard check       │  verdict headline
 *   │  ▓▓▓░░ Risk 55 / 100 │  risk meter
 *   │  • findings          │
 *   │  ─────────────────── │
 *   │  [Confirm send]      │  "Send anyway" on Warn; disabled
 *   │  (Change recipient)  │  "Sending is blocked" + this on Block
 *   └──────────────────────┘
 *
 * Decisions worth flagging for review:
 *
 * - **No per-transaction PIN re-entry.** The wallet is already
 *   unlocked; this M3b commit relies on the existing
 *   unlocked-session contract (matches MetaMask / Trust default
 *   behaviour). Per-transaction PIN gate considered for Phase 7 if
 *   `/security-review` flags it as required. Documented as a
 *   conscious choice, not a gap.
 *
 * - **Double-tap defense via `isBroadcasting` state.** Button is
 *   disabled the moment the user taps Confirm; a second tap before
 *   the bridge resolves is a no-op. Without this guard a quick
 *   double-tap could surface two broadcasts with incrementing nonces,
 *   draining the wallet twice over.
 *
 * - **AbortSignal on `previewSend` only.** The preview keeps the 12 s
 *   budget (stalled RPC surfaces "Network too slow"). The broadcast
 *   itself has NO abort since PR-3: `executeOperation` returns as soon
 *   as the tx hash is known and the operation is journaled — aborting
 *   mid-broadcast was the "Network too slow" bug class (UI gives up
 *   while Rust later broadcasts; ADR-001 §2).
 *
 * - **One chain for preview and signature.** Rust builds the preview on
 *   its in-memory preferred chain, so the screen awaits
 *   `setChainId(BigInt(chainId))` before `previewSend`. A preview whose
 *   `route.chainId` differs from `chainId` (another caller moved the Rust
 *   chain in between) never reaches the ready state: the screen shows a
 *   retry error and Confirm stays disabled, so the user cannot sign a
 *   transfer on a chain the preview did not describe.
 *
 * - **Operation model (PR-3).** Confirm calls
 *   `executeOperation(chainId, [call])` with the chain from the route
 *   params — the same chain the preview was checked against. The
 *   operation is journaled Rust-side before broadcast; after the hash
 *   is known the screen polls `getOperationStatus` a few times, then
 *   lands on the wallet's Activity segment, where the merged history
 *   (journal + explorer) shows the entry as pending. The old `pendingTxCache`
 *   write is gone from this screen — the journal covers it (the cache
 *   stays for the non-journaled `sendTransaction` path).
 *
 * - **Verdict.action mapping.**
 *   - `Allow` → "Confirm send", standard flow
 *   - `Warn`  → "Send anyway" (enabled), warn-tinted screen
 *   - `Block` → "Sending is blocked" (disabled, `danger` variant), a
 *     secondary "Change recipient" that goes back to the form, and a
 *     danger-tinted screen
 *
 * - **Rust refuses a blocked transfer.** `previewSend` does not return a
 *   preview with a `Block` verdict: Rust stops before routing and throws
 *   `BindingsError.Blocked` with the verdict's risk score and reason. The
 *   screen shows that as the same full block screen (tint, TxGuard card
 *   with `Risk N / 100` and the reason, disabled "Sending is blocked",
 *   "Change recipient") and offers no Retry — a retry would be refused
 *   again for the same recipient and amount.
 *
 * - **Post-broadcast UX.** Toast with truncated tx hash and in-app
 *   handoff to the wallet's Activity segment (tapping a row there opens
 *   the chain explorer on demand without yanking the user out of the
 *   wallet immediately on broadcast). The handoff pops back to the
 *   existing `Tabs` route, so the send screens leave the stack and Back
 *   cannot return to a confirmed send. `walletStore.refresh` runs
 *   detached so the balance updates while we navigate.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useShallow } from 'zustand/react/shallow';
import {
  ActionDto,
  BindingsError,
  EncodingErrorKind,
  RpcErrorKind,
  SendErrorKind,
  type FindingDto,
  type SendPreview,
} from 'react-native-rustok-bridge';
import { Button } from '../../components/Button';
import { PageHeader } from '../../components/PageHeader';
import { Spinner } from '../../components/Spinner';
import { toast } from '../../components/Toast';
import { getChainById } from '../../lib/chains';
import { formatWeiToEth } from '../../lib/ethAmount';
import { getWalletHandle } from '../../lib/walletHandle';
import { useThemeStore } from '../../stores/themeStore';
import { useWalletStore } from '../../stores/walletStore';
import { palette } from '../../theme/tokens';
import type { UnlockedParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<UnlockedParamList, 'ConfirmSend'>;
type ConfirmRoute = RouteProp<UnlockedParamList, 'ConfirmSend'>;

const RPC_TIMEOUT_MS = 12_000;

/** Post-broadcast status polls: check first, then wait — 3 tries × 2 s. */
const STATUS_POLL_TRIES = 3;
const STATUS_POLL_INTERVAL_MS = 2_000;

type PreviewState =
  | { status: 'loading' }
  | { status: 'ready'; preview: SendPreview }
  // Rust refused the transfer on a txguard `Block` verdict (no preview).
  | { status: 'blocked'; riskScore: number; reason: string }
  | { status: 'error'; message: string };

function isAbortError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return e.name === 'AbortError' || ('code' in e && e.code === 'ABORT_ERR');
}

/**
 * Human text for a failed preview.
 *
 * The uniffi runtime builds an error message as `${enumName}.${variantName}`
 * and never appends the Rust `Display` string — see
 * `uniffi-bindgen-react-native/typescript/src/errors.ts:26`. So `e.message`
 * on a bridge error is the literal `"BindingsError.Send"`, which is what the
 * screen used to render (observed on device 2026-08-31). The variant that
 * says what actually broke lives in `inner.kind`.
 *
 * The short marker in parentheses keeps that variant visible: during the
 * 2026-08-31 smoke neither the user nor the engineer could tell a txguard
 * block from an unroutable transfer, because the screen named neither.
 */
function previewErrorMessage(e: unknown): string {
  if (isAbortError(e)) return 'Network too slow — pull to retry';

  if (e instanceof BindingsError.Send) {
    switch (e.inner.kind) {
      case SendErrorKind.Routing:
        return 'No network has enough balance to cover this amount and fee. (send/routing)';
      case SendErrorKind.Transaction:
        return 'Could not build the transaction. (send/transaction)';
    }
  }

  if (e instanceof BindingsError.Rpc) {
    switch (e.inner.kind) {
      case RpcErrorKind.Connection:
        return 'Could not reach the network. Check your connection and retry. (rpc/connection)';
      case RpcErrorKind.GasEstimate:
        return 'Could not estimate the network fee. (rpc/gas-estimate)';
      case RpcErrorKind.Nonce:
        return 'Could not read the account state. (rpc/nonce)';
      case RpcErrorKind.Decode:
        return 'The network returned a response we could not read. (rpc/decode)';
    }
  }

  // The Send form checks the recipient (EIP-55 included) before this screen
  // opens; this covers a recipient that reaches Rust some other way.
  if (e instanceof BindingsError.Encoding && e.inner.kind === EncodingErrorKind.Address) {
    return 'The recipient address is not valid. Go back and check it. (encoding/address)';
  }

  return e instanceof Error ? e.message : 'Could not load preview';
}

/** Decimal chain id from the route params; anything else → `undefined`. */
function parseRouteChainId(raw: string): bigint | undefined {
  if (!/^[1-9]\d*$/.test(raw)) return undefined;
  return BigInt(raw);
}

function chainLabel(chainId: bigint): string {
  return getChainById(chainId)?.name ?? `Chain ${chainId.toString()}`;
}

function truncateAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function truncateTxHash(hash: string): string {
  if (hash.length <= 14) return hash;
  return `${hash.slice(0, 10)}…${hash.slice(-4)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function verdictHeadline(action: ActionDto): string {
  switch (action) {
    case ActionDto.Block:
      return 'Blocked by security review';
    case ActionDto.Warn:
      return 'Proceed with caution';
    case ActionDto.Allow:
      return 'Safe to send';
  }
}

function verdictBannerClasses(action: ActionDto): string {
  switch (action) {
    case ActionDto.Block:
      return 'bg-semantic-danger/10 border-semantic-danger';
    case ActionDto.Warn:
      return 'bg-semantic-warn/10 border-semantic-warn';
    case ActionDto.Allow:
      return 'bg-semantic-success/10 border-semantic-success';
  }
}

function verdictMeterClass(action: ActionDto): string {
  switch (action) {
    case ActionDto.Block:
      return 'bg-semantic-danger';
    case ActionDto.Warn:
      return 'bg-semantic-warn';
    case ActionDto.Allow:
      return 'bg-semantic-success';
  }
}

function verdictTintKey(action: ActionDto): 'allow' | 'warn' | 'block' {
  switch (action) {
    case ActionDto.Block:
      return 'block';
    case ActionDto.Warn:
      return 'warn';
    case ActionDto.Allow:
      return 'allow';
  }
}

function primaryLabel(action: ActionDto | undefined): string {
  switch (action) {
    case ActionDto.Block:
      return 'Sending is blocked';
    case ActionDto.Warn:
      return 'Send anyway';
    case ActionDto.Allow:
    case undefined:
      return 'Confirm send';
  }
}

interface VerdictCardProps {
  action: ActionDto;
  riskScore: number;
  description: string;
  findings: readonly FindingDto[];
}

function VerdictCard({ action, riskScore, description, findings }: VerdictCardProps) {
  return (
    <View
      accessibilityLabel="Verdict badge"
      className={`mx-6 mt-4 rounded-2xl border p-3 ${verdictBannerClasses(action)}`}
    >
      <Text className="text-ink-muted text-xs uppercase tracking-wide mb-1">
        TxGuard security check
      </Text>
      <Text className="text-ink-primary text-sm font-semibold mb-2">
        {verdictHeadline(action)}
      </Text>
      <View className="h-1.5 rounded-full bg-ink-muted/20 overflow-hidden">
        <View
          className={`h-full rounded-full ${verdictMeterClass(action)}`}
          style={{
            width: `${Math.max(0, Math.min(100, riskScore))}%`,
          }}
        />
      </View>
      <Text
        accessibilityLabel="Risk score"
        className="text-ink-muted text-xs font-mono mt-1 mb-2"
      >
        {`Risk ${riskScore} / 100`}
      </Text>
      <Text className="text-ink-muted text-xs">{description}</Text>
      {findings.length > 0 && (
        <View className="mt-2">
          {findings.map((finding, idx) => (
            <Text
              // Composite key — two findings sharing the same
              // rule id would collide on `key={finding.rule}`
              // alone and trip a React duplicate-key warning.
              key={`${finding.rule}-${idx.toString()}`}
              className="text-ink-muted text-xs"
            >
              • {finding.description}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

interface RowProps {
  label: string;
  value: string;
  mono?: boolean;
}

function Row({ label, value, mono = false }: RowProps) {
  return (
    <View className="flex-row justify-between py-2">
      <Text className="text-ink-muted text-sm">{label}</Text>
      <Text
        className={`text-ink-primary text-sm ${mono ? 'font-mono' : ''}`}
      >
        {value}
      </Text>
    </View>
  );
}

function ConfirmSendScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<ConfirmRoute>();
  const { to, amountWei, chainId: chainIdParam } = route.params;
  const { refresh } = useWalletStore(
    useShallow((s) => ({ refresh: s.refresh })),
  );
  const sendChainId = useMemo(() => parseRouteChainId(chainIdParam), [chainIdParam]);
  // Same resolution as usePalette: explicit user choice wins over OS.
  const storeMode = useThemeStore((s) => s.mode);
  const osScheme = useColorScheme();
  const mode: 'light' | 'dark' =
    storeMode === 'system'
      ? osScheme === 'dark'
        ? 'dark'
        : 'light'
      : storeMode;

  const [preview, setPreview] = useState<PreviewState>({ status: 'loading' });
  const [isBroadcasting, setIsBroadcasting] = useState(false);

  const runPreview = useCallback(async () => {
    if (sendChainId === undefined) {
      setPreview({
        status: 'error',
        message: 'Unknown network for this transfer. Go back and pick a network.',
      });
      return;
    }
    setPreview({ status: 'loading' });
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => {
      controller.abort();
    }, RPC_TIMEOUT_MS);
    try {
      const handle = getWalletHandle();
      // Rust previews on its in-memory preferred chain: pin it to the
      // chain chosen on Send before asking for the preview.
      await handle.setChainId(sendChainId, { signal: controller.signal });
      const result = await handle.previewSend(to, amountWei, {
        signal: controller.signal,
      });
      if (result.route.chainId !== sendChainId) {
        // The preview describes another chain than the one Confirm would
        // sign on: never let it reach the ready state.
        setPreview({
          status: 'error',
          message: `The preview was built for ${result.route.chainName}, not ${chainLabel(sendChainId)}. Retry to rebuild it.`,
        });
        return;
      }
      setPreview({ status: 'ready', preview: result });
    } catch (e: unknown) {
      if (e instanceof BindingsError.Blocked) {
        setPreview({
          status: 'blocked',
          riskScore: e.inner.riskScore,
          reason: e.inner.reason,
        });
      } else {
        setPreview({ status: 'error', message: previewErrorMessage(e) });
      }
    } finally {
      clearTimeout(timeoutHandle);
    }
  }, [to, amountWei, sendChainId]);

  useEffect(() => {
    runPreview().catch(() => undefined);
  }, [runPreview]);

  const handleConfirm = useCallback(async () => {
    // Defense in depth — the button's `disabled` prop is the primary
    // guard, but a fast double-tap can reach onPress before React
    // propagates the disabled state. For a financial action the cost
    // of one extra `if` >> cost of two broadcasts on incrementing
    // nonces.
    if (isBroadcasting) return;
    if (preview.status !== 'ready' || sendChainId === undefined) return;
    if (preview.preview.verdict.action === ActionDto.Block) return;
    setIsBroadcasting(true);
    try {
      // Explicit chain: the chain chosen on Send, which the ready preview
      // was checked against — never ambient Rust-side state (ADR-001 §2).
      const chainId = sendChainId;
      const handle = getWalletHandle();
      // No abort/timeout here on purpose: the operation is journaled
      // before broadcast, so a slow network no longer risks a lost
      // transaction — the activity history reflects the journal entry.
      const op = await handle.executeOperation(chainId, [
        { to, valueWei: amountWei, data: '0x' },
      ]);
      // Idempotent replay (same chain/from/calls) applies only to operations
      // still in Draft or Broadcast. Terminal Confirmed/Failed/Dropped
      // operations create a fresh journal entry, so `op.status === 'failed'`
      // here means a previous in-flight Broadcast resolved to failed before
      // this polling loop saw it. A failed operation must NEVER reach the
      // success path: error toast only, stay on this screen (the finally
      // re-enables the button for retry with changed inputs).
      if (op.status === 'failed') {
        toast.error(op.error ?? 'Transaction failed');
        return;
      }
      // Best-effort status polling (the journaled Activity entry is the
      // source of truth — this only fast-forwards the final state). A
      // revert observed here is terminal for this flow too.
      if (op.status === 'broadcast') {
        let failed: string | undefined;
        for (let attempt = 0; attempt < STATUS_POLL_TRIES; attempt += 1) {
          if (attempt > 0) {
            await delay(STATUS_POLL_INTERVAL_MS);
          }
          try {
            const current = await handle.getOperationStatus(op.id);
            if (current === undefined) break;
            if (current.status === 'confirmed') break;
            if (current.status === 'failed') {
              failed = current.error ?? 'Transaction failed on-chain';
              break;
            }
          } catch {
            break; // Polling is best-effort; the journal keeps the state.
          }
        }
        if (failed !== undefined) {
          toast.error(failed);
          return;
        }
      }
      const hashShort =
        op.txHash !== undefined ? truncateTxHash(op.txHash) : op.id.slice(0, 10);
      toast.success(`Sent ${hashShort}`);
      // Detached refresh — navigation happens immediately so the user
      // lands on the wallet's Activity segment without waiting for the
      // balance round-trip. The segment loads the history itself.
      //
      // `popTo` goes back to the existing `Tabs` route and removes `Send`
      // and this screen from the stack. A plain `navigate` would push a
      // second `Tabs` on top, and Back would return to this screen with
      // Confirm enabled again for an operation already sent.
      refresh().catch(() => undefined);
      navigation.popTo('Tabs', { screen: 'Wallet', params: { segment: 'activity' } });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Send failed';
      toast.error(message);
    } finally {
      setIsBroadcasting(false);
    }
  }, [isBroadcasting, preview, to, amountWei, navigation, refresh, sendChainId]);

  // A Rust refusal reads as a `Block` verdict everywhere below.
  const verdictAction: ActionDto | undefined =
    preview.status === 'ready'
      ? preview.preview.verdict.action
      : preview.status === 'blocked'
        ? ActionDto.Block
        : undefined;
  const isBlocked = verdictAction === ActionDto.Block;

  const confirmDisabled = isBroadcasting || preview.status !== 'ready' || isBlocked;

  const confirmVariant: 'danger' | 'primary' = isBlocked ? 'danger' : 'primary';

  const ctaLabel = primaryLabel(verdictAction);

  // Ambient screen tint for Warn / Block; Allow and the non-ready states
  // keep the plain canvas.
  const tint =
    verdictAction === undefined || verdictAction === ActionDto.Allow
      ? undefined
      : palette[mode].verdictTint[verdictTintKey(verdictAction)];

  return (
    <View
      className="flex-1 bg-canvas"
      style={tint !== undefined ? { backgroundColor: tint } : undefined}
    >
      <PageHeader title="Confirm send" onBack={() => navigation.goBack()} />
      <ScrollView
        className="flex-1"
        // eslint-disable-next-line react-native/no-inline-styles -- layout padding, no design-token yet.
        contentContainerStyle={{ paddingBottom: 16 }}
      >
        {preview.status === 'loading' && (
          <View
            accessibilityLabel="Preview loading"
            className="items-center mt-12"
          >
            <Spinner size="md" />
            <Text className="text-ink-muted text-xs mt-4">
              Estimating gas…
            </Text>
          </View>
        )}

        {preview.status === 'error' && (
          <View
            accessibilityLabel="Preview error"
            className="mx-6 mt-12 items-center"
          >
            <Text className="text-ink-primary text-base text-center mb-4">
              {preview.message}
            </Text>
            <Button
              onPress={() => {
                runPreview().catch(() => undefined);
              }}
              variant="secondary"
              size="sm"
              accessibilityLabel="Retry preview"
            >
              Retry
            </Button>
          </View>
        )}

        {preview.status === 'ready' && (
          <View>
            <View className="mx-6 mt-6 rounded-2xl bg-surface-card p-4">
              <Row label="To" value={truncateAddress(to)} mono />
              <Row label="Amount" value={formatWeiToEth(amountWei)} />
              <Row label="Network" value={preview.preview.route.chainName} />
              <Row
                label="Network fee"
                value={formatWeiToEth(preview.preview.route.estimatedCostWei)}
              />
            </View>
            <VerdictCard
              action={preview.preview.verdict.action}
              riskScore={preview.preview.verdict.riskScore}
              description={preview.preview.verdict.description}
              findings={preview.preview.verdict.findings}
            />
          </View>
        )}

        {preview.status === 'blocked' && (
          <View>
            <View className="mx-6 mt-6 rounded-2xl bg-surface-card p-4">
              <Row label="To" value={truncateAddress(to)} mono />
              <Row label="Amount" value={formatWeiToEth(amountWei)} />
              {sendChainId !== undefined && (
                <Row label="Network" value={chainLabel(sendChainId)} />
              )}
            </View>
            <VerdictCard
              action={ActionDto.Block}
              riskScore={preview.riskScore}
              description={preview.reason}
              findings={[]}
            />
          </View>
        )}
      </ScrollView>

      <View
        style={{ paddingBottom: insets.bottom + 16 }}
        className="mx-6"
      >
        <Button
          onPress={() => {
            handleConfirm().catch(() => undefined);
          }}
          variant={confirmVariant}
          size="lg"
          disabled={confirmDisabled}
          loading={isBroadcasting}
          accessibilityLabel={ctaLabel}
        >
          {isBroadcasting ? 'Sending…' : ctaLabel}
        </Button>
        {isBlocked && (
          <View className="mt-3">
            <Button
              onPress={() => navigation.goBack()}
              variant="secondary"
              size="lg"
              accessibilityLabel="Change recipient"
            >
              Change recipient
            </Button>
          </View>
        )}
      </View>
    </View>
  );
}

export default ConfirmSendScreen;
