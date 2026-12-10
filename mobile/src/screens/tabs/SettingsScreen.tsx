/**
 * SettingsScreen — the Settings tab's main page, as grouped cards:
 *
 * - Appearance: `System / Light / Dark`.
 * - Security: biometric unlock (only where the device can do it), the
 *   auto-lock chips `30 s / 1 min / 5 min / Never`, `Lock wallet now`
 *   (`lockWallet()` + `refresh()`), and `Recovery phrase`.
 * - Privacy: `Proxy routing`.
 * - Smart account · EIP-7702: one row per visible network.
 * - Advanced: Transaction Inspector.
 * - About: the installed version, source code, privacy policy.
 *
 * `Recovery phrase` follows the stored backup state of `pinSetupStore`:
 * - backup done or never needed (`phraseBackupPending === false`, which
 *   includes imported wallets): "Backed up", and the row opens nothing —
 *   the one-shot reveal is spent or was never available, and opening the
 *   phrase screen would only hit `MnemonicAlreadyRevealed`;
 * - backup pending: the backup modal at `KeepItSafe`;
 * - backup pending but the phrase is gone (`phraseBackupLost`): "Unavailable —
 *   move funds", and the modal at `ShowPhrase`, which shows the
 *   `reveal_unavailable` warning without another reveal attempt.
 * `BackupPhrase` is a route of the parent `UnlockedNavigator`; the navigate
 * call bubbles up to it, as from `HomeBanner`.
 *
 * DEV-only routes preserved under `{__DEV__}` guards. The page sits under
 * the floating dock, so its scroll list ends with the dock clearance
 * (`useDockClearance()`).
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
import {
  useNavigation,
  type CompositeNavigationProp,
} from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ChevronRight, ExternalLink, Lock } from 'lucide-react-native';
import { Button, Switch, ThemeSwitcher } from '../../components';
import { SmartAccountSection } from './SmartAccountSection';
import { usePalette } from '../../hooks/usePalette';
import { useWalletStore } from '../../stores/walletStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { usePinSetupStore } from '../../stores/pinSetupStore';
import { formatAppVersion, getInstalledAppVersion } from '../../lib/appVersion';
import { getWalletHandle } from '../../lib/walletHandle';
import { useDockClearance } from '../../navigation/dockLayout';
import type {
  BackupPhraseStackParamList,
  SettingsStackParamList,
  TabsParamList,
  UnlockedParamList,
} from '../../navigation/types';

const SOURCE_CODE_URL = 'https://github.com/temrjan/meros-wallet';
const PRIVACY_POLICY_URL = 'https://github.com/temrjan/meros-wallet/blob/main/PRIVACY.md';

const TIMEOUT_OPTIONS = [
  { label: '30 s', spoken: '30 seconds', value: 30 },
  { label: '1 min', spoken: '1 minute', value: 60 },
  { label: '5 min', spoken: '5 minutes', value: 300 },
  { label: 'Never', spoken: 'Never', value: 0 },
] as const;

type Nav = CompositeNavigationProp<
  NativeStackNavigationProp<SettingsStackParamList, 'SettingsMain'>,
  CompositeNavigationProp<
    BottomTabNavigationProp<TabsParamList, 'Settings'>,
    NativeStackNavigationProp<UnlockedParamList>
  >
>;

type Tone = 'ok' | 'warn' | 'danger';

interface RecoveryRow {
  status: string;
  badge: string;
  tone: Tone;
  /** The backup screen the row opens, or `undefined` when it opens nothing. */
  opens: keyof BackupPhraseStackParamList | undefined;
}

/** The `Recovery phrase` row for the stored backup state. */
function recoveryRow(pending: boolean, lost: boolean): RecoveryRow {
  if (!pending) {
    return { status: 'Backed up', badge: 'OK', tone: 'ok', opens: undefined };
  }
  if (lost) {
    return {
      status: 'Unavailable — move funds',
      badge: 'Danger',
      tone: 'danger',
      opens: 'ShowPhrase',
    };
  }
  return {
    status: 'Not backed up yet',
    badge: 'Action needed',
    tone: 'warn',
    opens: 'KeepItSafe',
  };
}

