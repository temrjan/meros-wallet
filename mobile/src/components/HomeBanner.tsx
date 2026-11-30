/**
 * HomeBanner — Phase 4 M4.2.
 *
 * Recovery CTA rendered on `WalletScreen` when `phraseBackupPending`
 * is truthy and the wallet is unlocked. Two variants, chosen by
 * `phraseBackupLost`:
 *   - `false` (amber, warn tint): the backup is still possible —
 *     "Back up your recovery phrase" → backup modal at `KeepItSafe`.
 *   - `true` (danger tint): the one-shot reveal is spent and the backup
 *     was never confirmed — "This wallet has no recovery phrase" with the
 *     advice to move funds; tapping opens `ShowPhrase`, which renders the
 *     `reveal_unavailable` warning without another reveal attempt.
 *
 * Per design § 4.9 — visibility predicate combines BOTH stores:
 *   - `pinSetupStore.phraseBackupPending === true` AND
 *   - `walletStore.phase === 'unlocked'`
 * The phase guard is defensive: HomeBanner mounts inside
 * `WalletScreen`, which is only reachable under the unlocked branch
 * of RootNavigator, so the second predicate should always hold —
 * keeping the explicit check avoids а silent broken state if the
 * navigator hierarchy is ever refactored.
 *
 * NOT dismissible per design § 4.9 line 399 — the only path to make
 * it disappear is а completed Quiz pass clearing the flag.
 *
 * Navigation: the CTA dispatches `navigate('BackupPhrase', { screen })`.
 * The composite navigation type covers BOTH the inner TabsNavigator
 * (current navigator context: WalletScreen lives in Tabs/Wallet) AND the
 * parent UnlockedNavigator (which holds the BackupPhrase modal group).
 * Both segments are needed because `BackupPhrase` is а route на parent,
 * not on Tabs itself.
 */

import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from './Button';
import { usePinSetupStore } from '../stores/pinSetupStore';
import { useWalletStore } from '../stores/walletStore';
import type {
  TabsParamList,
  UnlockedParamList,
} from '../navigation/types';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<TabsParamList, 'Wallet'>,
  NativeStackNavigationProp<UnlockedParamList>
>;

const LOST_TITLE = 'This wallet has no recovery phrase';
const LOST_SUBTITLE = 'Move your funds to another wallet before resetting.';

export function HomeBanner() {
  const phraseBackupPending = usePinSetupStore((s) => s.phraseBackupPending);
  const phraseBackupLost = usePinSetupStore((s) => s.phraseBackupLost);
  const phase = useWalletStore((s) => s.phase);
  const navigation = useNavigation<Nav>();

  if (!phraseBackupPending || phase !== 'unlocked') {
    return null;
  }

  if (phraseBackupLost) {
    return (
      <Pressable
        onPress={() =>
          navigation.navigate('BackupPhrase', { screen: 'ShowPhrase' })
        }
        accessibilityRole="button"
        accessibilityLabel={`${LOST_TITLE}. ${LOST_SUBTITLE}`}
        className="mx-4 mb-4 rounded-rw-md border border-semantic-danger/45 bg-semantic-danger/15 p-4"
      >
        <Text className="text-ink-primary text-base font-semibold mb-1">
          {LOST_TITLE}
        </Text>
        <Text className="text-ink-muted text-sm">{LOST_SUBTITLE}</Text>
      </Pressable>
    );
  }

  return (
    <View
      accessibilityRole="alert"
      className="mx-4 mb-4 rounded-rw-md border border-semantic-warn/45 bg-semantic-warn/15 p-4"
    >
      <Text className="text-ink-primary text-base font-semibold mb-2">
        Back up your recovery phrase
      </Text>
      <Text className="text-ink-muted text-sm mb-3">
        Your wallet is fully usable, but if you lose your device you cannot
        recover funds without the recovery phrase. Back up now — takes 1
        minute.
      </Text>
      <Button
        variant="primary"
        size="md"
        onPress={() =>
          navigation.navigate('BackupPhrase', { screen: 'KeepItSafe' })
        }
        accessibilityLabel="Back up recovery phrase now"
      >
        Back up now
      </Button>
    </View>
  );
}
