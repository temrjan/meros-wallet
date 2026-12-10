/**
 * WalletScreen — wallet home for the unlocked phase.
 *
 * One root `FlatList`. Its header stacks the recovery `HomeBanner`, the
 * `AccountPill` + `NetworkFilterPill` capsules (the latter opens
 * `NetworkFilterSheet`), `HeroBalance` (amount, partial-refresh retry,
 * mainnet distribution bar and legend filter buttons) and the
 * `[Send] [Receive] [Scan]` row, and ends with the `Assets | Activity` tabs. The
 * list items follow the open segment:
 * - `Assets` (default): the list built by `assetSections()` — funded
 *   chains, "Couldn't refresh" rows, zero chains (under "Zero balances (N)"
 *   or flat) and the hatched testnet section;
 * - `Activity`: up to six history entries grouped Today / Yesterday /
 *   Earlier, filtered by `portfolioFilter` and `showTestnets` when read,
 *   and a "Recent activity" link to the full history screen.
 *
 * `portfolioFilter` narrows the list and the hero amount to one chain; it
 * never changes the chain a send goes out on. Tapping a healthy asset row
 * does: it sets `executionChainId` and opens `Send` on that chain.
 *
 * History is loaded lazily. `activityStore.fetch()` runs only when the
 * user switches to `Activity`, on pull-to-refresh while `Activity` is open
 * (together with `walletStore.refresh()`), and when a finished send lands
 * here with `{ segment: 'activity' }`. On `Assets`, opening the screen and
 * pull-to-refresh call `walletStore.refresh()` only, so the explorer is
 * never queried.
 *
 * A send returns to this same mounted screen (`ConfirmSendScreen` pops
 * back to the existing `Tabs` route). Every landing hands over a new
 * params object, and the screen acts on each object once, compared by
 * identity, so a second send with the same `segment` value opens the
 * segment and loads the history again. The parameter is not cleared with
 * `setParams`: the parent `Tabs` route still holds the nested params, and
 * the tab navigator applies them to `Wallet` again.
 *
 * While any stored entry is pending, the history is re-fetched every 5 s,
 * but only while this screen has focus and `Activity` is open; a tick is
 * skipped while a fetch is still in flight. When the last pending entry
 * settles, the balance is refreshed — by this screen only, once per
 * settling; no other screen refreshes the balance for it.
 *
 * The screen sits under the floating dock, so its list ends with the dock
 * clearance (`useDockClearance()`).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useIsFocused,
  useNavigation,
  useRoute,
  type CompositeNavigationProp,
  type RouteProp,
} from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import {
  AccountPill,
  AssetRow,
  Button,
  HeroBalance,
  HomeBanner,
  NetworkFilterPill,
  NetworkFilterSheet,
} from '../../components';
import {
  ActivityListItem,
  activityItems,
  type ActivityItem,
} from '../../components/ActivityListItem';
import { ScanIcon } from '../../components/ScanIcon';
import { useHasPendingActivity, usePendingPoll } from '../../hooks/usePendingPoll';
import { usePalette } from '../../hooks/usePalette';
import { useWallet } from '../../hooks/useWallet';
import { getChainByKey, visibleChains, type ChainKey } from '../../lib/chains';
import { ACTIVITY_PREVIEW_LIMIT } from '../../lib/dayGroups';
import { historyFailures } from '../../lib/historyErrors';
import {
  assetSections,
  distribution,
  toggledPortfolioFilter,
  type AssetRow as AssetRowModel,
  type AssetSections,
} from '../../lib/portfolio';
import { useActivityStore, useVisibleActivity } from '../../stores/activityStore';
import { useNetworkStore, type PortfolioFilter } from '../../stores/networkStore';
import { useDockClearance } from '../../navigation/dockLayout';
import type { TabsParamList, UnlockedParamList } from '../../navigation/types';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<TabsParamList, 'Wallet'>,
  NativeStackNavigationProp<UnlockedParamList>
>;
type WalletRoute = RouteProp<TabsParamList, 'Wallet'>;
type Segment = 'assets' | 'activity';

type ListItem =
  | { kind: 'asset'; key: string; row: AssetRowModel; hatched: boolean }
  | { kind: 'zero_toggle'; key: string; count: number; open: boolean }
  | { kind: 'testnet_header'; key: string }
  | { kind: 'recent_link'; key: string }
  | ActivityItem;

function assetItem(row: AssetRowModel, hatched: boolean): ListItem {
  return { kind: 'asset', key: row.chain.key, row, hatched };
}

/** The `Assets` list in display order. */
function listItems(sections: AssetSections, zeroOpen: boolean): ListItem[] {
  const items: ListItem[] = [
    ...sections.funded.map((r) => assetItem(r, false)),
    ...sections.failed.map((r) => assetItem(r, false)),
  ];
  if (sections.zero.length > 0) {
    if (sections.collapseZero) {
      items.push({
        kind: 'zero_toggle',
        key: 'zero-toggle',
        count: sections.zero.length,
        open: zeroOpen,
      });
      if (zeroOpen) items.push(...sections.zero.map((r) => assetItem(r, false)));
    } else {
      items.push(...sections.zero.map((r) => assetItem(r, false)));
    }
  }
  if (sections.testnets.length > 0) {
    items.push({ kind: 'testnet_header', key: 'testnet-header' });
    items.push(...sections.testnets.map((r) => assetItem(r, true)));
  }
  return items;
}

