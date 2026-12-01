/**
 * TabsNavigator — the two tabs of the unlocked wallet, `Wallet` and
 * `Settings`, drawn by `CustomTabBar` as a floating dock with the round
 * `Swap` button. Each tab screen renders its own layout, so the tab
 * navigator's default header is disabled.
 *
 * Icons come from `lucide-react-native` (peer dep on `react-native-svg`).
 * `color` and `size` are passed in by `CustomTabBar` from the active /
 * inactive theme — never hardcoded here.
 *
 * The dock covers the bottom of the screen, so it is shown only on the
 * Settings main page: a screen opened above it in the Settings stack
 * (`TransactionInspector`, `DelegationConsent`, the DEV routes) has its own
 * Back button and its own bottom actions.
 */

import React from 'react';
import {
  createBottomTabNavigator,
  type BottomTabBarProps,
  type BottomTabNavigationOptions,
} from '@react-navigation/bottom-tabs';
import { getFocusedRouteNameFromRoute, type RouteProp } from '@react-navigation/native';
import { Settings as SettingsIcon, Wallet } from 'lucide-react-native';
import WalletScreen from '../screens/tabs/WalletScreen';
import SettingsStackNavigator from './SettingsStackNavigator';
import { CustomTabBar } from './CustomTabBar';
import type { TabsParamList } from './types';

const Tab = createBottomTabNavigator<TabsParamList>();

// `CustomTabBar` passes `{ focused, color, size }` to `tabBarIcon`.
// Wrappers are defined at module scope so React sees a stable component
// type across re-renders (avoids `react/no-unstable-nested-components`).
type TabBarIconProps = { focused: boolean; color: string; size: number };

const WalletTabIcon = ({ color, size }: TabBarIconProps) => (
  <Wallet color={color} size={size} />
);
const SettingsTabIcon = ({ color, size }: TabBarIconProps) => (
  <SettingsIcon color={color} size={size} />
);

const renderTabBar = (props: BottomTabBarProps) => <CustomTabBar {...props} />;

function settingsOptions({
  route,
}: {
  route: RouteProp<TabsParamList, 'Settings'>;
}): BottomTabNavigationOptions {
  // `undefined` until the stack has state: the main page is showing.
  const nested = getFocusedRouteNameFromRoute(route) ?? 'SettingsMain';
  return {
    tabBarLabel: 'Settings',
    tabBarIcon: SettingsTabIcon,
    tabBarStyle: nested === 'SettingsMain' ? undefined : { display: 'none' },
  };
}

function TabsNavigator() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }} tabBar={renderTabBar}>
      <Tab.Screen
        name="Wallet"
        component={WalletScreen}
        options={{ tabBarLabel: 'Wallet', tabBarIcon: WalletTabIcon }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsStackNavigator}
        options={settingsOptions}
      />
    </Tab.Navigator>
  );
}

export default TabsNavigator;
