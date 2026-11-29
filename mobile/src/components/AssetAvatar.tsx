/**
 * AssetAvatar — native ETH coin icon + corner `ChainLogo` badge (`v1.1.0`).
 *
 * Layout: `42×42` coin on `surface-2` + `20×20` corner network emblem
 * with a `paper` ring.
 * ETH token glyph extracted from `@web3icons/core@4.0.61` (`tokens/mono/ETH.svg`, MIT).
 */

import React from 'react';
import { View, useColorScheme } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ChainLogo } from './ChainLogo';
import { useThemeStore } from '../stores/themeStore';
import { palette } from '../theme/tokens';

export interface AssetAvatarProps {
  chainId: bigint | number;
  testnet?: boolean;
  chainName?: string;
}

export function AssetAvatar({
  chainId,
  testnet,
  chainName,
}: AssetAvatarProps) {
  const storeMode = useThemeStore((s) => s.mode);
  const osScheme = useColorScheme();
  const mode: 'light' | 'dark' =
    storeMode === 'system'
      ? osScheme === 'dark'
        ? 'dark'
        : 'light'
      : storeMode;
  const inkColor = palette[mode].ink.primary;
  const paperColor = palette[mode].paper;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="relative w-[42px] h-[42px]"
    >
      <View className="w-[42px] h-[42px] rounded-full bg-surface-2 items-center justify-center">
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Path
            fill={inkColor}
            d="M12 3v6.65l5.625 2.516zm0 0-5.625 9.166L12 9.651zm0 13.477v4.522l5.625-7.784zM12 21v-4.523l-5.625-3.262z"
          />
          <Path
            fill={inkColor}
            d="m12 15.43 5.625-3.263L12 9.65zm-5.625-3.263L12 15.429V9.651z"
            opacity={0.7}
          />
          <Path
            fill={inkColor}
            fillRule="evenodd"
            clipRule="evenodd"
            d="m12 15.429-5.625-3.263L12 3l5.625 9.166zM6.749 11.9l5.161-8.41v6.115zm-.077.23 5.238-2.327v5.364zm5.418-2.327v5.364l5.233-3.038zm0-.198 5.16 2.295-5.16-8.41z"
          />
          <Path
            fill={inkColor}
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 16.406 6.375 13.21 12 21l5.625-7.79zm-4.995-2.633 4.905 2.79v4.005zm5.085 2.79v4.005l4.905-6.795z"
          />
        </Svg>
      </View>
      <View
        className="absolute -right-1 -bottom-[3px] rounded-full"
        // eslint-disable-next-line react-native/no-inline-styles -- exact 2.5px halo ring from the design baseline.
        style={{
          borderWidth: 2.5,
          borderColor: paperColor,
          backgroundColor: paperColor,
        }}
      >
        <ChainLogo
          chainId={chainId}
          testnet={testnet}
          name={chainName}
          size={20}
        />
      </View>
    </View>
  );
}
