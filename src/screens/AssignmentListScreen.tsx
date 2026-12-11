import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Button, FlatList, Alert, StyleSheet, TouchableOpacity } from 'react-native';
import {
  getIncompleteAssignments,
  getCompletedAssignments,
  updateAssignment,
  deleteAssignment,
  getBooleanSetting,
} from '@/storage/database';
import { Assignment } from '@/models/Assignment';
import { sortAssignmentsForDisplay, formatDueBadge } from '@/services/priorityScoring';
import {
  useGoogleAuth,
  syncAssignmentsToCalendar,
  removeAssignmentFromCalendar,
  GoogleReauthRequiredError,
} from '@/services/googleCalendarSync';
import {
  requestNotificationPermissions,
  refreshDailyDigest,
  registerBackgroundDigestRefresh,
} from '@/services/notificationService';
import AcademicFloatingForm from './AcademicFloatingForm';
import SimpleFloatingForm from './SimpleFloatingForm';
import FixedTaskForm from './FixedTaskForm';
import { useAppTheme, ThemeColors } from '@/theme/colors';
import { getCategories } from '@/storage/database';
import { Category as CategoryRecord } from '@/models/Category';

interface AssignmentListScreenProps {
  onOpenTimeBlocks?: () => void;
  /** Add now navigates to CategorySelectorScreen rather than opening a local form. */
  onAddPress: () => void;
  onBackToHome?: () => void;
  onOpenSettings?: () => void;
}

type ViewMode = 'active' | 'completed';

