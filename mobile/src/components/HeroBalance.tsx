/**
 * HeroBalance — the balance block of `WalletScreen`.
 *
 * - Kicker: "Total · mainnets only", or the filtered chain's name.
 * - The amount, left-aligned in `62px` `Noto Serif` with tabular figures;
 *   `—` when the filtered chain's balance is unknown.
 * - A retry line when some of the shown chains failed to refresh, and a
 *   mark when the last refresh failed as a whole: the amount above it is
 *   then the previous one, kept on screen.
 * - The mainnet distribution bar and its legend buttons, from
 *   `distribution()`; both are left out when the mainnet total is `0`.
 *
 * While no balance has arrived it shows a spinner, or the error with a
 * Retry button.
 */

import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { RefreshCw } from 'lucide-react-native';
import { Button } from './Button';
import { ChainLogo } from './ChainLogo';
import { Spinner } from './Spinner';
import { usePalette } from '../hooks/usePalette';
import type { ChainKey, SupportedChain } from '../lib/chains';
import { formatWeiToEth } from '../lib/ethAmount';
import type { DistributionSegment } from '../lib/portfolio';
import { typography } from '../theme/tokens';

interface HeroBalanceProps {
  /** `true` once the first balance has arrived. */
  loaded: boolean;
  /**
   * The last refresh error. Before the first balance it replaces the
   * spinner; after it, it is a mark next to the kept amount.
   */
  error: string | undefined;
  /** The kicker line above the amount. */
  label: string;
  /** The amount shown; `null` reads as unknown (`—`). */
  amountWei: bigint | null;
  /** Shown chains whose RPC failed. */
  failedChains: readonly SupportedChain[];
  segments: readonly DistributionSegment[];
  onRetry: () => void;
  onLegendPress: (key: ChainKey) => void;
}

/** Ink strength of the bar segments, largest first. */
const SEGMENT_OPACITY = [1, 0.56, 0.3, 0.16];
const LAST_SEGMENT_OPACITY = 0.12;
const DIMMED = 0.25;

function partialText(failed: readonly SupportedChain[]): string {
  const who = failed.length === 1 ? failed[0]?.name : `${failed.length} networks`;
  return `Partial — ${who} didn't respond`;
}

export function HeroBalance({
  loaded,
  error,
  label,
  amountWei,
  failedChains,
  segments,
  onRetry,
  onLegendPress,
}: HeroBalanceProps) {
  const p = usePalette();

  if (!loaded) {
    return (
      <View className="px-5 pt-5">
        {error !== undefined ? (
          <View accessibilityLabel="Balance error">
            <Text className="mb-1 text-sm font-semibold text-ink-primary">
              Couldn’t load balance
            </Text>
            <Text className="mb-3 text-xs text-ink-muted">{error}</Text>
            <View className="self-start">
              <Button
                onPress={onRetry}
                variant="secondary"
                size="sm"
                accessibilityLabel="Retry loading balance"
              >
                Retry
              </Button>
            </View>
          </View>
        ) : (
          <View accessibilityLabel="Balance loading">
            <Spinner size="md" />
          </View>
        )}
      </View>
    );
  }

  const amount =
    amountWei === null ? '—' : formatWeiToEth(amountWei).replace(/ ETH$/, '');

  return (
    <View className="px-5 pt-[18px]">
      <Text className="font-mono text-[10.5px] font-semibold uppercase tracking-widest text-ink-3">
        {label}
      </Text>
      <View className="mt-1.5 flex-row items-baseline">
        <Text
          accessibilityLabel="Balance amount"
          numberOfLines={1}
          adjustsFontSizeToFit
          className="shrink font-serif-medium text-[62px] leading-[66px] text-ink-primary"
          style={{ fontVariant: typography.tabularNums }}
        >
          {amount}
        </Text>
        <Text className="ml-2 font-mono text-[15px] font-semibold text-ink-2">ETH</Text>
      </View>

      {error !== undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Balance refresh failed, retry"
          onPress={onRetry}
          className="mt-2 flex-row items-center self-start"
        >
          <Text className="mr-1.5 text-xs font-semibold text-semantic-danger">
            Couldn’t refresh — showing the last balance
          </Text>
          <RefreshCw color={p.semantic.danger} size={14} />
        </Pressable>
      )}

      {failedChains.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry balance refresh"
          onPress={onRetry}
          className="mt-2 flex-row items-center self-start"
        >
          <Text className="mr-1.5 text-xs font-semibold text-semantic-warn">
            {partialText(failedChains)}
          </Text>
          <RefreshCw color={p.semantic.warn} size={14} />
        </Pressable>
      )}

      {segments.length > 0 && (
        <>
          <View
            accessibilityLabel="Network distribution"
            className="mt-4 h-3 flex-row overflow-hidden rounded-md"
          >
            {segments.map((s, i) => (
              <View
                key={s.chain.key}
                className={`min-w-[4px] bg-ink ${i > 0 ? 'ml-0.5' : ''}`}
                style={{
                  flex: s.share,
                  opacity:
                    (SEGMENT_OPACITY[i] ?? LAST_SEGMENT_OPACITY) *
                    (s.dimmed ? DIMMED : 1),
                }}
              />
            ))}
          </View>
          <View className="mt-2.5 flex-row flex-wrap">
            {segments.map((s) => (
              <Pressable
                key={s.chain.key}
                accessibilityRole="button"
                accessibilityLabel={`${s.chain.name} ${s.percent}%`}
                onPress={() => onLegendPress(s.chain.key)}
                className={`mb-1.5 mr-3.5 flex-row items-center ${
                  s.dimmed ? 'opacity-25' : ''
                }`}
              >
                <ChainLogo chainId={s.chain.chainId} name={s.chain.name} size={16} />
                <Text className="ml-1.5 font-mono text-xs font-semibold text-ink-2">
                  {`${s.percent}%`}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </View>
  );
}
