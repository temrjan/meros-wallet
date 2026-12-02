/**
 * Spinner — Phase 3 M2 Commit 1.
 *
 * Thin wrapper around <ActivityIndicator>. Default color is the
 * effective theme's `accent.periwinkle` (an ink tone), resolved the same
 * way as `usePalette`: an explicit user choice wins over the OS scheme.
 *
 * Note: <ActivityIndicator> only accepts 'small' | 'large' | number.
 * Plan size tokens map to native values: sm/md → 'small', lg → 'large'.
 * For finer control, pass `color` explicitly.
 */

import React from 'react';
import { ActivityIndicator, useColorScheme } from 'react-native';
import { useThemeStore } from '../stores/themeStore';
import { palette } from '../theme/tokens';

type SpinnerSize = 'sm' | 'md' | 'lg';

const NATIVE_SIZE: Record<SpinnerSize, 'small' | 'large'> = {
  sm: 'small',
  md: 'small',
  lg: 'large',
};

interface SpinnerProps {
  size?: SpinnerSize;
  color?: string;
  accessibilityLabel?: string;
}

export function Spinner({
  size = 'md',
  color,
  accessibilityLabel = 'Loading',
}: SpinnerProps) {
  const storeMode = useThemeStore((s) => s.mode);
  const osScheme = useColorScheme();
  const mode: 'light' | 'dark' =
    storeMode === 'system'
      ? osScheme === 'dark'
        ? 'dark'
        : 'light'
      : storeMode;

  return (
    <ActivityIndicator
      size={NATIVE_SIZE[size]}
      color={color ?? palette[mode].accent.periwinkle}
      accessibilityLabel={accessibilityLabel}
    />
  );
}
