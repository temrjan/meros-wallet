/**
 * SettingsScreen — Phase 7.
 *
 * Production settings: Appearance (theme switcher), Security (lock
 * timeout, lock now, biometric opt-in), Smart account (EIP-7702
 * delegation), Privacy (proxy toggle), Advanced (Transaction Inspector)
 * and About (version, privacy link). DEV-only routes preserved under
 * `{__DEV__}` guards.
 *
 * The page sits under the floating dock, so its scroll list ends with the
 * dock clearance (`useDockClearance()`).
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Linking,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Keychain from 'react-native-keychain';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ChevronRight } from 'lucide-react-native';
import { Button, Switch, ThemeSwitcher } from '../../components';
import { SmartAccountSection } from './SmartAccountSection';
import { usePalette } from '../../hooks/usePalette';
import { useWalletStore } from '../../stores/walletStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { usePinSetupStore } from '../../stores/pinSetupStore';
import { getWalletHandle } from '../../lib/walletHandle';
import { useDockClearance } from '../../navigation/dockLayout';
import type { SettingsStackParamList } from '../../navigation/types';

const VERSION = require('../../../package.json').version as string;

const TIMEOUT_OPTIONS = [
  { label: '30 seconds', value: 30 },
  { label: '1 minute', value: 60 },
  { label: '5 minutes', value: 300 },
  { label: 'Never', value: 0 },
] as const;

type Nav = NativeStackNavigationProp<SettingsStackParamList, 'SettingsMain'>;

function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const dockClearance = useDockClearance();
  const navigation = useNavigation<Nav>();
  const p = usePalette();
  const forcePhase = useWalletStore((s) => s._qaForcePhase);

  const { lockTimeoutSec, setLockTimeoutSec, proxyEnabled, setProxyEnabled } =
    useSettingsStore();

  // Biometric unlock (finding #11). Enabled by default (`null` or `true`) when
  // the device has enrolled biometry; switching off persists `false` so the
  // lock screen uses PIN-only entry with no system dialog.
  const biometricOptIn = usePinSetupStore((s) => s.biometricOptIn);
  const setBiometricOptIn = usePinSetupStore((s) => s.setBiometricOptIn);
  const [biometryAvailable, setBiometryAvailable] = useState(false);

  useEffect(() => {
    Keychain.getSupportedBiometryType()
      .then((type) => setBiometryAvailable(type !== null))
      .catch(() => setBiometryAvailable(false));
  }, []);

  const handleLockNow = useCallback(async () => {
    try {
      await getWalletHandle().lockWallet();
      await useWalletStore.getState().refresh();
    } catch {
      // Best-effort lock.
    }
  }, []);

  const handlePrivacyLink = useCallback(() => {
    Linking.openURL(
      'https://github.com/temrjan/rustok/blob/main/PRIVACY.md',
    ).catch(() => {});
  }, []);

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      // eslint-disable-next-line react-native/no-inline-styles -- safe-area insets are dynamic per device.
      contentContainerStyle={{
        paddingTop: insets.top + 16,
        paddingBottom: dockClearance,
        paddingHorizontal: 24,
      }}
    >
      <Text className="text-ink-primary text-2xl font-bold mb-6">
        Settings
      </Text>

      {/* Appearance */}
      <Section title="Appearance">
        <ThemeSwitcher />
      </Section>

      {/* Security */}
      <Section title="Security">
        <Text className="text-ink-muted text-sm mb-2">
          Auto-lock after inactivity
        </Text>
        <View className="flex-row flex-wrap gap-2 mb-4">
          {TIMEOUT_OPTIONS.map((opt) => {
            const active = lockTimeoutSec === opt.value;
            return (
              <TouchableOpacity
                key={opt.value}
                onPress={() => setLockTimeoutSec(opt.value)}
                accessibilityLabel={`Set lock timeout to ${opt.label}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                className={`px-3 py-2 rounded-md border ${
                  active
                    ? 'bg-ink border-ink'
                    : 'bg-surface border-line'
                }`}
              >
                <Text
                  className={`text-sm font-medium ${
                    active ? 'text-paper' : 'text-ink-primary'
                  }`}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Button
          variant="secondary"
          onPress={handleLockNow}
          accessibilityLabel="Lock wallet now"
        >
          Lock now
        </Button>
        <Text className="text-ink-muted text-xs mt-3">
          If your device supports biometrics, you can unlock without entering
          your PIN.
        </Text>

        {/*
          Biometric consent (finding #11). Rendered only where the device can
          actually do it — offering a switch that cannot work is worse than
          offering nothing. Turning it on makes the unlock screen start
          biometry by itself; turning it off leaves PIN-only entry, which
          works on its own and shows no system dialog.
        */}
        {biometryAvailable && (
          <View className="mt-4 flex-row items-center justify-between">
            <Text className="text-ink-primary text-sm">
              Unlock with biometrics
            </Text>
            <Switch
              value={biometricOptIn !== false}
              onValueChange={setBiometricOptIn}
              accessibilityLabel="Unlock with biometrics"
            />
          </View>
        )}
      </Section>

      {/* Smart account (EIP-7702 delegation) */}
      <Section title="Smart account">
        <SmartAccountSection />
      </Section>

      {/* Privacy */}
      <Section title="Privacy">
        <View className="flex-row items-center justify-between py-2">
          <Text className="text-ink-primary text-base">Proxy routing</Text>
          <Switch
            value={proxyEnabled}
            onValueChange={setProxyEnabled}
            accessibilityLabel="Toggle proxy routing"
          />
        </View>
        <Text className="text-ink-muted text-xs mt-1">
          Route RPC calls through Cloudflare Worker proxy
        </Text>
      </Section>

      {/* Advanced */}
      <Section title="Advanced">
        <TouchableOpacity
          onPress={() => navigation.navigate('TransactionInspector')}
          accessibilityLabel="Transaction Inspector"
          accessibilityRole="button"
          className="flex-row items-center justify-between py-2"
        >
          <View className="flex-1 pr-3">
            <Text className="text-ink-primary text-base">
              Transaction Inspector
            </Text>
            <Text className="text-ink-muted text-xs mt-1">
              Check any transaction with TxGuard before you sign it elsewhere.
            </Text>
          </View>
          <ChevronRight color={p.ink.muted} size={16} />
        </TouchableOpacity>
      </Section>

      {/* About */}
      <Section title="About">
        <View className="flex-row items-center justify-between py-2">
          <Text className="text-ink-primary text-base">Version</Text>
          <Text className="text-ink-muted text-sm">{VERSION}</Text>
        </View>
        <TouchableOpacity
          onPress={handlePrivacyLink}
          accessibilityLabel="Open privacy policy"
          accessibilityRole="link"
          className="py-2"
        >
          <Text className="text-accent-ink text-base">
            Privacy Policy
          </Text>
        </TouchableOpacity>
      </Section>

      {__DEV__ && (
        <>
          <Section title="Developer">
            <View className="gap-2">
              <Button
                variant="secondary"
                onPress={() => navigation.navigate('__DevHarness')}
                accessibilityLabel="Open FFI DevHarness"
              >
                Open FFI DevHarness
              </Button>
              <Button
                variant="secondary"
                onPress={() => navigation.navigate('__ComponentsScreen')}
                accessibilityLabel="Open Components Screen"
              >
                Open Components Screen
              </Button>
            </View>
          </Section>

          <Section title="Dev — wallet state">
            <View className="gap-2">
              <Button
                variant="secondary"
                size="sm"
                onPress={() => forcePhase('no_wallet')}
                accessibilityLabel="Set wallet phase to no_wallet"
              >
                No wallet
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => forcePhase('locked')}
                accessibilityLabel="Set wallet phase to locked"
              >
                Locked
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => forcePhase('unlocked')}
                accessibilityLabel="Set wallet phase to unlocked"
              >
                Unlocked
              </Button>
            </View>
          </Section>
        </>
      )}
    </ScrollView>
  );
}

/** Reusable section wrapper with title and divider. */
function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View className="mb-6">
      <Text className="text-ink-muted text-xs uppercase mb-3">{title}</Text>
      {children}
    </View>
  );
}

export default SettingsScreen;
