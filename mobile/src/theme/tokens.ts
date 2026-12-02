/**
 * Design tokens — `Paper & Ember` 5-token system (`v1.1.0`).
 *
 * Each theme mode (`light` / `dark`) is specified by 5 seed colors:
 *   1. `paper`     (`canvas`)      — screen canvas & inverted button ink
 *   2. `ink`       (`ink.primary`) — primary text & primary CTA fill (`Send`, `Confirm`, active tab)
 *   3. `accent`                    — rare Ember accent (`Swap` button fill & pending count badge)
 *   4. `onAccent`                  — foreground text/icon on `accent`
 *   5. `accentInk`                 — accent text on `paper` / `surface`
 *
 * Every surface, hairline border, muted text level, and `ConfirmSend` ambient
 * screen tint is derived deterministically in sRGB via [`mixHex`], matching
 * CSS `color-mix(in srgb, ...)` in the design baseline.
 *
 * `mobile/global.css` (`:root` and `.dark:root`) mirrors these exact RGB
 * channels (`tokens.test.ts` enforces 1:1 channel parity).
 */

export interface PaperEmberSeeds {
  readonly paper: string;
  readonly ink: string;
  readonly accent: string;
  readonly onAccent: string;
  readonly accentInk: string;
  readonly semantic: {
    readonly success: string;
    readonly warn: string;
    readonly danger: string;
  };
}

function parseHexChannels(hex: string): readonly [number, number, number] {
  const normalized = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    throw new Error(`Invalid 6-digit hex color: ${hex}`);
  }
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

function toHexByte(channel: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(channel)));
  return clamped.toString(16).toUpperCase().padStart(2, '0');
}

/**
 * Deterministic linear channel interpolation in sRGB:
 * `result = round(a * weightA + b * (1 - weightA))`.
 *
 * Matches CSS `color-mix(in srgb, <hexA> <weightA * 100>%, <hexB>)`.
 */
