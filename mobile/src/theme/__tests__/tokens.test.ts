import fs from 'fs';
import path from 'path';
import {
  cssVariablesForMode,
  hexToRgbTriplet,
  mixHex,
  palette,
  seeds,
} from '../tokens';

function parseCssBlock(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (match === null || match[1] === undefined) {
    throw new Error(`Selector ${selector} not found in global.css`);
  }
  const vars: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const m = /^\s*(--[a-z0-9-]+)\s*:\s*([^;]+?)\s*;/.exec(line);
    if (m !== null && m[1] !== undefined && m[2] !== undefined) {
      vars[m[1]] = m[2];
    }
  }
  return vars;
}

describe('Paper & Ember design tokens', () => {
  it('interpolates sRGB channels deterministically via mixHex', () => {
    expect(mixHex('#F3EFE6', '#FFFFFF', 0.45)).toBe('#FAF8F4');
    expect(mixHex('#F3EFE6', '#16140F', 0.92)).toBe('#E1DDD5');
    expect(mixHex('#F3EFE6', '#16140F', 0.84)).toBe('#D0CCC4');
    expect(mixHex('#16140F', '#F3EFE6', 0.64)).toBe('#66635C');
    expect(mixHex('#16140F', '#F3EFE6', 0.4)).toBe('#9B9790');

    expect(mixHex('#131210', '#F3EFE6', 0.94)).toBe('#201F1D');
    expect(mixHex('#131210', '#F3EFE6', 0.87)).toBe('#302F2C');
    expect(mixHex('#131210', '#F3EFE6', 0.8)).toBe('#403E3B');
    expect(mixHex('#F3EFE6', '#131210', 0.66)).toBe('#A7A49D');
    expect(mixHex('#F3EFE6', '#131210', 0.42)).toBe('#716F6A');
  });

  it('derives ConfirmSend ambient screen tints from semantic + paper seeds', () => {
    expect(palette.light.verdictTint.allow).toBe(seeds.light.paper);
    expect(palette.light.verdictTint.warn).toBe(
      mixHex(seeds.light.semantic.warn, seeds.light.paper, 0.07),
    );
    expect(palette.light.verdictTint.block).toBe(
      mixHex(seeds.light.semantic.danger, seeds.light.paper, 0.09),
    );
    expect(palette.dark.verdictTint.warn).toBe(
      mixHex(seeds.dark.semantic.warn, seeds.dark.paper, 0.07),
    );
    expect(palette.dark.verdictTint.block).toBe(
      mixHex(seeds.dark.semantic.danger, seeds.dark.paper, 0.09),
    );
  });

  it('formats hex colors as space-separated RGB triplets and rejects malformed hex', () => {
    expect(hexToRgbTriplet('#E5481F')).toBe('229 72 31');
    expect(() => hexToRgbTriplet('#FFF')).toThrow();
  });

  it('keeps exact 1:1 RGB channel parity with mobile/global.css (:root and .dark:root)', () => {
    const cssPath = path.resolve(__dirname, '../../../global.css');
    const css = fs.readFileSync(cssPath, 'utf8');

    expect(parseCssBlock(css, ':root')).toEqual(cssVariablesForMode('light'));
    expect(parseCssBlock(css, '.dark:root')).toEqual(
      cssVariablesForMode('dark'),
    );
  });
});
