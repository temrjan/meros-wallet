/**
 * usePendingPoll — re-fetch the transaction history every 5 s while any
 * stored entry is pending and `enabled` is true.
 *
 * Callers pass their own visibility rule (screen focus, open segment). A
 * tick is skipped while a fetch is still in flight, so a slow explorer
 * response is never aborted by the next tick.
 */

import { useEffect } from 'react';
import { useActivityStore } from '../stores/activityStore';

const PENDING_POLL_INTERVAL_MS = 5_000;

/** `true` while any stored entry, on any chain, is pending. */
export function useHasPendingActivity(): boolean {
  return useActivityStore((s) => s.entries.some((e) => e.status === 'pending'));
}

export function usePendingPoll(enabled: boolean): void {
  const active = useHasPendingActivity() && enabled;
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => {
      const store = useActivityStore.getState();
      if (store.inFlight !== undefined) return;
      store.fetch().catch(() => undefined);
    }, PENDING_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [active]);
}
