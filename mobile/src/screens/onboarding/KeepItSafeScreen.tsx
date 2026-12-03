/**
 * KeepItSafeScreen — first screen of the backup modal
 * (`BackupPhraseNavigator`), shown after the wallet is unlocked.
 *
 * Acknowledgement gate before phrase reveal. User must toggle three
 * Switch checkboxes к `true` for the Continue button to enable. Continue
 * → ShowPhrase, which spends the one-shot reveal.
 *
 * `Skip for now — remind me later` is the only way to defer the backup.
 * It closes the modal back to Tabs before ShowPhrase mounts, so nothing is
 * revealed and `phraseBackupPending` stays `true` (the HomeBanner keeps
 * asking). Android hardware back takes the same exit: the phrase is not on
 * screen yet, so leaving is safe. It is bound explicitly because after
 * wallet creation the modal is the root of the unlocked stack, where a
 * default back would close the app instead.
 *
 * Per design doc § 4.2:
 *   - State shape: `acknowledgements: { phrase, control, never }` (local
 *     `useState`, not persisted)
 *   - Validation: Continue disabled until all 3 `true`
 *   - a11y: каждый Switch `accessibilityLabel="Acknowledgement N: <copy>"`;
 *     Continue Button surfaces disabled state via `accessibilityState`
 *     (handled by Button component).
 *   - Lock-back allowed.
 *
 * Switch component's underlying RN core Switch announces value through
 * the `switch` role — explicit `accessibilityState.checked` deferred
 * (Phase 3 Switch wrapper exposes only `disabled` в a11y state). RN
 * Switch role auto-announces «on/off» к VoiceOver/TalkBack, satisfying
 * the practical UX. Adding `checked` к Switch wrapper а later cleanup
 * (M5 a11y polish).
 */

import React, { useCallback, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CommonActions,
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, Switch } from '../../components';
import type { BackupPhraseStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<BackupPhraseStackParamList, 'KeepItSafe'>;

interface Acknowledgements {
  phrase: boolean;
  control: boolean;
  never: boolean;
}

const INITIAL_ACKS: Acknowledgements = {
  phrase: false,
  control: false,
  never: false,
};

interface RuleRow {
  key: keyof Acknowledgements;
  copy: string;
  index: number;
}

const RULES: readonly RuleRow[] = [
  {
    key: 'phrase',
    copy: 'Your phrase is the only way to recover your wallet',
    index: 1,
  },
  {
    key: 'control',
    copy: 'Anyone with the phrase controls your funds',
    index: 2,
  },
  {
    key: 'never',
    copy: 'Meros Wallet will never ask for your phrase',
    index: 3,
  },
];

function KeepItSafeScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const [acks, setAcks] = useState<Acknowledgements>(INITIAL_ACKS);

  const toggle = (key: keyof Acknowledgements) => {
    setAcks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const allChecked = acks.phrase && acks.control && acks.never;

  // Close the modal back to Tabs. `Tabs` is not a route of this stack, so
  // the reset bubbles up to UnlockedNavigator (same as QuizScreen's pass).
  const skipForNow = useCallback(() => {
    navigation.dispatch(
      CommonActions.reset({ index: 0, routes: [{ name: 'Tabs' }] }),
    );
  }, [navigation]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        skipForNow();
        return true;
      });
      return () => sub.remove();
    }, [skipForNow]),
  );

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      // eslint-disable-next-line react-native/no-inline-styles -- safe-area insets are dynamic per device.
      contentContainerStyle={{
        paddingTop: insets.top + 24,
        paddingBottom: insets.bottom + 32,
        paddingHorizontal: 24,
      }}
    >
      <Text
        className="text-ink-primary text-2xl font-bold mb-2"
        accessibilityRole="header"
      >
        Keep it safe
      </Text>
      <Text className="text-ink-muted text-sm mb-8">
        Before we show your recovery phrase, please confirm you understand
        the rules below.
      </Text>

      <View className="gap-5 mb-10">
        {RULES.map((rule) => (
          <View key={rule.key} className="flex-row items-start gap-3">
            <Switch
              value={acks[rule.key]}
              onValueChange={() => toggle(rule.key)}
              accessibilityLabel={`Acknowledgement ${rule.index}: ${rule.copy}`}
            />
            <Text className="text-ink-primary text-base flex-1">
              {rule.copy}
            </Text>
          </View>
        ))}
      </View>

      <View className="gap-3">
        <Button
          variant="primary"
          size="lg"
          disabled={!allChecked}
          onPress={() => navigation.navigate('ShowPhrase')}
          accessibilityLabel="Continue to recovery phrase"
        >
          Continue
        </Button>
        <Button
          variant="ghost"
          size="lg"
          onPress={skipForNow}
          accessibilityLabel="Skip for now — remind me later"
        >
          Skip for now — remind me later
        </Button>
      </View>
    </ScrollView>
  );
}

export default KeepItSafeScreen;