const BADGE_CLASSES: Record<Tone, { box: string; text: string }> = {
  ok: { box: 'bg-semantic-success/15', text: 'text-semantic-success' },
  warn: { box: 'bg-semantic-warn/15', text: 'text-semantic-warn' },
  danger: { box: 'bg-semantic-danger/15', text: 'text-semantic-danger' },
};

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

  const phraseBackupPending = usePinSetupStore((s) => s.phraseBackupPending);
  const phraseBackupLost = usePinSetupStore((s) => s.phraseBackupLost);
  const recovery = recoveryRow(phraseBackupPending === true, phraseBackupLost === true);

  // `undefined` while loading, `null` when the platform has no source.
  const [version, setVersion] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    Keychain.getSupportedBiometryType()
      .then((type) => setBiometryAvailable(type !== null))
      .catch(() => setBiometryAvailable(false));
  }, []);

  useEffect(() => {
    let active = true;
    getInstalledAppVersion()
      .then((v) => {
        if (active) setVersion(v === undefined ? null : formatAppVersion(v));
      })
      .catch(() => {
        if (active) setVersion(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLockNow = useCallback(async () => {
    try {
      await getWalletHandle().lockWallet();
      await useWalletStore.getState().refresh();
    } catch {
      // Best-effort lock.
    }
  }, []);

  const openUrl = useCallback((url: string) => {
    Linking.openURL(url).catch(() => {});
  }, []);

  const recoveryTarget = recovery.opens;
  const badge = BADGE_CLASSES[recovery.tone];

  return (
    // The top inset pads the screen, not the scroll content: content that
    // scrolls up is clipped below the status bar instead of sliding under it.
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top + 16 }}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: dockClearance }}
      >
        <Text className="text-ink-primary font-serif-medium text-[30px] mx-5 mb-2">
          Settings
        </Text>

        <Section title="Appearance">
          <View className="p-2.5">
            <ThemeSwitcher />
          </View>
        </Section>

        <Section title="Security">
          {/*
            Biometric consent (finding #11). Rendered only where the device can
            actually do it — offering a switch that cannot work is worse than
            offering nothing. Turning it on makes the unlock screen start
            biometry by itself; turning it off leaves PIN-only entry, which
            works on its own and shows no system dialog.
          */}
          {biometryAvailable && (
            <View className="flex-row items-center justify-between border-b border-line px-4 py-3.5">
              <Text className="text-ink-primary text-[14.5px] flex-1 mr-3">
                Unlock with biometrics
              </Text>
              <Switch
                value={biometricOptIn !== false}
                onValueChange={setBiometricOptIn}
                accessibilityLabel="Unlock with biometrics"
              />
            </View>
          )}

          <View className="border-b border-line px-4 py-3.5">
            <Text className="text-ink-primary text-[14.5px] mb-2">
              Auto-lock after inactivity
            </Text>
            <View className="flex-row gap-1.5">
              {TIMEOUT_OPTIONS.map((opt) => {
                const active = lockTimeoutSec === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => setLockTimeoutSec(opt.value)}
                    accessibilityLabel={`Set lock timeout to ${opt.spoken}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    className={`flex-1 items-center rounded-rw-sm border py-2 ${
                      active ? 'bg-ink border-ink' : 'bg-surface border-line'
                    }`}
                  >
                    <Text
                      className={`text-sm font-semibold ${
                        active ? 'text-paper' : 'text-ink-primary'
                      }`}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <TouchableOpacity
            onPress={() => {
              handleLockNow().catch(() => undefined);
            }}
            accessibilityLabel="Lock wallet now"
            accessibilityRole="button"
            className="flex-row items-center justify-between border-b border-line px-4 py-3.5"
          >
            <Text className="text-ink-primary text-[14.5px]">Lock wallet now</Text>
            <Lock color={p.ink.muted} size={18} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={
              recoveryTarget === undefined
                ? undefined
                : () => navigation.navigate('BackupPhrase', { screen: recoveryTarget })
            }
            disabled={recoveryTarget === undefined}
            accessibilityLabel={`Recovery phrase, ${recovery.status}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: recoveryTarget === undefined }}
            className="flex-row items-center justify-between px-4 py-3.5"
          >
            <View className="flex-1 mr-3">
              <Text className="text-ink-primary text-[14.5px]">Recovery phrase</Text>
              <Text className="text-ink-muted text-xs mt-0.5">{recovery.status}</Text>
            </View>
            <View className={`rounded-rw-pill px-2.5 py-1 ${badge.box}`}>
              <Text className={`text-xs font-semibold ${badge.text}`}>{recovery.badge}</Text>
            </View>
          </TouchableOpacity>
        </Section>
        <Text className="text-ink-muted text-xs mx-5 -mt-2 mb-3">
          If your device supports biometrics, you can unlock without entering
          your PIN.
        </Text>

        <Section title="Privacy">
          <View className="flex-row items-center justify-between px-4 py-3.5">
            <View className="flex-1 mr-3">
              <Text className="text-ink-primary text-[14.5px]">Proxy routing</Text>
              <Text className="text-ink-muted text-xs mt-0.5">
                Hide your IP address from RPC nodes and explorers by routing
                requests through the Meros Wallet relay on Cloudflare. Cloudflare
                itself sees your IP address and your wallet address.
              </Text>
            </View>
            <Switch
              value={proxyEnabled}
              onValueChange={setProxyEnabled}
              accessibilityLabel="Toggle proxy routing"
            />
          </View>
        </Section>

        <Section title="Smart account · EIP-7702">
          <View className="px-4 py-3">
            <SmartAccountSection />
          </View>
        </Section>

        <Section title="Advanced">
          <TouchableOpacity
            onPress={() => navigation.navigate('TransactionInspector')}
            accessibilityLabel="Transaction Inspector"
            accessibilityRole="button"
            className="flex-row items-center justify-between px-4 py-3.5"
          >
            <View className="flex-1 pr-3">
              <Text className="text-ink-primary text-[14.5px]">
                Transaction Inspector
              </Text>
              <Text className="text-ink-muted text-xs mt-0.5">
                Check any transaction with TxGuard before you sign it elsewhere.
              </Text>
            </View>
            <ChevronRight color={p.ink.muted} size={16} />
          </TouchableOpacity>
        </Section>

        <Section title="About">
          <View className="flex-row items-center justify-between border-b border-line px-4 py-3.5">
            <Text className="text-ink-primary text-[14.5px]">Version</Text>
            <Text accessibilityLabel="App version" className="text-ink-muted text-sm font-mono">
              {version === undefined ? '…' : version ?? 'Unknown'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => openUrl(SOURCE_CODE_URL)}
            accessibilityLabel="Open source code"
            accessibilityRole="link"
            className="flex-row items-center justify-between border-b border-line px-4 py-3.5"
          >
            <Text className="text-ink-primary text-[14.5px]">Source code</Text>
            <ExternalLink color={p.ink.muted} size={16} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => openUrl(PRIVACY_POLICY_URL)}
            accessibilityLabel="Open privacy policy"
            accessibilityRole="link"
            className="flex-row items-center justify-between px-4 py-3.5"
          >
            <Text className="text-ink-primary text-[14.5px]">Privacy policy</Text>
            <ExternalLink color={p.ink.muted} size={16} />
          </TouchableOpacity>
        </Section>

        {__DEV__ && (
          <>
            <Section title="Developer">
              <View className="gap-2 p-3">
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
              <View className="gap-2 p-3">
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
    </View>
  );
}

/** A titled card of rows. */
function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View className="mb-3.5">
      <Text className="font-mono text-[10.5px] font-semibold uppercase tracking-widest text-ink-3 mx-5 mt-3.5 mb-1.5">
        {title}
      </Text>
      <View className="mx-4 overflow-hidden rounded-[22px] border border-line bg-surface">
        {children}
      </View>
    </View>
  );
}

export default SettingsScreen;
