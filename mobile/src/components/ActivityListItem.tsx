/**
 * ActivityListItem — rows of a transaction history list, shared by the
 * `Activity` segment of `WalletScreen` and `RecentActivityScreen`.
 *
 * `activityItems()` turns the store's load state and the visible entries
 * into list items: an error line with Retry, a spinner while nothing has
 * loaded, the empty state, then the entries under their Today / Yesterday /
 * Earlier headers. `ActivityListItem` renders one of them; a transaction
 * row opens that transaction in its chain's explorer.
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
import type { ActivityPhase } from '../stores/activityStore';

export type ActivityItem =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'tx'; key: string; entry: TransactionHistoryEntry }
  | { kind: 'activity_loading'; key: string }
  | { kind: 'activity_empty'; key: string }
  | { kind: 'activity_error'; key: string; message: string };

/**
 * List items for the history: the load state, then the first `limit`
 * visible entries (all of them when omitted) under their day headers.
 */
export function activityItems(
  phase: ActivityPhase,
  error: string | undefined,
  visible: readonly TransactionHistoryEntry[],
  now: Date,
  limit?: number,
): ActivityItem[] {
  const items: ActivityItem[] = [];
  if (phase === 'error') {
    items.push({
      kind: 'activity_error',
      key: 'activity-error',
      message: error ?? 'Could not load transactions',
    });
  }
  if (visible.length === 0) {
    if (phase === 'idle' || phase === 'loading') {
      items.push({ kind: 'activity_loading', key: 'activity-loading' });
    } else if (phase === 'loaded') {
      items.push({ kind: 'activity_empty', key: 'activity-empty' });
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
          <Text className="text-center text-sm text-ink-2">
            No transactions on this network.
          </Text>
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
