/**
 * BackupPhraseNavigator — the only stack in which the recovery phrase is
 * shown.
 *
 * Modal native-stack mounted above Tabs in the unlocked state by
 * `UnlockedNavigator`. Entry points:
 *   - `KeepItSafe` — opened automatically right after a new wallet is
 *     created, and from the HomeBanner while the backup is pending. Its
 *     `Skip for now` closes the modal before `ShowPhrase` mounts, so
 *     deferring never spends the one-shot reveal.
 *   - `ShowPhrase` — opened directly from the HomeBanner once the phrase is
 *     known to be gone; it then renders the `reveal_unavailable` warning.
 *
 * `gestureEnabled: false` keeps the sheet from being swiped away; once the
 * words are on screen, `ShowPhrase` and `Quiz` also consume Android
 * hardware back (see those screens).
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import KeepItSafeScreen from '../screens/onboarding/KeepItSafeScreen';
import ShowPhraseScreen from '../screens/onboarding/ShowPhraseScreen';
import QuizScreen from '../screens/onboarding/QuizScreen';
import type { BackupPhraseStackParamList } from './types';

const Stack = createNativeStackNavigator<BackupPhraseStackParamList>();

function BackupPhraseNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        gestureEnabled: false,
      }}
    >
      <Stack.Screen name="KeepItSafe" component={KeepItSafeScreen} />
      <Stack.Screen name="ShowPhrase" component={ShowPhraseScreen} />
      <Stack.Screen name="Quiz" component={QuizScreen} />
    </Stack.Navigator>
  );
}

export default BackupPhraseNavigator;