export default function AssignmentListScreen({ onOpenTimeBlocks, onAddPress, onBackToHome, onOpenSettings }: AssignmentListScreenProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [viewMode, setViewMode] = useState<ViewMode>('active');
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [completedAssignments, setCompletedAssignments] = useState<Assignment[]>([]);
  const [syncing, setSyncing] = useState(false);
  // Edit-only now — add goes through onAddPress / CategorySelectorScreen instead.
  const [editFormVisible, setEditFormVisible] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean | null>(null);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const { request, promptAsync, accessToken, signOut } = useGoogleAuth();

  const reload = useCallback(() => {
    setAssignments(sortAssignmentsForDisplay(getIncompleteAssignments()));
    setCompletedAssignments(getCompletedAssignments());
    setCategories(getCategories());
  }, []);

  useEffect(() => {
    reload();
    requestNotificationPermissions().then((granted) => {
      setNotificationsEnabled(granted);
      if (granted) {
        refreshDailyDigest(getIncompleteAssignments);
        registerBackgroundDigestRefresh(getIncompleteAssignments);
      } else {
        Alert.alert(
          'Notifications are off',
          'The 1pm daily digest needs notification permission. You can turn it on in Settings → Notifications → Assignment Tracker.'
        );
      }
    });
  }, [reload]);

  const handleEditPress = (assignment: Assignment) => {
    setEditingAssignment(assignment);
    setEditFormVisible(true);
  };

  const cleanUpCalendarFor = (assignmentId: string) => {
    if (!accessToken) return;
    removeAssignmentFromCalendar(assignmentId).catch(async (e) => {
      if (e instanceof GoogleReauthRequiredError) {
        await signOut();
        Alert.alert('Google Calendar disconnected', 'Please reconnect to keep syncing.');
        return;
      }
      console.warn('Background calendar cleanup failed for', assignmentId, e);
    });
  };

  const handleComplete = (assignment: Assignment) => {
    updateAssignment(assignment.id, { completed: true });
    reload();
    cleanUpCalendarFor(assignment.id);
  };

  const handleDelete = (assignment: Assignment) => {
    Alert.alert('Delete assignment?', `"${assignment.title}" will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteAssignment(assignment.id);
          reload();
          cleanUpCalendarFor(assignment.id);
        },
      },
    ]);
  };

  const performSync = async (list: Assignment[]) => {
    if (!accessToken) {
      Alert.alert('Connect Google Calendar first.');
      return;
    }
    setSyncing(true);
    try {
      const keepPinned = getBooleanSetting('keepManuallyMovedTasksPinned', true);
      const { results, removed } = await syncAssignmentsToCalendar(list, (assignmentId, eventId) => {
        updateAssignment(assignmentId, { googleCalendarEventId: eventId });
      }, new Date(), categories, keepPinned);
      reload();
      const created = results.filter((r) => r.status === 'created' || r.status === 'updated').length;
      const skipped = results.filter((r) => r.status === 'skipped');
      const failed = results.filter((r) => r.status === 'failed');
      let message = `${created} synced.`;
      if (removed) message += `\n${removed} old block(s) cleaned up.`;
      if (skipped.length) message += `\n${skipped.length} skipped: ${skipped.map((r) => r.title).join(', ')}`;
      if (failed.length) message += `\n${failed.length} failed: ${failed.map((r) => `${r.title} (${r.reason})`).join('; ')}`;
      Alert.alert('Sync complete', message);
    } catch (e: any) {
      if (e instanceof GoogleReauthRequiredError) {
        await signOut();
        Alert.alert(
          'Google Calendar disconnected',
          'Your connection expired or was revoked. Tap "Connect Google Calendar" to sign in again.'
        );
      } else {
        Alert.alert('Sync failed', e.message ?? String(e));
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncToCalendar = () => performSync(getIncompleteAssignments()); // sync now internally splits fixed/floating and sorts floating itself

  const handleRestore = (assignment: Assignment) => {
    updateAssignment(assignment.id, { completed: false });
    reload();
    if (accessToken) performSync(getIncompleteAssignments());
  };

  const listData = viewMode === 'active' ? assignments : completedAssignments;
  const categoryFor = (categoryId: string) =>
    categories.find((category) => category.id === categoryId);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        {onBackToHome && (
          <TouchableOpacity onPress={onBackToHome}>
            <Text style={styles.backText}>‹ Back to Home</Text>
          </TouchableOpacity>
        )}
        <Text style={styles.header}>Assignments</Text>
        {onOpenSettings ? (
          <TouchableOpacity onPress={onOpenSettings}>
            <Text style={styles.settingsText}>⚙ Settings</Text>
          </TouchableOpacity>
        ) : <View style={styles.headerSpacer} />}
      </View>

      <View style={styles.tabRow}>
        <TouchableOpacity style={[styles.tab, viewMode === 'active' && styles.tabSelected]} onPress={() => setViewMode('active')}>
          <Text style={[styles.tabText, viewMode === 'active' && styles.tabTextSelected]}>Active</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tab, viewMode === 'completed' && styles.tabSelected]} onPress={() => setViewMode('completed')}>
          <Text style={[styles.tabText, viewMode === 'completed' && styles.tabTextSelected]}>
            Completed ({completedAssignments.length})
          </Text>
        </TouchableOpacity>
      </View>

      {viewMode === 'active' && (
        <>
          <Button title="+ Add Assignment" onPress={onAddPress} color={colors.accent} />
          {onOpenTimeBlocks && <Button title="Do Not Disturb settings" onPress={onOpenTimeBlocks} color={colors.accent} />}
          <Button
            title={accessToken ? 'Re-sync to Google Calendar' : 'Connect Google Calendar'}
            disabled={!request || syncing}
            onPress={() => (accessToken ? handleSyncToCalendar() : promptAsync())}
            color={colors.accent}
          />
        </>
      )}

      <FlatList
        data={listData}
        keyExtractor={(a) => a.id}
        ListEmptyComponent={<Text style={styles.emptyText}>{viewMode === 'active' ? 'No active assignments.' : 'Nothing completed yet.'}</Text>}
        renderItem={({ item }) =>
          viewMode === 'active' ? (
            <View style={styles.row}>
              <View style={styles.rowMain}>
                <Text style={styles.title}>{item.title}</Text>
                {categoryFor(item.categoryId) && (
                  <View style={[styles.categoryBadge, { backgroundColor: categoryFor(item.categoryId)!.color }]}>
                    <Text style={styles.categoryBadgeText}>{categoryFor(item.categoryId)!.name}</Text>
                  </View>
                )}
                <Text style={styles.meta}>
                  {item.taskType === 'fixed'
                    ? `Fixed · ${item.startTime ? new Date(item.startTime).toLocaleString() : ''}`
                    : `${formatDueBadge(item.dueDate)} · ${
                        (categoryFor(item.categoryId)?.formStyle ?? (item.categoryId === 'school' ? 'academic' : 'simple')) === 'academic'
                          ? `Difficulty ${item.difficulty}/5`
                          : `Priority ${item.difficulty}/5`
                      } · ${item.estimatedMinutes}m`}
                </Text>
              </View>
              <View style={styles.actions}>
                <TouchableOpacity onPress={() => handleComplete(item)} style={styles.actionButton}>
                  <Text style={styles.actionText}>✓</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleEditPress(item)} style={styles.actionButton}>
                  <Text style={styles.actionText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleDelete(item)} style={styles.actionButton}>
                  <Text style={[styles.actionText, styles.deleteText]}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.row}>
              <View style={styles.rowMain}>
                <Text style={styles.title}>{item.title}</Text>
                {categoryFor(item.categoryId) && (
                  <View style={[styles.categoryBadge, { backgroundColor: categoryFor(item.categoryId)!.color }]}>
                    <Text style={styles.categoryBadgeText}>{categoryFor(item.categoryId)!.name}</Text>
                  </View>
                )}
                <Text style={styles.meta}>completed {new Date(item.updatedAt).toLocaleDateString()}</Text>
              </View>
              <View style={styles.actions}>
                <TouchableOpacity onPress={() => handleRestore(item)} style={styles.actionButton}>
                  <Text style={styles.actionText}>Restore</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleDelete(item)} style={styles.actionButton}>
                  <Text style={[styles.actionText, styles.deleteText]}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          )
        }
      />

      {editingAssignment?.taskType === 'fixed' && (
        <FixedTaskForm
          visible={editFormVisible}
          categoryId={editingAssignment.categoryId}
          assignment={editingAssignment}
          onClose={() => setEditFormVisible(false)}
          onSaved={reload}
        />
      )}
      {editingAssignment?.taskType === 'floating' &&
        (categoryFor(editingAssignment.categoryId)?.formStyle ?? 'simple') === 'academic' && (
        <AcademicFloatingForm
          visible={editFormVisible}
          categoryId={editingAssignment.categoryId}
          assignment={editingAssignment}
          onClose={() => setEditFormVisible(false)}
          onSaved={reload}
        />
      )}
      {editingAssignment?.taskType === 'floating' &&
        (categoryFor(editingAssignment.categoryId)?.formStyle ?? 'simple') === 'simple' && (
        <SimpleFloatingForm
          visible={editFormVisible}
          categoryId={editingAssignment.categoryId}
          assignment={editingAssignment}
          onClose={() => setEditFormVisible(false)}
          onSaved={reload}
        />
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, paddingTop: 60, paddingHorizontal: 16, backgroundColor: colors.background },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
    backText: { color: colors.accent, fontSize: 16, fontWeight: '600' },
    headerSpacer: { width: 50 },
    header: { fontSize: 24, fontWeight: '600', color: colors.text },
    settingsText: { color: colors.accent, fontWeight: '700', fontSize: 14 },
    tabRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
    tab: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    tabSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
    tabText: { color: colors.text, fontWeight: '600', fontSize: 13 },
    tabTextSelected: { color: colors.accentText },
    emptyText: { color: colors.secondaryText, fontSize: 13, marginTop: 16 },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    rowMain: { flex: 1, paddingRight: 8 },
    title: { fontSize: 16, fontWeight: '500', color: colors.text },
    categoryBadge: { alignSelf: 'flex-start', marginTop: 4, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
    categoryBadgeText: { color: '#FFFFFF', fontWeight: '700', fontSize: 11 },
    meta: { fontSize: 12, color: colors.secondaryText, marginTop: 2 },
    actions: { flexDirection: 'row', gap: 10 },
    actionButton: { paddingVertical: 4, paddingHorizontal: 6 },
    actionText: { color: colors.accent, fontWeight: '600', fontSize: 13 },
    deleteText: { color: colors.danger },
  });
}