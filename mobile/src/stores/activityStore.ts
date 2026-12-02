/**
 * activityStore — Phase 5 M4.
 *
 * Zustand store for transaction history. Holds the merged list for every
 * chain: confirmed entries from `WalletHandle.getTransactionHistory()` plus
 * locally-cached pending entries that have been broadcast but not yet
 * picked up by the Blockscout explorer API. It also keeps
 * `TransactionHistory.errors[]` (chains whose history could not be read).
 *
 * The store never filters by network. Views read it through
 * `selectVisibleEntries` / `useVisibleActivity`, which apply
 * `networkStore.portfolioFilter` and `networkStore.showTestnets` when the
 * list is read, so a filter change never queries Rust again.
 *
 * `fetch()` callers:
 *   - `WalletScreen`: when its `Activity` segment opens, on pull-to-refresh
 *     while it is open, and when a finished send lands there.
 *   - `RecentActivityScreen`: when it opens and on pull-to-refresh.
 *   - `usePendingPoll`: every 5 s while an entry is pending and the caller
 *     allows it.
 *
 * Concurrency: a fresh `fetch()` aborts the in-flight controller from
 * a prior call. Identity-guarded setState (`get().inFlight === controller`)
 * ensures the aborted call cannot stomp a newer call's state — both
 * in the success path and the catch path.
 *
 * Timeout: 12 s via manual `setTimeout(() => controller.abort(), …)`.
 * Mirrors `walletStore.hydrate`'s pattern — `AbortSignal.timeout(ms)`
 * is not in this project's TS lib set (see `walletStore.ts:130`).
 *
 * No persistence — activityStore is a UI cache. The pending tx cache
 * (`lib/pendingTxCache.ts`) is the only persistent layer.
 *
 * Both caches belong to the wallet on the device: `forgetWalletActivity()`
 * empties them when that wallet is wiped or replaced by an import, so the
 * next wallet never sees its operations.
 */

import { useMemo } from 'react';
import { create } from 'zustand';
import type { TransactionHistoryEntry } from 'react-native-rustok-bridge';
import { chainName } from '../lib/chainExplorer';
import { parseChainKey, visibleChains } from '../lib/chains';
import { formatWeiToEth } from '../lib/ethAmount';
import * as pendingTxCache from '../lib/pendingTxCache';
import { getWalletHandle } from '../lib/walletHandle';
import { useNetworkStore, type PortfolioFilter } from './networkStore';

const RPC_TIMEOUT_MS = 12_000;

export type ActivityPhase = 'idle' | 'loading' | 'loaded' | 'error';

interface ActivityState {
  phase: ActivityPhase;
  /** Every chain's entries: pending first, then confirmed newest-first. */
  entries: TransactionHistoryEntry[];
  /** `TransactionHistory.errors[]` of the last successful fetch. */
  errors: string[];
  error: string | undefined;
  inFlight: AbortController | undefined;
  fetch: () => Promise<void>;
  /** Abort a fetch in flight and drop every entry. */
  reset: () => void;
}

function isAbortError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return e.name === 'AbortError'
    || ('code' in e && (e as { code?: string }).code === 'ABORT_ERR');
}

function entryKey(chainId: bigint, txHash: string): string {
  return `${chainId.toString()}:${txHash}`;
}

function pendingToEntry(p: pendingTxCache.PendingTxEntry): TransactionHistoryEntry {
  return {
    txHash: p.txHash,
    chainId: p.chainId,
    chainName: chainName(p.chainId) ?? 'Unknown',
    from: p.from,
    to: p.to,
    valueFormatted: formatWeiToEth(p.valueWei),
    timestamp: BigInt(p.broadcastAt),
    timeAgo: 'Pending',
    status: 'pending',
    direction: 'sent',
  };
}

export const useActivityStore = create<ActivityState>((set, get) => ({
  phase: 'idle',
  entries: [],
  errors: [],
  error: undefined,
  inFlight: undefined,
  fetch: async (): Promise<void> => {
    pendingTxCache.clearStale();

    const prior = get().inFlight;
    if (prior !== undefined) {
      prior.abort();
    }

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => {
      controller.abort();
    }, RPC_TIMEOUT_MS);

    set({ phase: 'loading', inFlight: controller });

    try {
      const history = await getWalletHandle().getTransactionHistory({
        signal: controller.signal,
      });
      clearTimeout(timeoutHandle);

      // Identity guard: a newer fetch() may have aborted us and is now
      // in flight. Drop the result rather than stomp the newer call's
      // 'loading' state.
      if (get().inFlight !== controller) return;

      // Every chain is kept; views filter when they read. A cached pending
      // entry is dropped once the explorer returns the same chain + hash.
      const confirmed = history.transactions;
      const apiKeys = new Set(confirmed.map((e) => entryKey(e.chainId, e.txHash)));
      const pending = pendingTxCache.getAll()
        .filter((p) => !apiKeys.has(entryKey(p.chainId, p.txHash)))
        .map(pendingToEntry);
      const merged = [...pending, ...confirmed];

      set({
        phase: 'loaded',
        entries: merged,
        errors: history.errors,
        error: undefined,
        inFlight: undefined,
      });
    } catch (e: unknown) {
      clearTimeout(timeoutHandle);

      // Same identity guard for the catch path: an old fetch superseded
      // by a newer one must not stomp the newer 'loading' or final state.
      if (get().inFlight !== controller) return;

      const message = isAbortError(e)
        ? 'Network too slow'
        : e instanceof Error
          ? e.message
          : 'Unknown error';
      set({
        phase: 'error',
        error: message,
        inFlight: undefined,
      });
    }
  },
  reset: (): void => {
    get().inFlight?.abort();
    set({
      phase: 'idle',
      entries: [],
      errors: [],
      error: undefined,
      inFlight: undefined,
    });
  },
}));

/**
 * Forget the activity of the wallet on the device: the in-memory list and
 * the persisted pending-transfer cache. Called once that wallet is gone from
 * disk — after a confirmed wipe, or after an import replaced it.
 */
export function forgetWalletActivity(): void {
  useActivityStore.getState().reset();
  pendingTxCache.clear();
}

/**
 * Entries the portfolio views show: chains outside
 * `visibleChains(showTestnets)` are dropped, and a single-chain
 * `portfolioFilter` keeps only that chain. A filter key that names no
 * supported chain reads as `'all'`, as `networkStore` does on boot.
 */
export function selectVisibleEntries(
  entries: readonly TransactionHistoryEntry[],
  portfolioFilter: PortfolioFilter,
  showTestnets: boolean,
): TransactionHistoryEntry[] {
  const visible = new Set(visibleChains(showTestnets).map((c) => c.chainId));
  const only =
    portfolioFilter === 'all' ? undefined : parseChainKey(portfolioFilter);
  return entries.filter(
    (e) => visible.has(e.chainId) && (only === undefined || e.chainId === only),
  );
}

/**
 * The stored history filtered by the current network choices. Re-filters
 * in memory when `portfolioFilter` or `showTestnets` changes; it never
 * calls `fetch()`.
 */
export function useVisibleActivity(): TransactionHistoryEntry[] {
  const entries = useActivityStore((s) => s.entries);
  const portfolioFilter = useNetworkStore((s) => s.portfolioFilter);
  const showTestnets = useNetworkStore((s) => s.showTestnets);
  return useMemo(
    () => selectVisibleEntries(entries, portfolioFilter, showTestnets),
    [entries, portfolioFilter, showTestnets],
  );
}
