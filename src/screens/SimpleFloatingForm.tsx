import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, Platform,
  KeyboardAvoidingView, ScrollView, Alert,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Assignment, Category, Difficulty, NewAssignmentInput, validateNewAssignment } from '@/models/Assignment';
import { createAssignment, updateAssignment } from '@/storage/database';
import { useAppTheme, ThemeColors } from '@/theme/colors';

interface SimpleFloatingFormProps {
  visible: boolean;
  categoryId: Category;
  assignment?: Assignment | null;
  onClose: () => void;
  onSaved: () => void;
}

// Labeled "Priority" here, but stored in the same `difficulty` column
// the Academic form uses — see note in handleSave. 1 = low, 5 = high.
const PRIORITY_OPTIONS: Difficulty[] = [1, 2, 3, 4, 5];

export default function SimpleFloatingForm({ visible, categoryId, assignment, onClose, onSaved }: SimpleFloatingFormProps) {
  const { colors, scheme } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isEditing = !!assignment;

  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState<Date>(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [duration, setDuration] = useState('30');
  const [priority, setPriority] = useState<Difficulty>(3);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (assignment) {
      setTitle(assignment.title);
      setDueDate(assignment.dueDate ? new Date(assignment.dueDate) : new Date());
      setDuration(String(assignment.estimatedMinutes ?? 30));
      setPriority((assignment.difficulty as Difficulty) ?? 3);
    } else {
      setTitle('');
      setDueDate(new Date());
      setDuration('30');
      setPriority(3);
    }
  }, [visible, assignment]);

  const handleSave = () => {
    // Chores default to end-of-day on whatever date is picked — a plain
    // date, not a specific time, fits "due today" better than forcing a
    // time-of-day choice onto a simple task.
    const dueAtEndOfDay = new Date(dueDate);
    dueAtEndOfDay.setHours(23, 59, 0, 0);

    const input: NewAssignmentInput = {
      title: title.trim(),
      categoryId: assignment?.categoryId ?? categoryId,
      taskType: 'floating',
      dueDate: dueAtEndOfDay.toISOString(),
      estimatedMinutes: parseInt(duration, 10),
      // "Priority Score" maps straight into the existing `difficulty`
      // column — no new column, as requested. It still does something
      // real: within the same due-date window, a higher score pushes a
      // chore earlier, the same mechanism that pushes a harder School
      // assignment earlier. Just know `difficulty` now means two
      // different things depending on which form wrote it.
      difficulty: priority,
      startTime: null,
      endTime: null,
    };
    const errors = validateNewAssignment(input);
    if (errors.length > 0) {
      Alert.alert('Please fix the following', errors.join('\n'));
      return;
    }
    setSaving(true);
    try {
      if (isEditing && assignment) updateAssignment(assignment.id, input);
      else createAssignment(input);
      onSaved();
      onClose();
    } catch (e: any) {
      Alert.alert('Could not save', e.message ?? String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Text style={styles.header}>{isEditing ? 'Edit Task' : 'New Task'}</Text>

          <Text style={styles.label}>Title *</Text>
          <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="e.g. Clean garage" placeholderTextColor={colors.placeholder} returnKeyType="done" />

          <Text style={styles.label}>Due Date *</Text>
          <TouchableOpacity style={styles.input} onPress={() => setShowDatePicker(true)}>
            <Text style={styles.inputText}>{dueDate.toLocaleDateString()}</Text>
          </TouchableOpacity>
          {showDatePicker && (
            <DateTimePicker
              value={dueDate}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              themeVariant={scheme}
              onChange={(_e: any, selected?: Date) => {
                setShowDatePicker(Platform.OS === 'ios');
                if (selected) setDueDate(selected);
              }}
            />
          )}
          {Platform.OS === 'ios' && showDatePicker && (
            <TouchableOpacity style={styles.doneButton} onPress={() => setShowDatePicker(false)}>
              <Text style={styles.doneButtonText}>Done</Text>
            </TouchableOpacity>
          )}

          <Text style={styles.label}>Duration (minutes) *</Text>
          <TextInput style={styles.input} value={duration} onChangeText={setDuration} placeholder="e.g. 30" placeholderTextColor={colors.placeholder} keyboardType="number-pad" />

          <Text style={styles.label}>Priority (1 low – 5 high) *</Text>
          <View style={styles.priorityRow}>
            {PRIORITY_OPTIONS.map((level) => (
              <TouchableOpacity key={level} style={[styles.priorityOption, priority === level && styles.priorityOptionSelected]} onPress={() => setPriority(level)}>
                <Text style={[styles.priorityText, priority === level && styles.priorityTextSelected]}>{level}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.buttonRow}>
            <TouchableOpacity style={[styles.button, styles.cancelButton]} onPress={onClose} disabled={saving}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.button, styles.saveButton]} onPress={handleSave} disabled={saving}>
              <Text style={styles.saveButtonText}>{saving ? 'Saving…' : 'Save'}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    flex: { flex: 1, backgroundColor: colors.background },
    container: { padding: 20, paddingBottom: 40 },
    header: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: 20 },
    label: { fontSize: 13, fontWeight: '600', color: colors.secondaryText, marginTop: 16, marginBottom: 6 },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, justifyContent: 'center', color: colors.text, backgroundColor: colors.surface },
    inputText: { color: colors.text, fontSize: 16 },
    priorityRow: { flexDirection: 'row', justifyContent: 'space-between' },
    priorityOption: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    priorityOptionSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
    priorityText: { fontSize: 16, fontWeight: '600', color: colors.text },
    priorityTextSelected: { color: colors.accentText },
    doneButton: { alignSelf: 'flex-end', paddingVertical: 8, paddingHorizontal: 4 },
    doneButtonText: { color: colors.accent, fontWeight: '600' },
    buttonRow: { flexDirection: 'row', marginTop: 28, gap: 12 },
    button: { flex: 1, paddingVertical: 14, borderRadius: 8, alignItems: 'center' },
    cancelButton: { backgroundColor: colors.cancelBackground },
    cancelButtonText: { color: colors.cancelText, fontWeight: '600' },
    saveButton: { backgroundColor: colors.accent },
    saveButtonText: { color: colors.accentText, fontWeight: '600' },
  });
}