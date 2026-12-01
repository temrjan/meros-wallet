/**
 * usePalette — the colour palette of the effective theme, for values that
 * cannot take a className (icon `color`, SVG `fill`).
 *
 * Same resolution as `useThemedShadow` and `ActionRow`: an explicit
 * `themeStore.mode` wins, `'system'` follows the OS scheme.
 */

import { useColorScheme } from 'react-native';
import { useThemeStore } from '../stores/themeStore';
import { palette } from '../theme/tokens';

export function usePalette(): typeof palette.light {
  const storeMode = useThemeStore((s) => s.mode);
  const osScheme = useColorScheme();
  const mode: 'light' | 'dark' =
    storeMode === 'system' ? (osScheme === 'dark' ? 'dark' : 'light') : storeMode;
  return palette[mode];
}
