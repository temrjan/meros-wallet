/**
 * Switch — Phase 3 M2 Commit 1.
 *
 * Thin wrapper around RN core <Switch>. Track / thumb colors come from
 * the effective theme's palette tokens, resolved the same way as
 * `usePalette`: an explicit user choice wins over the OS scheme.
 */

import React from 'react';
import { Switch as RNSwitch, useColorScheme } from 'react-native';
import { useThemeStore } from '../stores/themeStore';
import { palette } from '../theme/tokens';

interface SwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}

export function Switch({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: SwitchProps) {
  const storeMode = useThemeStore((s) => s.mode);
  const osScheme = useColorScheme();
  const mode: 'light' | 'dark' =
    storeMode === 'system'
      ? osScheme === 'dark'
        ? 'dark'
        : 'light'
      : storeMode;
  const p = palette[mode];

  return (
    <RNSwitch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      trackColor={{
        false: p.ink.muted,
        true: p.accent.periwinkle,
      }}
      thumbColor={p.canvas}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
    />
  );
}
