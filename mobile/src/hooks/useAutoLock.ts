/**
 * useAutoLock — the app's one auto-lock rule ("Auto-lock after inactivity").
 *
 * While `active`, `lock` runs:
 *   - after `lockTimeoutSec` without a touch while the app is in the
 *     foreground (checked once a second);
 *   - on the return from the background, when at least `lockTimeoutSec`
 *     passed since the app left while active.
 * `lockTimeoutSec === 0` ("Never") turns both off.
 *
 * Two owners hold an open wallet that must lock this way, never at the same
 * time: the app shell while the phase is `unlocked`, and the PIN screen while
 * its question about biometry keeps the wallet open in Rust before the phase
 * turns `unlocked`. Both call this hook, so the timer and the background
 * check exist once, here. Touches anywhere in the app count as activity: the
 * shell's root view reports them through {@link noteUserInteraction}.
 *
 * `lock` and `active` are read when a check fires, not when it was
 * scheduled; `lock` re-checks whatever its owner needs before acting.
 */

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useSettingsStore } from '../stores/settingsStore';

let lastInteractionAt = Date.now();

/** Restart the inactivity countdown — any touch in the app. */
export function noteUserInteraction(): void {
  lastInteractionAt = Date.now();
}

export function useAutoLock(active: boolean, lock: () => void): void {
  const lockTimeoutSec = useSettingsStore((s) => s.lockTimeoutSec);
  const activeRef = useRef(active);
  const lockRef = useRef(lock);
  useEffect(() => {
    activeRef.current = active;
    lockRef.current = lock;
  });

  // Background: remember when the app left while active; on the return,
  // lock if the timeout passed in between.
  const backgroundedAt = useRef<number | null>(null);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        if (activeRef.current) backgroundedAt.current = Date.now();
        return;
      }
      if (nextState !== 'active') return;

      const since = backgroundedAt.current;
      backgroundedAt.current = null;
      if (since === null) return;

      const timeoutSec = useSettingsStore.getState().lockTimeoutSec;
      if (timeoutSec === 0) return; // Never lock
      if (Date.now() - since < timeoutSec * 1000) return;
      if (activeRef.current) lockRef.current();
    });
    return () => subscription.remove();
  }, []);

  // Foreground inactivity. A 1-second interval is cheap and accurate enough
  // for timeouts of 30 s and more.
  useEffect(() => {
    if (!active || lockTimeoutSec === 0) return;

    // Count from the moment the owner became active, so that an unlock that
    // never touched the view tree (biometry) does not lock at once.
    noteUserInteraction();

    const interval = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      if (!activeRef.current) return;

      const elapsed = Math.max(0, Date.now() - lastInteractionAt);
      if (elapsed < lockTimeoutSec * 1000) return;

      // Restart the countdown so a lock that did not take (the owner is
      // still active) is not retried every second.
      noteUserInteraction();
      lockRef.current();
    }, 1000);

    return () => clearInterval(interval);
  }, [active, lockTimeoutSec]);
}
