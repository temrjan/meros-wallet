/**
 * OnboardingNavigator — native-stack for the no-wallet branch
 * (`phase === 'no_wallet'`).
 *
 * Create: Welcome → CreatePin → ConfirmPin. Import: Welcome → ImportPhrase
 * → CreatePin → ConfirmPin. The recovery-phrase screens are deliberately
 * absent: the phrase is never revealed before the first unlock. After the
 * create commit the wallet is unlocked, `RootNavigator` swaps to
 * `UnlockedNavigator`, and that navigator opens the backup modal
 * (`BackupPhraseNavigator`, starting at KeepItSafe).
 *
 * Stack header hidden — each screen renders its own layout (matches Phase 3
 * M3 tab-screen convention).
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import WelcomeScreen from '../screens/onboarding/WelcomeScreen';
import CreatePinScreen from '../screens/onboarding/CreatePinScreen';
import ConfirmPinScreen from '../screens/onboarding/ConfirmPinScreen';
import ImportPhraseScreen from '../screens/onboarding/ImportPhraseScreen';
import type { OnboardingStackParamList } from './types';

const Stack = createNativeStackNavigator<OnboardingStackParamList>();

function OnboardingNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, gestureEnabled: true }}>
      <Stack.Screen name="Welcome" component={WelcomeScreen} />
      <Stack.Screen name="CreatePin" component={CreatePinScreen} />
      <Stack.Screen name="ConfirmPin" component={ConfirmPinScreen} />
      <Stack.Screen name="ImportPhrase" component={ImportPhraseScreen} />
    </Stack.Navigator>
  );
}

export default OnboardingNavigator;
