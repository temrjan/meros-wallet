/**
 * AccountPill — the wallet address capsule at the top of `WalletScreen`.
 *
 * Shows the shortened address; a tap copies the full address. Renders
 * nothing until the address is known.
 */

import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { Copy } from 'lucide-react-native';
import { toast } from './Toast';
import { usePalette } from '../hooks/usePalette';
import { truncateAddress } from '../lib/address';

interface AccountPillProps {
  address: string | undefined;
}

export function AccountPill({ address }: AccountPillProps) {
  const p = usePalette();
  if (address === undefined) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Copy wallet address"
      onPress={() => {
        Clipboard.setString(address);
        toast.success('Address copied');
      }}
      className="h-10 flex-row items-center rounded-rw-pill border border-line bg-surface pl-1.5 pr-2.5"
    >
      <View className="h-[26px] w-[26px] rounded-full bg-accent" />
      <Text className="ml-1.5 mr-1.5 font-mono text-xs text-ink-primary">
        {truncateAddress(address)}
      </Text>
      <Copy color={p.ink.muted} size={14} />
    </Pressable>
  );
}
