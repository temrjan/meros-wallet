/**
 * NetworkFilterSheet — bottom sheet that picks the portfolio filter.
 *
 * Two-column tiles: "All networks", then every visible chain (testnets
 * with a dashed border, only while `showTestnets`), each with its balance
 * or "Couldn't refresh". Below them the `Show testnets` switch. Picking a
 * tile reports the new filter; the parent stores it and closes the sheet.
 */

import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import type { UnifiedBalance } from 'react-native-rustok-bridge';
import { ChainLogo } from './ChainLogo';
import { Modal } from './Modal';
import { Switch } from './Switch';
import { usePalette } from '../hooks/usePalette';
import { visibleChains, type SupportedChain } from '../lib/chains';
import { formatWeiToEth } from '../lib/ethAmount';
import type { PortfolioFilter } from '../stores/networkStore';

interface NetworkFilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  balance: UnifiedBalance | undefined;
  filter: PortfolioFilter;
  showTestnets: boolean;
  onSelect: (filter: PortfolioFilter) => void;
  onShowTestnetsChange: (show: boolean) => void;
}

/** How many mainnet logos the "All networks" tile stacks. */
const STACKED_LOGOS = 4;

function chainBalanceText(
  balance: UnifiedBalance | undefined,
  chain: SupportedChain,
): string {
  if (balance === undefined) return '—';
  if (balance.failedChainIds.includes(chain.chainId)) return "Couldn't refresh";
  const entry = balance.chains.find((c) => c.chainId === chain.chainId);
  return entry === undefined ? '—' : formatWeiToEth(entry.balanceWei);
}

interface TileProps {
  label: string;
  detail: string;
  selected: boolean;
  testnet: boolean;
  onPress: () => void;
  children: React.ReactNode;
}

function Tile({ label, detail, selected, testnet, onPress, children }: TileProps) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`mb-2 min-h-[92px] w-[48.5%] justify-between rounded-rw-lg bg-paper p-3 ${
        selected ? 'border-2 border-ink' : 'border-[1.5px] border-line'
      } ${testnet ? 'border-dashed' : ''}`}
    >
      {children}
      <View>
        <Text className="text-sm font-semibold text-ink-primary">{label}</Text>
        <Text className="font-mono text-xs text-ink-2">{detail}</Text>
      </View>
      {selected && (
        <View className="absolute right-2.5 top-2.5 h-5 w-5 items-center justify-center rounded-full bg-ink">
          <Check color={p.paper} size={13} strokeWidth={3} />
        </View>
      )}
    </Pressable>
  );
}

export function NetworkFilterSheet({
  isOpen,
  onClose,
  balance,
  filter,
  showTestnets,
  onSelect,
  onShowTestnetsChange,
}: NetworkFilterSheetProps) {
  const chains = visibleChains(showTestnets);
  const mainnets = chains.filter((c) => !c.testnet);
  const allDetail =
    balance === undefined
      ? `${mainnets.length} networks`
      : `${formatWeiToEth(balance.totalWei)} · ${mainnets.length} networks`;

  return (
    <Modal isOpen={isOpen} onClose={onClose} snapPoints={['80%']}>
      <Text className="mx-1 mb-3 font-serif-medium text-2xl text-ink-primary">
        Networks
      </Text>
      <View className="flex-row flex-wrap justify-between">
        <Tile
          label="All networks"
          detail={allDetail}
          selected={filter === 'all'}
          testnet={false}
          onPress={() => onSelect('all')}
        >
          <View className="flex-row pl-1.5">
            {mainnets.slice(0, STACKED_LOGOS).map((c) => (
              <View key={c.key} className="-ml-1.5 rounded-full border-2 border-paper">
                <ChainLogo chainId={c.chainId} name={c.name} size={30} />
              </View>
            ))}
          </View>
        </Tile>
        {chains.map((c) => (
          <Tile
            key={c.key}
            label={c.name}
            detail={chainBalanceText(balance, c)}
            selected={filter === c.key}
            testnet={c.testnet}
            onPress={() => onSelect(c.key)}
          >
            <ChainLogo chainId={c.chainId} testnet={c.testnet} name={c.name} size={30} />
          </Tile>
        ))}
      </View>
      <View className="flex-row items-center px-1 pt-4">
        <View className="flex-1">
          <Text className="text-[14.5px] font-semibold text-ink-primary">
            Show testnets
          </Text>
          <Text className="text-xs text-ink-2">Never counted in your total</Text>
        </View>
        <Switch
          value={showTestnets}
          onValueChange={onShowTestnetsChange}
          accessibilityLabel="Show testnets"
        />
      </View>
    </Modal>
  );
}
