/**
 * CustomTabBar — the floating dock of the unlocked wallet.
 *
 *   ┌──────────────────────────┐            SOON
 *   │ (● Wallet)   Settings    │          ( Swap )
 *   └──────────────────────────┘
 *
 * Left: a capsule with one tab per route of the tab navigator; the active
 * tab is an `ink` pill. Right: a round `Swap` button in the `accent` colour
 * with a `paper` ring, a light diagonal hatch and a `SOON` badge. Swapping
 * is not available yet: a tap shows "Swap is coming soon" and does not
 * navigate.
 *
 * The dock floats over the tab screens (they keep their full height), above
 * a gradient from transparent to `paper` that takes no touches. Docked
 * screens reserve the bottom space through `useDockClearance()`, which reads
 * the same sizes as this component (`dockLayout.ts`).
 *
 * A tab screen hides the dock with `tabBarStyle: { display: 'none' }` — the
 * Settings tab does so while a screen above its main page is open.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import Svg, { Defs, LinearGradient, Pattern, Rect, Stop } from 'react-native-svg';
import { ArrowRightLeft } from 'lucide-react-native';
import { toast } from '../components/Toast';
import { usePalette } from '../hooks/usePalette';
import { useThemedShadow } from '../hooks/useThemedShadow';
import {
  DOCK_BOTTOM_GAP,
  DOCK_CAPSULE_HEIGHT,
  DOCK_CAPSULE_INSET,
  DOCK_HEIGHT,
  DOCK_LEFT_GAP,
  DOCK_RIGHT_GAP,
  DOCK_SOON_OVERHANG,
  DOCK_SWAP_BORDER,
  DOCK_SWAP_DIAMETER,
  DOCK_TAB_HEIGHT,
} from './dockLayout';

export const SWAP_SOON_MESSAGE = 'Swap is coming soon';

const CAPSULE_BORDER = 1;
const TAB_ICON_SIZE = 20;

/** Light diagonal stripes on the `Swap` button (the `135deg` hatch of the design). */
function SwapHatch({ color }: { color: string }) {
  return (
    <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Defs>
        <Pattern
          id="dockSwapHatch"
          width={9}
          height={9}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <Rect x={0} y={0} width={2} height={9} fill={color} opacity={0.13} />
        </Pattern>
      </Defs>
      <Rect x={0} y={0} width="100%" height="100%" fill="url(#dockSwapHatch)" />
    </Svg>
  );
}

/** The gradient behind the dock: transparent at the top, `paper` at the bottom. */
function Scrim({ color, height }: { color: string; height: number }) {
  return (
    <View pointerEvents="none" style={[styles.scrim, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="dockScrim" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="0.6" stopColor={color} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#dockScrim)" />
      </Svg>
    </View>
  );
}

export function CustomTabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  const p = usePalette();
  const shadow = useThemedShadow('card');

  const focusedStyle = StyleSheet.flatten(
    descriptors[state.routes[state.index].key].options.tabBarStyle,
  );
  if (focusedStyle !== undefined && 'display' in focusedStyle && focusedStyle.display === 'none') {
    return null;
  }

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Scrim color={p.paper} height={insets.bottom + DOCK_HEIGHT} />
      <View
        pointerEvents="box-none"
        style={[styles.dock, { bottom: insets.bottom + DOCK_BOTTOM_GAP }]}
      >
        <View
          accessibilityRole="tablist"
          style={[
            styles.capsule,
            shadow,
            { backgroundColor: p.surface.DEFAULT, borderColor: p.line },
          ]}
        >
          {state.routes.map((route, index) => {
            const { options } = descriptors[route.key];
            const focused = state.index === index;
            const label =
              typeof options.tabBarLabel === 'string'
                ? options.tabBarLabel
                : options.title ?? route.name;
            const color = focused ? p.paper : p.ink.secondary;

            const onPress = () => {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigation.navigate(route.name, route.params);
              }
            };
            const onLongPress = () => {
              navigation.emit({ type: 'tabLongPress', target: route.key });
            };

            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected: focused }}
                onPress={onPress}
                onLongPress={onLongPress}
                style={[styles.tab, focused && { backgroundColor: p.ink.primary }]}
              >
                {options.tabBarIcon?.({ focused, color, size: TAB_ICON_SIZE })}
                <Text style={[styles.tabLabel, { color }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Swap, coming soon"
          onPress={() => toast.info(SWAP_SOON_MESSAGE)}
          style={[
            styles.swap,
            { backgroundColor: p.accent.DEFAULT, borderColor: p.paper },
          ]}
        >
          <View style={styles.swapFace}>
            <SwapHatch color={p.accent.onAccent} />
            <ArrowRightLeft color={p.accent.onAccent} size={24} strokeWidth={2.2} />
            <Text style={[styles.swapLabel, { color: p.accent.onAccent }]}>Swap</Text>
          </View>
          <View
            style={[
              styles.soon,
              { backgroundColor: p.ink.primary, borderColor: p.paper },
            ]}
          >
            <Text className="font-mono" style={[styles.soonLabel, { color: p.paper }]}>
              SOON
            </Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  dock: {
    position: 'absolute',
    left: DOCK_LEFT_GAP,
    right: DOCK_RIGHT_GAP,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  capsule: {
    height: DOCK_CAPSULE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    // The border sits inside the height, so border + padding = the inset.
    borderWidth: CAPSULE_BORDER,
    padding: DOCK_CAPSULE_INSET - CAPSULE_BORDER,
    borderRadius: DOCK_CAPSULE_HEIGHT / 2,
  },
  tab: {
    height: DOCK_TAB_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 20,
    borderRadius: DOCK_TAB_HEIGHT / 2,
  },
  tabLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  swap: {
    width: DOCK_SWAP_DIAMETER,
    height: DOCK_SWAP_DIAMETER,
    borderRadius: DOCK_SWAP_DIAMETER / 2,
    borderWidth: DOCK_SWAP_BORDER,
  },
  swapFace: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: DOCK_SWAP_DIAMETER / 2,
    overflow: 'hidden',
  },
  swapLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  soon: {
    position: 'absolute',
    // Measured from the button's outer edge: the ring is inside the box.
    top: -DOCK_SOON_OVERHANG - DOCK_SWAP_BORDER,
    right: -7 - DOCK_SWAP_BORDER,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 2,
  },
  soonLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
});
