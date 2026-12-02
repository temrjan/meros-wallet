/**
 * ThemeSwitcher — the user's preferred theme mode as one segmented row:
 * `System`, `Light`, `Dark`.
 *
 * Used by `<SettingsScreen>` (production) and `<_ComponentsScreen>`
 * (DEV catalog). Keeps the a11y wrapper (radiogroup role + label): each
 * segment is a radio with its selected state.
 */

import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useThemeStore, type ThemeMode } from '../stores/themeStore';

const OPTIONS: ReadonlyArray<{ mode: ThemeMode; label: string }> = [
  { mode: 'system', label: 'System' },
  { mode: 'light', label: 'Light' },
  { mode: 'dark', label: 'Dark' },
];

export function ThemeSwitcher() {
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Theme mode"
      className="flex-row gap-1.5 rounded-rw-md bg-surface-2 p-1"
    >
      {OPTIONS.map((option) => {
        const selected = mode === option.mode;
        return (
          <TouchableOpacity
            key={option.mode}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`Theme mode ${option.label}`}
            onPress={() => setMode(option.mode)}
            className={`flex-1 items-center rounded-rw-sm py-2.5 ${
              selected ? 'bg-ink' : ''
            }`}
          >
            <Text
              className={`text-sm font-semibold ${
                selected ? 'text-paper' : 'text-ink-2'
              }`}
            >
              {option.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
