import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Category, TaskType } from '@/models/Assignment';
import { useAppTheme, ThemeColors } from '@/theme/colors';
import FixedTaskForm from './FixedTaskForm';
import AcademicFloatingForm from './AcademicFloatingForm';
import SimpleFloatingForm from './SimpleFloatingForm';

interface CategorySelectorScreenProps {
  onSaved: () => void;
  onViewAgenda?: () => void;
}

const CATEGORY_OPTIONS: { value: Category; label: string; defaultTaskType: TaskType }[] = [
  { value: 'school', label: 'School', defaultTaskType: 'floating' },
  { value: 'ministry', label: 'Ministry', defaultTaskType: 'fixed' },
  { value: 'personal', label: 'Personal', defaultTaskType: 'fixed' },
];

export default function CategorySelectorScreen({ onSaved, onViewAgenda }: CategorySelectorScreenProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [category, setCategory] = useState<Category | null>(null);
  const [taskType, setTaskType] = useState<TaskType>('floating');
  const [hasManualTaskTypeOverride, setHasManualTaskTypeOverride] = useState(false);
  const [formVisible, setFormVisible] = useState(false);

  const handleCategoryPress = (option: (typeof CATEGORY_OPTIONS)[number]) => {
    setCategory(option.value);
    if (!hasManualTaskTypeOverride) setTaskType(option.defaultTaskType);
  };

  const handleTaskTypeChange = (nextTaskType: TaskType) => {
    setTaskType(nextTaskType);
    setHasManualTaskTypeOverride(true);
  };

  const handleContinue = () => {
    if (!category) return;
    setFormVisible(true);
  };

  const handleCloseForm = () => {
    setFormVisible(false);
    setHasManualTaskTypeOverride(false);
  };

  const handleSaved = () => {
    setFormVisible(false);
    setCategory(null);
    setTaskType('floating');
    setHasManualTaskTypeOverride(false);
    onSaved();
  };

  return (
    <View style={styles.container}>
      <Text style={styles.header}>What are you adding?</Text>
      <View style={styles.categoryRow}>
        {CATEGORY_OPTIONS.map((option) => (
          <TouchableOpacity
            key={option.value}
            style={[styles.categoryButton, category === option.value && styles.categoryButtonSelected]}
            onPress={() => handleCategoryPress(option)}
          >
            <Text style={[styles.categoryButtonText, category === option.value && styles.categoryButtonTextSelected]}>
              {option.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.toggleRow}>
        <Text style={styles.toggleLabel}>Type:</Text>
        <TouchableOpacity style={[styles.toggleOption, taskType === 'fixed' && styles.toggleOptionSelected]} onPress={() => handleTaskTypeChange('fixed')}>
          <Text style={[styles.toggleText, taskType === 'fixed' && styles.toggleTextSelected]}>Fixed</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.toggleOption, taskType === 'floating' && styles.toggleOptionSelected]} onPress={() => handleTaskTypeChange('floating')}>
          <Text style={[styles.toggleText, taskType === 'floating' && styles.toggleTextSelected]}>Floating</Text>
        </TouchableOpacity>
      </View>
      {category && (
        <>
          <TouchableOpacity style={styles.continueButton} onPress={handleContinue}>
            <Text style={styles.continueButtonText}>Continue</Text>
          </TouchableOpacity>
        </>
      )}

      {onViewAgenda && (
        <TouchableOpacity style={styles.agendaLink} onPress={onViewAgenda}>
          <Text style={styles.agendaLinkText}>View Master Agenda →</Text>
        </TouchableOpacity>
      )}

      {category && taskType === 'fixed' && (
        <FixedTaskForm visible={formVisible} categoryId={category} assignment={null} onClose={handleCloseForm} onSaved={handleSaved} />
      )}
      {category && taskType === 'floating' && category === 'school' && (
        <AcademicFloatingForm visible={formVisible} categoryId={category} assignment={null} onClose={handleCloseForm} onSaved={handleSaved} />
      )}
      {category && taskType === 'floating' && category !== 'school' && (
        <SimpleFloatingForm visible={formVisible} categoryId={category} assignment={null} onClose={handleCloseForm} onSaved={handleSaved} />
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, paddingTop: 60, paddingHorizontal: 16, backgroundColor: colors.background },
    header: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: 20 },
    categoryRow: { flexDirection: 'row', gap: 10 },
    categoryButton: { flex: 1, paddingVertical: 20, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center' },
    categoryButtonSelected: { borderColor: colors.accent, borderWidth: 2 },
    categoryButtonText: { color: colors.text, fontWeight: '700', fontSize: 15 },
    categoryButtonTextSelected: { color: colors.accent },
    toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 24 },
    toggleLabel: { color: colors.secondaryText, fontWeight: '600' },
    toggleOption: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    toggleOptionSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
    toggleText: { color: colors.text, fontWeight: '600', fontSize: 13 },
    toggleTextSelected: { color: colors.accentText },
    continueButton: { backgroundColor: colors.accent, borderRadius: 8, paddingVertical: 12, alignItems: 'center', marginTop: 16 },
    continueButtonText: { color: colors.accentText, fontWeight: '600', fontSize: 15 },
    agendaLink: { marginTop: 32, alignItems: 'center' },
    agendaLinkText: { color: colors.accent, fontWeight: '600', fontSize: 15 },
  });
}