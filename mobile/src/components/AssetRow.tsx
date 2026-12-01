/**
 * AssetRow — one row of the `Assets` list on `WalletScreen`: the coin with
 * its network corner logo, "Ether" and the chain name, and the balance.
 *
 * A failed chain shows "Couldn't refresh" instead of a balance and cannot
 * be pressed: without a fresh balance and nonce nothing may be signed on
 * it. Testnet rows carry a faint diagonal hatch.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';
import { ChevronRight, RefreshCw } from 'lucide-react-native';
import { AssetAvatar } from './AssetAvatar';
import { usePalette } from '../hooks/usePalette';
import { formatWeiToEth } from '../lib/ethAmount';
import type { AssetRow as AssetRowModel } from '../lib/portfolio';

interface AssetRowProps {
  row: AssetRowModel;
  hatched: boolean;
  onPress: () => void;
}

function Hatch({ color }: { color: string }) {
  return (
    <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Defs>
        <Pattern
          id="assetRowHatch"
          width={10}
          height={10}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <Rect x={0} y={0} width={2} height={10} fill={color} opacity={0.05} />
        </Pattern>
      </Defs>
      <Rect x={0} y={0} width="100%" height="100%" fill="url(#assetRowHatch)" />
    </Svg>
  );
}

export function AssetRow({ row, hatched, onPress }: AssetRowProps) {
  const p = usePalette();
  const failed = row.kind === 'failed';
  const { chain } = row;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Ether on ${chain.name}`}
      accessibilityState={{ disabled: failed }}
      disabled={failed}
      onPress={() => {
        if (failed) return;
        onPress();
      }}
      className="flex-row items-center border-b border-line px-5 py-3"
    >
      {hatched && <Hatch color={p.ink.primary} />}
      <AssetAvatar chainId={chain.chainId} testnet={chain.testnet} chainName={chain.name} />
      <View className="ml-3 min-w-0 flex-1">
        <Text numberOfLines={1} className="text-[15px] font-semibold text-ink-primary">
          Ether
        </Text>
        <Text numberOfLines={1} className="text-[12.5px] text-ink-2">
          {chain.name}
        </Text>
      </View>
      {row.kind === 'failed' ? (
        <View className="flex-row items-center rounded-rw-pill bg-semantic-danger/15 px-2 py-0.5">
          <RefreshCw color={p.semantic.danger} size={12} strokeWidth={2.4} />
          <Text className="ml-1 font-mono text-[10.5px] font-bold text-semantic-danger">
            Couldn't refresh
          </Text>
        </View>
      ) : (
        <>
          <Text className="font-mono text-[15px] font-semibold text-ink-primary">
            {formatWeiToEth(row.balanceWei).replace(/ ETH$/, '')}
            <Text className="font-mono text-[11px] font-medium text-ink-3"> ETH</Text>
          </Text>
          <View className="ml-1">
            <ChevronRight color={p.ink.faint} size={14} />
          </View>
        </>
      )}
    </Pressable>
  );
}
