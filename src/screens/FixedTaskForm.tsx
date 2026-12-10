import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity, StyleSheet,
  Platform, KeyboardAvoidingView, ScrollView, Alert,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Assignment, Category, NewAssignmentInput, validateNewAssignment } from '@/models/Assignment';
import { createAssignment, updateAssignment } from '@/storage/database';
import { useAppTheme, ThemeColors } from '@/theme/colors';

interface FixedTaskFormProps {
  visible: boolean;
  categoryId: Category;
  assignment?: Assignment | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function FixedTaskForm({ visible, categoryId, assignment, onClose, onSaved }: FixedTaskFormProps) {
  const { colors, scheme } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isEditing = !!assignment;

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(new Date());
  const [startTime, setStartTime] = useState(new Date());
  const [endTime, setEndTime] = useState(new Date(Date.now() + 60 * 60000));
  const [notes, setNotes] = useState('');
  const [showPicker, setShowPicker] = useState<'date' | 'start' | 'end' | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (assignment) {
      setTitle(assignment.title);
      const start = assignment.startTime ? new Date(assignment.startTime) : new Date();
      const end = assignment.endTime ? new Date(assignment.endTime) : new Date(Date.now() + 60 * 60000);
      setDate(start);
      setStartTime(start);
      setEndTime(end);
      setNotes(assignment.notes ?? '');
    } else {
      setTitle('');
      setDate(new Date());
      setStartTime(new Date());
      setEndTime(new Date(Date.now() + 60 * 60000));
      setNotes('');
    }
  }, [visible, assignment]);

  const combine = (d: Date, t: Date): Date => {
    const result = new Date(d);
    result.setHours(t.getHours(), t.getMinutes(), 0, 0);
    return result;
  };

  const handleSave = () => {
    const input: NewAssignmentInput = {
      title: title.trim(),
      categoryId: assignment?.categoryId ?? categoryId,
      taskType: 'fixed',
      dueDate: null,
      estimatedMinutes: null,
      difficulty: null,
      startTime: combine(date, startTime).toISOString(),
      endTime: combine(date, endTime).toISOString(),
      notes: notes.trim() || undefined,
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
          <Text style={styles.header}>{isEditing ? 'Edit Fixed Event' : 'New Fixed Event'}</Text>

          <Text style={styles.label}>Title *</Text>
          <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="e.g. Youth group" placeholderTextColor={colors.placeholder} />

          <Text style={styles.label}>Date *</Text>
          <TouchableOpacity style={styles.input} onPress={() => setShowPicker('date')}>
            <Text style={styles.inputText}>{date.toLocaleDateString()}</Text>
          </TouchableOpacity>

          <Text style={styles.label}>Start Time *</Text>
          <TouchableOpacity style={styles.input} onPress={() => setShowPicker('start')}>
            <Text style={styles.inputText}>{startTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
          </TouchableOpacity>

          <Text style={styles.label}>End Time *</Text>
          <TouchableOpacity style={styles.input} onPress={() => setShowPicker('end')}>
            <Text style={styles.inputText}>{endTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
          </TouchableOpacity>

          {showPicker && (
            <DateTimePicker
              value={showPicker === 'date' ? date : showPicker === 'start' ? startTime : endTime}
              mode={showPicker === 'date' ? 'date' : 'time'}
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              themeVariant={scheme}
              onChange={(_e: any, selected?: Date) => {
                setShowPicker(Platform.OS === 'ios' ? showPicker : null);
                if (!selected) return;
                if (showPicker === 'date') setDate(selected);
                else if (showPicker === 'start') setStartTime(selected);
                else setEndTime(selected);
              }}
            />
          )}
          {Platform.OS === 'ios' && showPicker && (
            <TouchableOpacity style={styles.doneButton} onPress={() => setShowPicker(null)}>
              <Text style={styles.doneButtonText}>Done</Text>
            </TouchableOpacity>
          )}

          <Text style={styles.label}>Notes</Text>
          <TextInput style={[styles.input, styles.notesInput]} value={notes} onChangeText={setNotes} placeholder="Optional" placeholderTextColor={colors.placeholder} multiline />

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
    notesInput: { minHeight: 80, textAlignVertical: 'top' },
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