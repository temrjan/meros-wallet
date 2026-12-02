/**
 * ActivityListItem — rows of a transaction history list, shared by the
 * `Activity` segment of `WalletScreen` and `RecentActivityScreen`.
 *
 * `activityItems()` turns the store's load state and the visible entries
 * into list items: an error line with Retry, a line naming the chains
 * whose history did not load, a spinner while nothing has loaded, the
 * empty state, then the entries under their Today / Yesterday / Earlier
 * headers. A chain whose history did not load is never presented as a
 * chain without transactions. `ActivityListItem` renders one item; a
 * transaction row opens that transaction in its chain's explorer.
 */

import React from 'react';
import { Linking, Text, View } from 'react-native';
import type { TransactionHistoryEntry } from 'react-native-rustok-bridge';
import { Button } from './Button';
import { Spinner } from './Spinner';
import { toast } from './Toast';
import { TransactionRow } from './TransactionRow';
import { txUrl } from '../lib/chainExplorer';
import { groupByDay } from '../lib/dayGroups';
import { historyFailureText, type HistoryFailures } from '../lib/historyErrors';
import type { ActivityPhase } from '../stores/activityStore';

export type ActivityItem =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'tx'; key: string; entry: TransactionHistoryEntry }
  | { kind: 'activity_loading'; key: string }
  | { kind: 'activity_empty'; key: string; message: string }
  | { kind: 'activity_error'; key: string; message: string }
  | { kind: 'history_failed'; key: string; message: string };

export interface ActivityItemsInput {
  phase: ActivityPhase;
  error: string | undefined;
  /** Entries that pass `showTestnets` and the portfolio filter. */
  visible: readonly TransactionHistoryEntry[];
  /** Shown chains whose history did not load (`historyFailures()`). */
  failures: HistoryFailures;
  /** `true` when the portfolio filter selects one chain. */
  singleChain: boolean;
  now: Date;
  /** Keep only the first `limit` entries; all when omitted. */
  limit?: number;
}

function emptyMessage(singleChain: boolean, someFailed: boolean): string {
  if (singleChain) return 'No transactions on this network.';
  return someFailed ? 'No transactions on the other networks.' : 'No transactions yet.';
}

/**
 * List items for the history: the load state, the history failures, then
 * the visible entries under their day headers.
 */
export function activityItems({
  phase,
  error,
  visible,
  failures,
  singleChain,
  now,
  limit,
}: ActivityItemsInput): ActivityItem[] {
  const items: ActivityItem[] = [];
  if (phase === 'error') {
    items.push({
      kind: 'activity_error',
      key: 'activity-error',
      message: error ?? 'Could not load transactions',
    });
  }
  const failureText = historyFailureText(failures);
  if (failureText !== undefined) {
    items.push({ kind: 'history_failed', key: 'history-failed', message: failureText });
  }
  if (visible.length === 0) {
    if (phase === 'idle' || phase === 'loading') {
      items.push({ kind: 'activity_loading', key: 'activity-loading' });
    } else if (phase === 'loaded') {
      // The filtered chain's history did not load, or an error names no
      // chain and so may be about it: the failure line says so, and "no
      // transactions on this network" would claim more than is known.
      const filteredChainFailed =
        singleChain && (failures.chains.length > 0 || failures.unknown);
      if (!filteredChainFailed) {
        items.push({
          kind: 'activity_empty',
          key: 'activity-empty',
          message: emptyMessage(singleChain, failureText !== undefined),
        });
      }
    }
    return items;
  }
  for (const group of groupByDay(visible, now, limit)) {
    items.push({ kind: 'day', key: `day-${group.label}`, label: group.label });
    for (const entry of group.entries) {
      items.push({
        kind: 'tx',
        key: `${entry.chainId.toString()}:${entry.txHash}`,
        entry,
      });
    }
  }
  return items;
}

function openInExplorer(entry: TransactionHistoryEntry): void {
  const url = txUrl(entry.chainId, entry.txHash);
  if (url === null) {
    toast.error('No explorer available for this chain');
    return;
  }
  Linking.openURL(url).catch(() => toast.error('Could not open explorer'));
}

interface ActivityListItemProps {
  item: ActivityItem;
  /** Called by the error line's Retry button. */
  onRetry: () => void;
}

export function ActivityListItem({ item, onRetry }: ActivityListItemProps) {
  switch (item.kind) {
    case 'day':
      return (
        <View className="px-5 pb-1 pt-3.5">
          <Text className="font-mono text-[10.5px] font-semibold uppercase tracking-widest text-ink-3">
            {item.label}
          </Text>
        </View>
      );
    case 'tx':
      return <TransactionRow entry={item.entry} onPress={() => openInExplorer(item.entry)} />;
    case 'activity_loading':
      return (
        <View accessibilityLabel="Activity loading" className="items-center py-8">
          <Spinner size="md" />
        </View>
      );
    case 'activity_empty':
      return (
        <View accessibilityLabel="Activity empty" className="items-center px-7 py-8">
          <Text className="mb-1.5 font-serif text-[22px] text-ink-primary">
            Nothing here yet
          </Text>
          <Text className="text-center text-sm text-ink-2">{item.message}</Text>
        </View>
      );
    case 'history_failed':
      return (
        <View accessibilityLabel="History failed" className="flex-row px-5 pb-1 pt-3">
          <Text className="text-xs font-semibold text-semantic-warn">{item.message}</Text>
        </View>
      );
    case 'activity_error':
      return (
        <View accessibilityLabel="Activity error" className="items-center px-6 py-6">
          <Text className="mb-3 text-center text-sm text-ink-primary">{item.message}</Text>
          <Button
            onPress={onRetry}
            variant="secondary"
            size="sm"
            accessibilityLabel="Retry loading transactions"
          >
            Retry
          </Button>
        </View>
      );
  }
}
