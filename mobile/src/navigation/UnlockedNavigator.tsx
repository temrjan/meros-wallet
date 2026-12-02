/**
 * UnlockedNavigator — Phase 4 M4.2.
 *
 * Root-level stack for the `phase === 'unlocked'` branch. Wraps the
 * existing `TabsNavigator` plus а modal `Stack.Group` housing
 * `BackupPhraseNavigator` so HomeBanner CTA can navigate `'BackupPhrase'`
 * → modal presentation above Tabs.
 *
 * Two `Stack.Group`s rather than separate navigators: keeps tab UI
 * persistent under the modal, and lets QuizScreen's
 * `CommonActions.reset({routes:[{name:'Tabs'}]})` dispatch resolve here
 * (the modal is dismissed; Tabs surface remains).
 *
 * **Backup prompt after wallet creation.** The create-wallet commit sets
 * `onboardingStore.promptBackupOnUnlock`. This navigator reads the request
 * when it mounts and, if set, starts its stack at the backup modal
 * (`BackupPhrase`, whose first screen is `KeepItSafe`); the request is
 * cleared on commit. Every exit from the modal resets this stack to Tabs.
 * A later lock → unlock remounts the navigator with the request already
 * cleared, so the modal is not opened again.
 *
 * The initial route is chosen declaratively rather than by a `navigate`
 * from a screen effect: when this navigator replaces the onboarding one
 * inside the running NavigationContainer, its own mount effect re-commits
 * the render-time state and would overwrite such a `navigate`.
 *
 * @see mobile/src/navigation/RootNavigator.tsx (consumer)
 */

import React, { useEffect, useState } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import TabsNavigator from './TabsNavigator';
import BackupPhraseNavigator from './BackupPhraseNavigator';
import ReceiveScreen from '../screens/wallet/ReceiveScreen';
import SendScreen from '../screens/wallet/SendScreen';
import ScanScreen from '../screens/wallet/ScanScreen';
import ConfirmSendScreen from '../screens/wallet/ConfirmSendScreen';
import RecentActivityScreen from '../screens/wallet/RecentActivityScreen';
import { useOnboardingStore } from '../stores/onboardingStore';
import type { UnlockedParamList } from './types';

const Stack = createNativeStackNavigator<UnlockedParamList>();

function UnlockedNavigator() {
  // Read (not consume) during render so a double render sees the same
  // answer; the request is cleared once this mount is committed.
  const [openBackupFirst] = useState(
    () => useOnboardingStore.getState().promptBackupOnUnlock,
  );
  useEffect(() => {
    if (openBackupFirst) {
      useOnboardingStore.getState().consumePromptBackupOnUnlock();
    }
  }, [openBackupFirst]);

  return (
    <Stack.Navigator
      initialRouteName={openBackupFirst ? 'BackupPhrase' : 'Tabs'}
      screenOptions={{ headerShown: false }}
    >
      <Stack.Group>
        <Stack.Screen name="Tabs" component={TabsNavigator} />
        <Stack.Screen name="Receive" component={ReceiveScreen} />
        <Stack.Screen name="Send" component={SendScreen} />
        <Stack.Screen name="Scan" component={ScanScreen} />
        <Stack.Screen name="ConfirmSend" component={ConfirmSendScreen} />
        <Stack.Screen name="RecentActivity" component={RecentActivityScreen} />
      </Stack.Group>
      <Stack.Group screenOptions={{ presentation: 'modal' }}>
        <Stack.Screen name="BackupPhrase" component={BackupPhraseNavigator} />
      </Stack.Group>
    </Stack.Navigator>
  );
}

export default UnlockedNavigator;
