/**
 * TransactionRow — Phase 5 M4.
 *
 * Single row in a transaction history list. Pure presentational — no store
 * coupling. Reads everything from the bridge record:
 *
 * - `direction` (`sent` / `received` / `self`) → icon, label and the
 *   counterparty preposition (`lib/txDirection.ts`);
 * - `status` (`pending` / `confirmed` / `failed`) → spinner icon and a
 *   "Pending" pill, or a struck-through muted amount and a "Failed" badge,
 *   or the relative time;
 * - `chainId` / `chainName` → a corner `ChainLogo` on the direction icon and
 *   the chain name in the subtitle (`"Base · to 0x9f2A…c21E"`).
 *
 * Tapping fires the parent's `onPress` (typically opens the chain explorer
 * for the tx).
 *
 * Icon palette resolution follows the `usePalette` rule (post-PR #27):
 * NativeWind classes drive theme-aware backgrounds/text, but lucide
 * icons take a `color` prop — resolved here via `useThemeStore.mode` +
 * `useColorScheme()` so explicit light/dark overrides win over the OS.
 *
 * `Loader2` was renamed to `LoaderCircle` in `lucide-react-native@^1.14`;
 * the pending variant uses `LoaderCircle` accordingly.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react-native';
import type { TransactionHistoryEntry } from 'react-native-rustok-bridge';
import { getChainById } from '../lib/chains';
import { describeDirection, type TxDirection } from '../lib/txDirection';
import { palette } from '../theme/tokens';
import { useThemeStore } from '../stores/themeStore';
import { ChainLogo } from './ChainLogo';

interface TransactionRowProps {
  entry: TransactionHistoryEntry;
  onPress: () => void;
}

const styles = StyleSheet.create({
  failedAmount: { textDecorationLine: 'line-through' },
});

function shortAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function pickIcon(direction: TxDirection, isPending: boolean): LucideIcon {
  if (isPending) return LoaderCircle;
  switch (direction) {
    case 'sent':
      return ArrowUpRight;
    case 'received':
      return ArrowDownLeft;
    case 'self':
      return Activity;
  }
}

function counterpartyAddress(
  entry: TransactionHistoryEntry,
  direction: TxDirection,
): string {
  return direction === 'sent' ? entry.to : entry.from;
}

export function TransactionRow({ entry, onPress }: TransactionRowProps) {
  // Same resolution as usePalette: explicit user choice wins over OS.
  const storeMode = useThemeStore((s) => s.mode);
  const osScheme = useColorScheme();
  const mode: 'light' | 'dark' =
    storeMode === 'system'
      ? osScheme === 'dark'
        ? 'dark'
        : 'light'
      : storeMode;
  const iconColor = palette[mode].ink.primary;

  const isPending = entry.status === 'pending';
  const isFailed = entry.status === 'failed';
  const { direction, label, preposition } = describeDirection(entry.direction);
  const Icon = pickIcon(direction, isPending);
  const counterparty = shortAddress(counterpartyAddress(entry, direction));
  const subtitle = `${entry.chainName} · ${preposition} ${counterparty}`;

  const head = isPending
    ? `Pending: ${label}`
    : isFailed
      ? `Failed: ${label}`
      : label;
  const time = isPending ? 'just broadcast' : entry.timeAgo;
  const explorer = isPending
    ? 'tap to view on explorer when confirmed'
    : 'tap to view on explorer';
  const a11yLabel = `${head} ${entry.valueFormatted} ${preposition} ${counterparty} on ${entry.chainName}, ${time}, ${explorer}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      onPress={onPress}
      className="flex-row items-center px-6 py-3 active:opacity-70"
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="relative w-10 h-10 mr-3"
      >
        <View className="w-10 h-10 rounded-full bg-surface-alt items-center justify-center">
          <Icon color={iconColor} size={20} />
        </View>
        <View className="absolute -right-1 -bottom-1 rounded-full border-2 border-paper bg-paper">
          <ChainLogo
            chainId={entry.chainId}
            testnet={getChainById(entry.chainId)?.testnet}
            name={entry.chainName}
            size={16}
          />
        </View>
      </View>
      <View className="flex-1">
        <Text className="text-ink-primary text-base font-medium">{label}</Text>
        <Text className="text-ink-muted text-xs mt-0.5">{subtitle}</Text>
      </View>
      <View className="items-end">
        <Text
          className={`text-base font-medium ${
            isPending ? 'text-ink-muted' : isFailed ? 'text-ink-3' : 'text-ink-primary'
          }`}
          style={isFailed ? styles.failedAmount : undefined}
        >
          {entry.valueFormatted}
        </Text>
        {isPending ? (
          <View className="mt-0.5 px-2 py-0.5 rounded-rw-pill bg-semantic-warn/10">
            <Text className="text-semantic-warn text-xs font-medium">
              Pending
            </Text>
          </View>
        ) : isFailed ? (
          <View className="mt-0.5 px-2 py-0.5 rounded-rw-pill bg-semantic-danger/10">
            <Text className="text-semantic-danger text-xs font-medium">
              Failed
            </Text>
          </View>
        ) : (
          <Text className="text-ink-muted text-xs mt-0.5">{entry.timeAgo}</Text>
        )}
      </View>
    </Pressable>
  );
}
