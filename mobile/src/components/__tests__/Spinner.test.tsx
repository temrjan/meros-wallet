/**
 * Spinner — render smoke plus theme-resolved default color (the
 * indicator must stay visible on the dark canvas). See `Button.test.tsx`
 * header for the not-throw vs snapshot rationale.
 */

import React from 'react';
import { ActivityIndicator } from 'react-native';
import renderer from 'react-test-renderer';
import { Spinner } from '../Spinner';
import { useThemeStore } from '../../stores/themeStore';
import { palette, seeds } from '../../theme/tokens';
import { mount } from '../../testing/mount';

describe('Spinner', () => {
  it('renders default size without throwing', () => {
    expect(() => renderer.create(<Spinner />)).not.toThrow();
  });

  it('renders large size without throwing', () => {
    expect(() => renderer.create(<Spinner size="lg" />)).not.toThrow();
  });

  describe('default color', () => {
    // Reset after the global afterEach has unmounted every tree, so the
    // store update re-renders nothing outside act().
    afterAll(() => {
      useThemeStore.setState({ mode: 'system' });
    });

    it('uses the dark palette ink, not the dark canvas, under dark theme', async () => {
      useThemeStore.setState({ mode: 'dark' });
      const tr = await mount(<Spinner />);
      const color = tr.root.findByType(ActivityIndicator).props.color;

      expect(color).not.toBe(seeds.dark.paper);
      expect(color).toBe(palette.dark.accent.periwinkle);
    });

    it('uses the light palette ink under light theme', async () => {
      useThemeStore.setState({ mode: 'light' });
      const tr = await mount(<Spinner />);
      const color = tr.root.findByType(ActivityIndicator).props.color;

      expect(color).not.toBe(seeds.light.paper);
      expect(color).toBe(palette.light.accent.periwinkle);
    });

    it('keeps an explicit color prop', async () => {
      useThemeStore.setState({ mode: 'dark' });
      const tr = await mount(<Spinner color="#123456" />);

      expect(tr.root.findByType(ActivityIndicator).props.color).toBe('#123456');
    });
  });
});
