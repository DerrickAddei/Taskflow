import React, { useEffect, useRef, useState } from 'react';
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';
import CategorySelectorScreen from '@/screens/CategorySelectorScreen';
import AssignmentListScreen from '@/screens/AssignmentListScreen';
import TimeBlockSettingsScreen from '@/screens/TimeBlockSettingsScreen';
import { initDatabase } from '@/storage/database';

type Screen = 'categorySelector' | 'list' | 'timeBlocks';
type DatabaseStatus =
  | { state: 'initializing' }
  | { state: 'ready' }
  | { state: 'error'; message: string };

export default function App() {
  const [screen, setScreen] = useState<Screen>('categorySelector');
  const [databaseStatus, setDatabaseStatus] = useState<DatabaseStatus>({ state: 'initializing' });
  const initializationStarted = useRef(false);

  useEffect(() => {
    if (initializationStarted.current) return;
    initializationStarted.current = true;

    try {
      initDatabase();
      setDatabaseStatus({ state: 'ready' });
    } catch (error) {
      setDatabaseStatus({
        state: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, []);

  if (databaseStatus.state !== 'ready') {
    return (
      <SafeAreaView style={styles.statusContainer}>
        <View>
          <Text style={styles.statusTitle}>
            {databaseStatus.state === 'error' ? 'TaskFlow could not start' : 'Starting TaskFlow'}
          </Text>
          <Text style={styles.statusMessage}>
            {databaseStatus.state === 'error'
              ? `The local database could not be initialized: ${databaseStatus.message}`
              : 'Initializing the local database…'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      {screen === 'categorySelector' && (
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

const styles = StyleSheet.create({
  statusContainer: { flex: 1, justifyContent: 'center', padding: 24 },
  statusTitle: { fontSize: 20, fontWeight: '700', marginBottom: 8 },
  statusMessage: { fontSize: 15 },
});