/** The hero amount: the mainnet total, or the filtered chain's balance. */
function heroAmount(
  sections: AssetSections | undefined,
  totalWei: string | undefined,
  filtered: boolean,
): bigint | null {
  if (sections === undefined || totalWei === undefined) return null;
  if (!filtered) {
    try {
      return BigInt(totalWei);
    } catch {
      return null;
    }
  }
  const row = [
    ...sections.funded,
    ...sections.failed,
    ...sections.zero,
    ...sections.testnets,
  ][0];
  return row === undefined || row.kind === 'failed' ? null : row.balanceWei;
}

function WalletScreen() {
  const insets = useSafeAreaInsets();
  const dockClearance = useDockClearance();
  const navigation = useNavigation<Nav>();
  const route = useRoute<WalletRoute>();
  const isFocused = useIsFocused();
  const p = usePalette();
  const { address, balance, error, refresh } = useWallet();
  const portfolioFilter = useNetworkStore((s) => s.portfolioFilter);
  const showTestnets = useNetworkStore((s) => s.showTestnets);
  const setPortfolioFilter = useNetworkStore((s) => s.setPortfolioFilter);
  const setShowTestnets = useNetworkStore((s) => s.setShowTestnets);
  const setExecutionChainId = useNetworkStore((s) => s.setExecutionChainId);

  const [refreshing, setRefreshing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [zeroOpen, setZeroOpen] = useState(false);
  const [segment, setSegment] = useState<Segment>('assets');

  const activityPhase = useActivityStore((s) => s.phase);
  const activityError = useActivityStore((s) => s.error);
  const historyErrors = useActivityStore((s) => s.errors);
  const fetchActivity = useActivityStore((s) => s.fetch);
  const hasPending = useHasPendingActivity();
  const visibleActivity = useVisibleActivity();

  const sections = useMemo(
    () =>
      balance === undefined
        ? undefined
        : assetSections(balance, showTestnets, portfolioFilter),
    [balance, showTestnets, portfolioFilter],
  );
  const segments = useMemo(
    () => (balance === undefined ? [] : distribution(balance, portfolioFilter)),
    [balance, portfolioFilter],
  );
  const assetsItems = useMemo(
    () => (sections === undefined ? [] : listItems(sections, zeroOpen)),
    [sections, zeroOpen],
  );
  const historyItems = useMemo<ListItem[]>(
    () => [
      ...activityItems({
        phase: activityPhase,
        error: activityError,
        visible: visibleActivity,
        failures: historyFailures(historyErrors, showTestnets, portfolioFilter),
        singleChain: getChainByKey(portfolioFilter) !== undefined,
        now: new Date(),
        limit: ACTIVITY_PREVIEW_LIMIT,
      }),
      { kind: 'recent_link', key: 'recent-link' },
    ],
    [activityPhase, activityError, visibleActivity, historyErrors, showTestnets, portfolioFilter],
  );
  const items = segment === 'assets' ? assetsItems : historyItems;

  const loadActivity = useCallback(() => {
    fetchActivity().catch(() => undefined);
  }, [fetchActivity]);

  const showSegment = useCallback(
    (next: Segment) => {
      if (next === segment) return;
      setSegment(next);
      if (next === 'activity') loadActivity();
    },
    [segment, loadActivity],
  );

  // A finished send lands here with `{ segment: 'activity' }`. Each landing
  // is a new params object; it is acted on once.
  const landing = route.params;
  const handledLanding = useRef<typeof landing>(undefined);
  useEffect(() => {
    if (landing?.segment === undefined || landing === handledLanding.current) return;
    handledLanding.current = landing;
    setSegment(landing.segment);
    if (landing.segment === 'activity') loadActivity();
  }, [landing, loadActivity]);

  // Pending poll: only with focus and only on `Activity`.
  usePendingPoll(isFocused && segment === 'activity');

  // The last pending entry settled: its amount has left or reached a chain.
  const hadPending = useRef(hasPending);
  useEffect(() => {
    if (hadPending.current && !hasPending) {
      refresh().catch(() => undefined);
    }
    hadPending.current = hasPending;
  }, [hasPending, refresh]);

  const filteredChain =
    portfolioFilter === 'all' ? undefined : getChainByKey(portfolioFilter);
  // Every visible chain whose RPC failed, whatever the filter shows: the
  // retry line is about the data the wallet holds, not the current view.
  const failedChains = useMemo(() => {
    const failed = new Set(balance?.failedChainIds ?? []);
    return visibleChains(showTestnets).filter((c) => failed.has(c.chainId));
  }, [balance, showTestnets]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (segment === 'activity') {
        await Promise.all([refresh(), fetchActivity()]);
      } else {
        await refresh();
      }
    } finally {
      setRefreshing(false);
    }
  }, [refresh, fetchActivity, segment]);

  const handleRetry = useCallback(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  const handleLegendPress = useCallback(
    (key: ChainKey) => {
      setPortfolioFilter(toggledPortfolioFilter(portfolioFilter, key));
    },
    [portfolioFilter, setPortfolioFilter],
  );

  const handleSelectFilter = useCallback(
    (filter: PortfolioFilter) => {
      setPortfolioFilter(filter);
      setSheetOpen(false);
    },
    [setPortfolioFilter],
  );

  const openSend = useCallback(
    (row: AssetRowModel) => {
      // A failed chain has no fresh balance or nonce: never sign on it.
      if (row.kind === 'failed') return;
      setExecutionChainId(row.chain.chainId);
      navigation.navigate('Send', { chainId: row.chain.chainId.toString() });
    },
    [navigation, setExecutionChainId],
  );

  const renderItem = useCallback(
    ({ item }: { item: ListItem }) => {
      switch (item.kind) {
        case 'asset':
          return (
            <AssetRow
              row={item.row}
              hatched={item.hatched}
              onPress={() => openSend(item.row)}
            />
          );
        case 'zero_toggle':
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Zero balances (${item.count})`}
              accessibilityState={{ expanded: item.open }}
              onPress={() => setZeroOpen((open) => !open)}
              className="flex-row items-center justify-between border-b border-line px-5 py-3.5"
            >
              <Text className="text-[13.5px] font-semibold text-ink-2">
                {`Zero balances (${item.count})`}
              </Text>
              {item.open ? (
                <ChevronDown color={p.ink.muted} size={16} />
              ) : (
                <ChevronRight color={p.ink.muted} size={16} />
              )}
            </Pressable>
          );
        case 'testnet_header':
          return (
            <View className="px-5 pb-2 pt-3.5">
              <Text className="font-mono text-[10.5px] font-semibold uppercase tracking-widest text-ink-3">
                Testnets · not counted in total
              </Text>
            </View>
          );
        case 'recent_link':
          return (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Recent activity"
              onPress={() => navigation.navigate('RecentActivity')}
              className="flex-row items-center justify-between px-5 py-4"
            >
              <Text className="text-[15px] font-semibold text-ink-primary">Recent activity</Text>
              <ChevronRight color={p.ink.muted} size={18} />
            </Pressable>
          );
        default:
          return <ActivityListItem item={item} onRetry={loadActivity} />;
      }
    },
    [openSend, loadActivity, navigation, p],
  );

  const header = (
    <View>
      <HomeBanner />
      <View className="flex-row items-center justify-between px-3.5 pt-2">
        <AccountPill address={address} />
        <NetworkFilterPill filter={portfolioFilter} onPress={() => setSheetOpen(true)} />
      </View>
      <HeroBalance
        loaded={balance !== undefined}
        error={error}
        label={
          filteredChain === undefined
            ? 'Total · mainnets only'
            : `${filteredChain.name}${filteredChain.testnet ? ' · testnet' : ''}`
        }
        amountWei={heroAmount(sections, balance?.totalWei, filteredChain !== undefined)}
        failedChains={failedChains}
        segments={segments}
        onRetry={handleRetry}
        onLegendPress={handleLegendPress}
      />
      <View className="flex-row px-5 pb-1 pt-[18px]">
        <View className="mr-2.5 flex-1">
          <Button variant="primary" size="lg" onPress={() => navigation.navigate('Send')}>
            Send
          </Button>
        </View>
        <View className="mr-2.5 flex-1">
          <Button variant="secondary" size="lg" onPress={() => navigation.navigate('Receive')}>
            Receive
          </Button>
        </View>
        <Pressable
          onPress={() => navigation.navigate('Scan', { from: 'wallet' })}
          accessibilityRole="button"
          accessibilityLabel="Scan QR code"
          className="h-[54px] w-[54px] items-center justify-center rounded-rw-lg border-[1.5px] border-ink"
        >
          <ScanIcon color={p.ink.primary} size={24} />
        </Pressable>
      </View>
      <View className="mt-4 flex-row border-b border-line px-5">
        {(['assets', 'activity'] as const).map((value) => {
          const active = segment === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityLabel={value === 'assets' ? 'Assets tab' : 'Activity tab'}
              accessibilityState={{ selected: active }}
              onPress={() => showSegment(value)}
              className={`-mb-px mr-[22px] border-b-2 pb-2.5 ${
                active ? 'border-ink' : 'border-transparent'
              }`}
            >
              <Text
                className={`font-serif-medium text-xl ${
                  active ? 'text-ink-primary' : 'text-ink-3'
                }`}
              >
                {value === 'assets' ? 'Assets' : 'Activity'}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    // The top inset pads the screen, not the list content: rows that scroll
    // up are clipped below the status bar instead of sliding under it.
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top + 8 }}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ListHeaderComponent={header}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        contentContainerStyle={{ paddingBottom: dockClearance }}
      />
      <NetworkFilterSheet
        isOpen={sheetOpen}
        onClose={() => setSheetOpen(false)}
        balance={balance}
        filter={portfolioFilter}
        showTestnets={showTestnets}
        onSelect={handleSelectFilter}
        onShowTestnetsChange={setShowTestnets}
      />
    </View>
  );
}

export default WalletScreen;
