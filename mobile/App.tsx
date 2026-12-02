/**
 * Rustok Wallet — mobile app shell.
 *
 * Provider stack (outermost → innermost):
 *   ThemeProvider             — pushes themeStore.mode to NativeWind
 *   GestureHandlerRootView    — required by react-native-gesture-handler / bottom-sheet
 *   BottomSheetModalProvider  — gorhom v5 modal portal host
 *   SafeAreaProvider          — device insets for safe-area aware layouts
 *     <StatusBar />
 *     <AppShell />            — NavigationContainer + RootNavigator
 *     <ToastProvider />       — react-native-toast-message singleton overlay
 *
 * M4 C1 Worklets attempt: Worklets native bridge initialized at the
 * `index.js` entry point (see `import 'react-native-worklets'` there).
 * Hypothesis: previous Worklets init failure (incident doc) was caused
 * by `react-native-worklets` and `react-native-reanimated` not being
 * declared as explicit `mobile/package.json` dependencies — autolinking
 * skipped the workspace-hoisted packages. Both are now explicit deps
 * (M4 C1 attempt). If smoke confirms, this restoration stays.
 */

// Side-effect imports — order matters:
// 1. react-native-gesture-handler — required on Android for system back gesture
//    and native handler registration.
// 2. global.css — NativeWind v4 entry; must execute before any className usage.
import 'react-native-gesture-handler';
import './global.css';

import React, { useEffect } from 'react';
import {
  StatusBar,
  StyleSheet,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { ThemeProvider } from './src/components/ThemeProvider';
import { ToastProvider } from './src/components';
import AppShell from './src/navigation/AppShell';
import { useWalletStore } from './src/stores/walletStore';
import { useNetworkStore } from './src/stores/networkStore';
import { useSettingsStore } from './src/stores/settingsStore';
import { getWalletHandle } from './src/lib/walletHandle';
import { noteUserInteraction, useAutoLock } from './src/hooks/useAutoLock';

/**
 * Lock Rust, then let the store follow it. Re-reads the phase: the check may
 * fire after the wallet was locked some other way.
 */
function lockUnlockedWallet(): void {
  if (useWalletStore.getState().phase !== 'unlocked') return;
  getWalletHandle()
    .lockWallet()
    .catch(() => undefined)
    .then(() => {
      useWalletStore.getState().refresh().catch(() => undefined);
    });
}

function App() {
  const isDarkMode = useColorScheme() === 'dark';

  // M4 C3 init flow: fire both bridge hydrations on mount.
  // walletStore default phase = 'loading' → RootNavigator renders
  // <SplashScreen /> until hydrate() resolves. networkStore renders
  // its persisted chainId immediately and overwrites it once the
  // bridge confirms the live value.
  //
  // Both `hydrate()` bodies catch their own errors and update store
  // state; the `.catch()` here is a defensive no-op for any future
  // bare throw and to satisfy the lint rule against floating Promises.
  // M4 C3 init flow: fire both bridge hydrations on mount.
  useEffect(() => {
    useWalletStore
      .getState()
      .hydrate()
      .catch(() => undefined);
    useNetworkStore
      .getState()
      .hydrate()
      .catch(() => undefined);
    useSettingsStore
      .getState()
      .hydrate()
      .catch(() => undefined);
  }, []);

  // The Rust side keeps the selected chain in memory only, and
  // `unlockWallet` drops it. The mount hydration above is the only other
  // place that pushes the persisted chain back into Rust — and it runs
  // before the PIN screen, so without this every unlock left Rust without
  // a chain: `previewSend` failed with a routing error while the badge
  // still read the chain the user had picked. Re-pushing on the phase
  // transition covers every unlock path (PIN, biometric, onboarding) in
  // one place rather than per-screen. `hydrate()` is idempotent, so the
  // overlap with the mount call on an already-unlocked boot is harmless.
  const phase = useWalletStore((s) => s.phase);
  useEffect(() => {
    if (phase !== 'unlocked') return;
    useNetworkStore
      .getState()
      .hydrate()
      .catch(() => undefined);
  }, [phase]);

  // Auto-lock while the wallet is unlocked: foreground inactivity and the
  // return from the background, both by the user-selected timeout. The rule
  // itself lives in `useAutoLock`, shared with the PIN screen's question.
  useAutoLock(phase === 'unlocked', lockUnlockedWallet);

  return (
    <ThemeProvider>
      <View
        testID="inactivity-root"
        style={styles.rootFlex}
        onStartShouldSetResponderCapture={() => {
          noteUserInteraction();
          return false;
        }}
      >
        <GestureHandlerRootView style={styles.rootFlex}>
          <BottomSheetModalProvider>
            <SafeAreaProvider>
              <StatusBar
                barStyle={isDarkMode ? 'light-content' : 'dark-content'}
              />
              <AppShell />
              <ToastProvider />
            </SafeAreaProvider>
          </BottomSheetModalProvider>
        </GestureHandlerRootView>
      </View>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  rootFlex: {
    flex: 1,
  },
});

export default App;
