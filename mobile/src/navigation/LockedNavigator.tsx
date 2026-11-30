/**
 * LockedNavigator — Phase 3 M3 Commit 2.
 *
 * Native-stack for the locked-but-has-wallet branch
 * (`hasWallet && !isUnlocked`). Starts at UnlockPin. "Use recovery phrase"
 * there continues in this same stack with the import screens of onboarding
 * (ImportPhrase → CreatePin → ConfirmPin): the wallet phase stays `locked`
 * while the owner types the phrase, so backing out before the import is
 * written returns to UnlockPin with the old wallet and PIN working. A
 * finished import commits the new PIN and replaces the old unlock records,
 * the wallet store refreshes to `unlocked`, and RootNavigator swaps to the
 * unlocked branch.
 *
 * Wrapping the screens in their own stack (instead of rendering them bare
 * under `NavigationContainer`) keeps the `useNavigation` invariant satisfied
 * for every routing branch and aligns with the Onboarding/Tabs pattern.
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import UnlockPinScreen from '../screens/locked/UnlockPinScreen';
import ImportPhraseScreen from '../screens/onboarding/ImportPhraseScreen';
import CreatePinScreen from '../screens/onboarding/CreatePinScreen';
import ConfirmPinScreen from '../screens/onboarding/ConfirmPinScreen';
import type { LockedStackParamList } from './types';

const Stack = createNativeStackNavigator<LockedStackParamList>();

function LockedNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="UnlockPin" component={UnlockPinScreen} />
      <Stack.Screen name="ImportPhrase" component={ImportPhraseScreen} />
      <Stack.Screen name="CreatePin" component={CreatePinScreen} />
      <Stack.Screen name="ConfirmPin" component={ConfirmPinScreen} />
    </Stack.Navigator>
  );
}

export default LockedNavigator;
