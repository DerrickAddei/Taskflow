import React, { useState } from 'react';
import { SafeAreaView } from 'react-native';
import CategorySelectorScreen from '@/screens/CategorySelectorScreen';
import AssignmentListScreen from '@/screens/AssignmentListScreen';
import TimeBlockSettingsScreen from '@/screens/TimeBlockSettingsScreen';

type Screen = 'categorySelector' | 'list' | 'timeBlocks';

export default function App() {
  const [screen, setScreen] = useState<Screen>('categorySelector');

  return (
    <SafeAreaView style={{ flex: 1 }}>
      {screen === 'categorySelector' && (
        // Saving no longer navigates to 'list' — this is a deliberate
        // reversal of what I wired last turn. CategorySelectorScreen IS
        // Home, so closing its form (which it already does on save)
        // already leaves the user there — no cross-screen jump needed.
        <CategorySelectorScreen onSaved={() => {}} onViewAgenda={() => setScreen('list')} />
      )}
      {screen === 'list' && (
        <AssignmentListScreen
          onOpenTimeBlocks={() => setScreen('timeBlocks')}
          onAddPress={() => setScreen('categorySelector')}
          onBackToHome={() => setScreen('categorySelector')}
        />
      )}
      {screen === 'timeBlocks' && <TimeBlockSettingsScreen onBack={() => setScreen('list')} />}
    </SafeAreaView>
  );
}