export function mixHex(hexA: string, hexB: string, weightA: number): string {
  const w = Math.max(0, Math.min(1, weightA));
  const [rA, gA, bA] = parseHexChannels(hexA);
  const [rB, gB, bB] = parseHexChannels(hexB);
  const r = rA * w + rB * (1 - w);
  const g = gA * w + gB * (1 - w);
  const b = bA * w + bB * (1 - w);
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

/**
 * Format `#RRGGBB` as space-separated RGB channels (`"R G B"`) for
 * Tailwind / NativeWind CSS custom properties in `mobile/global.css`.
 */
export function hexToRgbTriplet(hex: string): string {
  const [r, g, b] = parseHexChannels(hex);
  return `${r} ${g} ${b}`;
}

export const seeds: Readonly<Record<'light' | 'dark', PaperEmberSeeds>> = {
  light: {
    paper: '#F3EFE6',
    ink: '#16140F',
    accent: '#E5481F',
    onAccent: '#FFF8F0',
    accentInk: '#C2360F',
    semantic: {
      success: '#1E8E4E',
      warn: '#B86A00',
      danger: '#CF2E26',
    },
  },
  dark: {
    paper: '#131210',
    ink: '#F3EFE6',
    accent: '#FF5A2B',
    onAccent: '#1A0E08',
    accentInk: '#FF7A52',
    semantic: {
      success: '#3DDC84',
      warn: '#FFB020',
      danger: '#FF5A52',
    },
  },
} as const;

function deriveTheme(mode: 'light' | 'dark') {
  const s = seeds[mode];
  const surface =
    mode === 'light'
      ? mixHex(s.paper, '#FFFFFF', 0.45)
      : mixHex(s.paper, s.ink, 0.94);
  const surface2 =
    mode === 'light'
      ? mixHex(s.paper, s.ink, 0.92)
      : mixHex(s.paper, s.ink, 0.87);
  const line =
    mode === 'light'
      ? mixHex(s.paper, s.ink, 0.84)
      : mixHex(s.paper, s.ink, 0.80);
  const ink2 =
    mode === 'light'
      ? mixHex(s.ink, s.paper, 0.64)
      : mixHex(s.ink, s.paper, 0.66);
  const ink3 =
    mode === 'light'
      ? mixHex(s.ink, s.paper, 0.40)
      : mixHex(s.ink, s.paper, 0.42);

  return {
    paper: s.paper,
    canvas: s.paper,
    line,
    ink: {
      primary: s.ink,
      secondary: ink2,
      muted: ink2,
      faint: ink3,
    },
    surface: {
      DEFAULT: surface,
      card: surface,
      alt: surface2,
      two: surface2,
      border: line,
      elevated: surface,
    },
    accent: {
      DEFAULT: s.accent,
      ember: s.accent,
      onAccent: s.onAccent,
      ink: s.accentInk,
      // Legacy aliases mapped to ink tones so callers written before the
      // `Paper & Ember` palette render calm ink controls while reserving
      // Ember for Swap/badges.
      periwinkle: s.ink,
      deep: ink2,
      soft: ink3,
    },
    semantic: s.semantic,
    verdictTint: {
      allow: s.paper,
      warn: mixHex(s.semantic.warn, s.paper, 0.07),
      block: mixHex(s.semantic.danger, s.paper, 0.09),
    },
    brand: {
      deep: '#131210',
    },
    neutral: {
      mid: ink3,
      soft: ink3,
    },
  } as const;
}

export const palette = {
  light: deriveTheme('light'),
  dark: deriveTheme('dark'),
} as const;

/**
 * Exact CSS custom-property map expected in `mobile/global.css` for a given mode.
 */
export function cssVariablesForMode(
  mode: 'light' | 'dark',
): Record<string, string> {
  const p = palette[mode];
  return {
    '--color-paper': hexToRgbTriplet(p.paper),
    '--color-canvas': hexToRgbTriplet(p.canvas),
    '--color-brand-deep': hexToRgbTriplet(p.brand.deep),
    '--color-surface': hexToRgbTriplet(p.surface.DEFAULT),
    '--color-surface-2': hexToRgbTriplet(p.surface.two),
    '--color-surface-alt': hexToRgbTriplet(p.surface.alt),
    '--color-surface-border': hexToRgbTriplet(p.surface.border),
    '--color-surface-card': hexToRgbTriplet(p.surface.card),
    '--color-surface-elevated': hexToRgbTriplet(p.surface.elevated),
    '--color-line': hexToRgbTriplet(p.line),
    '--color-ink-primary': hexToRgbTriplet(p.ink.primary),
    '--color-ink-2': hexToRgbTriplet(p.ink.secondary),
    '--color-ink-muted': hexToRgbTriplet(p.ink.muted),
    '--color-ink-3': hexToRgbTriplet(p.ink.faint),
    '--color-neutral-mid': hexToRgbTriplet(p.neutral.mid),
    '--color-neutral-soft': hexToRgbTriplet(p.neutral.soft),
    '--color-accent': hexToRgbTriplet(p.accent.ember),
    '--color-on-accent': hexToRgbTriplet(p.accent.onAccent),
    '--color-accent-ink': hexToRgbTriplet(p.accent.ink),
    '--color-accent-periwinkle': hexToRgbTriplet(p.accent.periwinkle),
    '--color-accent-deep': hexToRgbTriplet(p.accent.deep),
    '--color-accent-soft': hexToRgbTriplet(p.accent.soft),
    '--color-semantic-success': hexToRgbTriplet(p.semantic.success),
    '--color-semantic-warn': hexToRgbTriplet(p.semantic.warn),
    '--color-semantic-danger': hexToRgbTriplet(p.semantic.danger),
  };
}

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 9999,
} as const;

/**
 * Bundled static `Noto Serif` font asset names (`mobile/assets/fonts/*.ttf`).
 *
 * `ReactFontManager` on Android (`react-native@0.85.2`) resolves custom
 * typefaces by `assets/fonts/<fontFamily>.ttf`, so each static weight has its
 * own explicit family stem (`NotoSerif-Regular`, `NotoSerif-Medium`,
 * `NotoSerif-SemiBold`), paired with OpenType `'tnum'` (`tabular-nums`) on
 * hero and send amounts.
 */
export const typography = {
  family: {
    serifRegular: 'NotoSerif-Regular',
    serifMedium: 'NotoSerif-Medium',
    serifSemiBold: 'NotoSerif-SemiBold',
  },
  weight: {
    regular: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },
  tabularNums: ['tabular-nums'] as ('tabular-nums')[],
} as const;

export const shadow = {
  card: {
    light: {
      shadowColor: '#141008',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.12,
      shadowRadius: 24,
      elevation: 4,
    },
    dark: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.5,
      shadowRadius: 24,
      elevation: 6,
    },
  },
} as const;

export type ThemeMode = 'light' | 'dark';
export type Palette = (typeof palette)[ThemeMode];
export type RadiusKey = keyof typeof radius;
export type FontWeightKey = keyof typeof typography.weight;
export type ShadowKey = keyof typeof shadow;
