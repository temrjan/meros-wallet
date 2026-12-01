/**
 * RecentActivityScreen — the full recent history, opened from the wallet's
 * Activity segment ("Recent activity").
 *
 * - A single-row, horizontally scrolling filter: `All` and every visible
 *   chain. Chip widths are cut from the screen width so that three and a
 *   half chips fit: when the row overflows, the last visible chip is half
 *   clipped, which shows that the row scrolls. A chip sets the shared
 *   `portfolioFilter`, the same filter the wallet home shows; it never
 *   queries Rust again.
 * - Every stored entry that passes the filter, grouped Today / Yesterday /
 *   Earlier (Rust keeps up to 20 per chain).
 * - A footer that is always shown: the 20-per-network note and "Older
 *   transactions — view in explorer". With a single-chain filter it opens
 *   that chain's address page; with `All` it opens the "Open explorer for"
 *   sheet, whose rows open the picked chain's address page.
 *
 * Requests: `activityStore.fetch()` once when the screen opens and on
 * pull-to-refresh; while an entry is pending, the history is re-fetched
 * every 5 s, only while this screen has focus and no fetch is in flight.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExternalLink } from 'lucide-react-native';
import { ChainLogo } from '../../components/ChainLogo';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { toast } from '../../components/Toast';
import { ActivityListItem, activityItems } from '../../components/ActivityListItem';
import { usePalette } from '../../hooks/usePalette';
import { usePendingPoll } from '../../hooks/usePendingPoll';
import { useWallet } from '../../hooks/useWallet';
import { olderTransactionsTarget } from '../../lib/chainExplorer';
import { getChainByKey, visibleChains } from '../../lib/chains';
import { historyFailures } from '../../lib/historyErrors';
import { useActivityStore, useVisibleActivity } from '../../stores/activityStore';
import { useNetworkStore, type PortfolioFilter } from '../../stores/networkStore';
import type { UnlockedParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<UnlockedParamList, 'RecentActivity'>;

/** Left padding of the filter row (`pl-4`); chip gap. */
const ROW_PADDING = 16;
const CHIP_GAP = 8;
/** Chips that fit the row width: the half shows that the row scrolls. */
const VISIBLE_CHIPS = 3.5;

function openUrl(url: string): void {
  Linking.openURL(url).catch(() => toast.error('Could not open explorer'));
}

function RecentActivityScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const isFocused = useIsFocused();
  const p = usePalette();
  const { width } = useWindowDimensions();
  const { address } = useWallet();
  const portfolioFilter = useNetworkStore((s) => s.portfolioFilter);
  const showTestnets = useNetworkStore((s) => s.showTestnets);
  const setPortfolioFilter = useNetworkStore((s) => s.setPortfolioFilter);
  const phase = useActivityStore((s) => s.phase);
  const error = useActivityStore((s) => s.error);
  const historyErrors = useActivityStore((s) => s.errors);
  const fetchActivity = useActivityStore((s) => s.fetch);
  const visible = useVisibleActivity();

  const [refreshing, setRefreshing] = useState(false);
  const [chooserOpen, setChooserOpen] = useState(false);

  const loadActivity = useCallback(() => {
    fetchActivity().catch(() => undefined);
  }, [fetchActivity]);

  // Opening the screen loads the history once.
  useEffect(() => {
    loadActivity();
  }, [loadActivity]);

  usePendingPoll(isFocused);

  const items = useMemo(
    () =>
      activityItems({
        phase,
        error,
        visible,
        failures: historyFailures(historyErrors, showTestnets, portfolioFilter),
        singleChain: getChainByKey(portfolioFilter) !== undefined,
        now: new Date(),
      }),
    [phase, error, visible, historyErrors, showTestnets, portfolioFilter],
  );
  const chains = visibleChains(showTestnets);
  const chipWidth = (width - ROW_PADDING) / VISIBLE_CHIPS - CHIP_GAP;

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchActivity();
    } finally {
      setRefreshing(false);
    }
  }, [fetchActivity]);

  const handleOlder = useCallback(() => {
    if (address === undefined) return;
    const target = olderTransactionsTarget(portfolioFilter, address);
    if (target.kind === 'url') {
      openUrl(target.url);
    } else {
      setChooserOpen(true);
    }
  }, [address, portfolioFilter]);

  const handleChooseChain = useCallback(
    (filter: PortfolioFilter) => {
      if (address === undefined) return;
      const target = olderTransactionsTarget(filter, address);
      if (target.kind === 'url') openUrl(target.url);
      setChooserOpen(false);
    },
    [address],
  );

  const chip = (filter: PortfolioFilter, label: string, logo?: React.ReactNode) => {
    const active = portfolioFilter === filter;
    return (
      <Pressable
        key={filter}
        accessibilityRole="button"
        accessibilityLabel={`Filter: ${label}`}
        accessibilityState={{ selected: active }}
        onPress={() => setPortfolioFilter(filter)}
        className={`h-[30px] flex-row items-center justify-center rounded-rw-pill border px-2 ${
          active ? 'border-ink bg-ink' : 'border-line bg-surface'
        }`}
        style={{ width: chipWidth, marginRight: CHIP_GAP }}
      >
        {logo}
        <Text
          numberOfLines={1}
          className={`shrink text-[12.5px] font-semibold ${
            active ? 'text-paper' : 'text-ink-primary'
          }`}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const filterRow = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel="Network filters"
      // `pl-4` is ROW_PADDING.
      contentContainerClassName="py-2 pl-4"
    >
      {chip('all', 'All')}
      {chains.map((c) =>
        chip(
          c.key,
          c.name,
          <View className="mr-1.5">
            <ChainLogo chainId={c.chainId} testnet={c.testnet} name={c.name} size={20} />
          </View>,
        ),
      )}
    </ScrollView>
  );

  const footer = (
    <View className="px-5 pb-6 pt-[18px]">
      <Text className="mb-2.5 text-[12.5px] text-ink-3">
        Showing up to 20 recent transactions per network.
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Older transactions — view in explorer"
        accessibilityState={{ disabled: address === undefined }}
        disabled={address === undefined}
        onPress={handleOlder}
        className="h-11 flex-row items-center justify-center rounded-rw-md border-[1.5px] border-ink"
      >
        <Text className="mr-2 text-sm font-semibold text-ink-primary">
          Older transactions — view in explorer
        </Text>
        <ExternalLink color={p.ink.primary} size={16} />
      </Pressable>
    </View>
  );

  return (
    <View className="flex-1 bg-canvas">
      <PageHeader title="Recent activity" onBack={() => navigation.goBack()} />
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => <ActivityListItem item={item} onRetry={loadActivity} />}
        ListHeaderComponent={filterRow}
        ListFooterComponent={footer}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
      />
      <Modal isOpen={chooserOpen} onClose={() => setChooserOpen(false)} snapPoints={['60%']}>
        <Text className="mx-1 mb-3 font-serif-medium text-2xl text-ink-primary">
          Open explorer for
        </Text>
        {chains.map((c) => (
          <Pressable
            key={c.key}
            accessibilityRole="link"
            accessibilityLabel={`Open ${c.name} explorer`}
            onPress={() => handleChooseChain(c.key)}
            className="flex-row items-center px-1 py-2.5"
          >
            <ChainLogo chainId={c.chainId} testnet={c.testnet} name={c.name} size={34} />
            <Text className="ml-3 flex-1 text-[15px] font-semibold text-ink-primary">
              {c.name}
            </Text>
            <ExternalLink color={p.ink.muted} size={17} />
          </Pressable>
        ))}
      </Modal>
    </View>
  );
}

export default RecentActivityScreen;
