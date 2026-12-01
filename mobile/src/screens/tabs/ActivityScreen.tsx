/**
 * ActivityScreen — Phase 5 M4.
 *
 * Real transaction history. Replaces the Phase 3 M3 placeholder.
 * Merges confirmed entries from `getTransactionHistory()` with locally
 * cached pending entries (pendingTxCache) so a just-broadcast tx is
 * visible immediately as Pending, before the explorer API catches up
 * (typically 30 s – 2 min).
 *
 *   ┌─────────────────────────────────────────────────────────┐
 *   │  Activity                                               │
 *   │  ┌───┐ Sent              -0.12 ETH   [Pending]          │
 *   │  └───┘ to 0x6f7c…f742    just broadcast                 │
 *   │  ┌───┐ Received          +0.01 ETH                      │
 *   │  └───┘ from 0xa1b2…c0d1  2h ago                         │
 *   └─────────────────────────────────────────────────────────┘
 *
 * Render-state table (`phase` is store state, `refreshing` is local
 * UI state for pull-to-refresh):
 *
 *   phase=='idle'                     → Spinner (cold-start)
 *   phase=='loading' && entries==0    → Spinner (first fetch)
 *   phase=='loading' && entries>0     → FlatList (preserve prior rows)
 *   phase=='loaded'  && entries==0    → ListEmpty (chain-aware copy)
 *   phase=='loaded'  && entries>0     → FlatList
 *   phase=='error'                    → message + Retry
 *
 * Direction and pending state (PR-3): the bridge record carries
 * `direction` (`sent` / `received` / `self`) and `status`
 * (`pending` / `confirmed` / `failed`) computed Rust-side from the
 * journal / explorer row; `TransactionRow` reads both from the entry.
 *
 * `activityStore` holds every chain's history. This screen keeps its own
 * chain chips: it shows only the entries of `executionChainId`, and polls
 * only while one of those is pending and the screen has focus. A tick is
 * skipped while a fetch is still in flight, so a slow explorer response
 * is never aborted by the next tick.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';
import type { TransactionHistoryEntry } from 'react-native-rustok-bridge';
import { Button } from '../../components/Button';
import { Spinner } from '../../components/Spinner';
import { toast } from '../../components/Toast';
import { TransactionRow } from '../../components/TransactionRow';
import { chainName, CHAIN_NAMES, txUrl } from '../../lib/chainExplorer';
import { useActivityStore } from '../../stores/activityStore';
import { useNetworkStore } from '../../stores/networkStore';
import { useWalletStore } from '../../stores/walletStore';

const PENDING_POLL_INTERVAL_MS = 5_000;

function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const { phase, entries, error, fetch } = useActivityStore(
    useShallow((s) => ({
      phase: s.phase,
      entries: s.entries,
      error: s.error,
      fetch: s.fetch,
    })),
  );
  const executionChainId = useNetworkStore((s) => s.executionChainId);
  const setExecutionChainId = useNetworkStore((s) => s.setExecutionChainId);
  const chainEntries = useMemo(
    () => entries.filter((e) => e.chainId === executionChainId),
    [entries, executionChainId],
  );
  const [refreshing, setRefreshing] = useState(false);
  const isFocused = useIsFocused();

  useFocusEffect(
    useCallback(() => {
      fetch().catch(() => undefined);
      return () => {
        // Tab swap mid-fetch: abort the RPC. Identity guard in
        // activityStore.fetch prevents the AbortError from stomping
        // a fresh fetch started by the next focus.
        useActivityStore.getState().inFlight?.abort();
      };
    }, [fetch]),
  );

  // Auto-poll while any visible operation is still pending so newly mined
  // blocks flip "Pending" -> confirmed without requiring manual pull-to-refresh.
  const hasPending = chainEntries.some((e) => e.status === 'pending');
  const hadPendingRef = useRef(false);
  useEffect(() => {
    if (hadPendingRef.current && !hasPending) {
      useWalletStore
        .getState()
        .refresh()
        .catch(() => undefined);
    }
    hadPendingRef.current = hasPending;

    if (!hasPending || !isFocused) {
      return undefined;
    }
    const timer = setInterval(() => {
      if (useActivityStore.getState().inFlight !== undefined) return;
      fetch().catch(() => undefined);
    }, PENDING_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [hasPending, isFocused, fetch]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetch();
    } finally {
      setRefreshing(false);
    }
  }, [fetch]);

  const handleChipPress = useCallback((id: bigint) => {
    if (id === executionChainId) return;
    setExecutionChainId(id);
    // Refresh activity list for the new chain.
    fetch().catch(() => undefined);
  }, [executionChainId, setExecutionChainId, fetch]);

  const handleRowPress = useCallback((entry: TransactionHistoryEntry) => {
    const url = txUrl(entry.chainId, entry.txHash);
    if (url === null) {
      toast.error('No explorer available for this chain');
      return;
    }
    Linking.openURL(url).catch(() => toast.error('Could not open explorer'));
  }, []);

  const showFirstSpinner =
    phase === 'idle' || (phase === 'loading' && chainEntries.length === 0);

  if (showFirstSpinner) {
    return (
      <View
        accessibilityLabel="Activity loading"
        className="flex-1 bg-canvas items-center justify-center"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <Spinner size="md" />
      </View>
    );
  }

  if (phase === 'error') {
    return (
      <View
        accessibilityLabel="Activity error"
        className="flex-1 bg-canvas items-center justify-center px-6"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <Text className="text-ink-primary text-base text-center mb-4">
          {error ?? 'Could not load transactions'}
        </Text>
        <Button
          onPress={() => {
            fetch().catch(() => undefined);
          }}
          variant="secondary"
          size="sm"
          accessibilityLabel="Retry loading transactions"
        >
          Retry
        </Button>
      </View>
    );
  }

  const chainDisplay = chainName(executionChainId) ?? 'this network';

  // Header + chain pills render regardless of whether the selected chain
  // has history — otherwise landing on an empty chain removes the only
  // way to switch chains from this screen (no pills = no way back).
  return (
    <View
      className="flex-1 bg-canvas"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <Text className="text-ink-primary text-2xl font-bold px-6 pt-4 pb-2">
        Activity
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="h-10 grow-0"
        contentContainerClassName="items-start px-6 pb-3"
      >
        {Array.from(CHAIN_NAMES.entries()).map(([id, name]) => {
          const active = id === executionChainId;
          return (
            <Pressable
              key={id.toString()}
              onPress={() => handleChipPress(id)}
              accessibilityLabel={`Filter by ${name}`}
              className={`rounded-full px-3 py-1 border mr-2 ${
                active
                  ? 'bg-ink-primary border-ink-primary'
                  : 'bg-canvas border-ink-muted'
              }`}
            >
              <Text
                className={`text-xs font-medium ${
                  active ? 'text-canvas' : 'text-ink-primary'
                }`}
              >
                {name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {chainEntries.length === 0 ? (
        <View
          accessibilityLabel="Activity empty"
          className="flex-1 items-center justify-center px-6"
        >
          <Text className="text-ink-primary text-base font-semibold mb-2">
            No transactions yet
          </Text>
          <Text className="text-ink-muted text-sm text-center">
            Your sent and received transactions on {chainDisplay} will appear here
          </Text>
        </View>
      ) : (
        <FlatList
          className="flex-1"
          data={chainEntries}
          keyExtractor={(e) => e.txHash}
          renderItem={({ item }) => (
            <TransactionRow entry={item} onPress={() => handleRowPress(item)} />
          )}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
          }
        />
      )}
    </View>
  );
}

export default ActivityScreen;
