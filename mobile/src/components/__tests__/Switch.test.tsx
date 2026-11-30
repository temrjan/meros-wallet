/**
 * Switch — render smoke plus theme-resolved track / thumb colors (the
 * on-track must stay visible on the dark canvas). See `Button.test.tsx`
 * header for the not-throw vs snapshot rationale.
 */

import React from 'react';
import { Switch as RNSwitch } from 'react-native';
import renderer from 'react-test-renderer';
import { Switch } from '../Switch';
import { useThemeStore } from '../../stores/themeStore';
import { palette, seeds } from '../../theme/tokens';
import { mount } from '../../testing/mount';

describe('Switch', () => {
  it('renders off state without throwing', () => {
    expect(() =>
      renderer.create(
        <Switch
          value={false}
          onValueChange={() => undefined}
          accessibilityLabel="demo"
        />,
      ),
    ).not.toThrow();
  });

  it('renders on state without throwing', () => {
    expect(() =>
      renderer.create(
        <Switch
          value={true}
          onValueChange={() => undefined}
          accessibilityLabel="demo on"
        />,
      ),
    ).not.toThrow();
  });

  describe('colors', () => {
    // Reset after the global afterEach has unmounted every tree, so the
    // store update re-renders nothing outside act().
    afterAll(() => {
      useThemeStore.setState({ mode: 'system' });
    });

    // On state: the track is `--ink`, the knob is `--paper`.
    it('takes the on-track and thumb from the dark palette under dark theme', async () => {
      useThemeStore.setState({ mode: 'dark' });
      const tr = await mount(
        <Switch value onValueChange={() => undefined} accessibilityLabel="dark" />,
      );
      const props = tr.root.findByType(RNSwitch).props;

      expect(props.trackColor.true).not.toBe(seeds.dark.paper);
      expect(props.trackColor.true).toBe(seeds.dark.ink);
      expect(props.trackColor.false).toBe(palette.dark.ink.muted);
      expect(props.thumbColor).toBe(seeds.dark.paper);
    });

    it('takes the on-track and thumb from the light palette under light theme', async () => {
      useThemeStore.setState({ mode: 'light' });
      const tr = await mount(
        <Switch value onValueChange={() => undefined} accessibilityLabel="light" />,
      );
      const props = tr.root.findByType(RNSwitch).props;

      expect(props.trackColor.true).not.toBe(seeds.light.paper);
      expect(props.trackColor.true).toBe(seeds.light.ink);
      expect(props.trackColor.false).toBe(palette.light.ink.muted);
      expect(props.thumbColor).toBe(seeds.light.paper);
    });
  });
});
