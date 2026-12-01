/**
 * WalletScreen — wallet home for the unlocked phase.
 *
 * One root `FlatList`. Its header stacks the recovery `HomeBanner`, the
 * `AccountPill` + `NetworkFilterPill` capsules (the latter opens
 * `NetworkFilterSheet`), `HeroBalance` (amount, partial-refresh retry,
 * mainnet distribution bar and legend filter buttons) and the
 * `[Send] [Receive]` row. Its items are the `Assets` list built by
 * `assetSections()`: funded chains, "Couldn't refresh" rows, zero chains
 * (under "Zero balances (N)" or flat) and the hatched testnet section.
 *
 * `portfolioFilter` narrows the list and the hero amount to one chain; it
 * never changes the chain a send goes out on. Tapping a healthy asset row
 * does: it sets `executionChainId` and opens `Send` on that chain.
 *
 * Pull-to-refresh calls `walletStore.refresh()` only, which keeps the
 * shown balance while it reloads. This screen never reads transaction
 * history: neither opening it nor refreshing it calls the explorer.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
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
import { usePalette } from '../../hooks/usePalette';
import { useWallet } from '../../hooks/useWallet';
import { getChainByKey, visibleChains, type ChainKey } from '../../lib/chains';
import {
  assetSections,
  distribution,
  toggledPortfolioFilter,
  type AssetRow as AssetRowModel,
  type AssetSections,
} from '../../lib/portfolio';
import { useNetworkStore, type PortfolioFilter } from '../../stores/networkStore';
import type { UnlockedParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<UnlockedParamList>;

type ListItem =
  | { kind: 'asset'; key: string; row: AssetRowModel; hatched: boolean }
  | { kind: 'zero_toggle'; key: string; count: number; open: boolean }
  | { kind: 'testnet_header'; key: string };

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
  const navigation = useNavigation<Nav>();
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
  const items = useMemo(
    () => (sections === undefined ? [] : listItems(sections, zeroOpen)),
    [sections, zeroOpen],
  );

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
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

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
      }
    },
    [openSend, p],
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
        <View className="flex-1">
          <Button variant="secondary" size="lg" onPress={() => navigation.navigate('Receive')}>
            Receive
          </Button>
        </View>
      </View>
      <View className="mt-3 border-b border-line" />
    </View>
  );

  return (
    <View className="flex-1 bg-canvas">
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ListHeaderComponent={header}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 32,
        }}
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
