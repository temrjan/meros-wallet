/**
 * NetworkFilterPill — the portfolio filter capsule at the top of
 * `WalletScreen`. Shows the current `portfolioFilter` (stacked mainnet
 * logos for `'all'`, the chain's logo and name otherwise); a tap opens
 * `NetworkFilterSheet`.
 */

import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { ChainLogo } from './ChainLogo';
import { usePalette } from '../hooks/usePalette';
import { getChainByKey, visibleChains } from '../lib/chains';
import type { PortfolioFilter } from '../stores/networkStore';

interface NetworkFilterPillProps {
  filter: PortfolioFilter;
  onPress: () => void;
}

/** How many mainnet logos the `'all'` state stacks. */
const STACKED_LOGOS = 3;

export function NetworkFilterPill({ filter, onPress }: NetworkFilterPillProps) {
  const p = usePalette();
  const chain = filter === 'all' ? undefined : getChainByKey(filter);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Network filter: ${chain?.name ?? 'All networks'}`}
      onPress={onPress}
      className="h-10 flex-row items-center rounded-rw-pill border border-line bg-surface pl-2 pr-2.5"
    >
      {chain !== undefined ? (
        <ChainLogo
          chainId={chain.chainId}
          testnet={chain.testnet}
          name={chain.name}
          size={24}
        />
      ) : (
        <View className="flex-row pl-1.5">
          {visibleChains(false)
            .slice(0, STACKED_LOGOS)
            .map((c) => (
              <View key={c.key} className="-ml-1.5 rounded-full border-2 border-surface">
                <ChainLogo chainId={c.chainId} name={c.name} size={20} />
              </View>
            ))}
        </View>
      )}
      <Text className="ml-1.5 mr-1 text-xs font-semibold text-ink-primary">
        {chain?.name ?? 'All networks'}
      </Text>
      <ChevronDown color={p.ink.muted} size={14} />
    </Pressable>
  );
}
