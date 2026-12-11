import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Category, CustomColor, normalizeHex, isValidHex } from '@/models/Category';
import { TaskType } from '@/models/Assignment';
import {
  createCategory,
  createCustomColor,
  deleteCategoryAndReassign,
  deleteCustomColor,
  getCategories,
  getCategoryTaskCount,
  getCustomColors,
  updateCategory,
} from '@/storage/database';
import { useAppTheme, ThemeColors } from '@/theme/colors';

interface SettingsScreenProps {
  onBack: () => void;
  onOpenTimeBlocks: () => void;
}

const PRESET_COLORS = [
  '#8B5CF6', '#EF4444', '#EAB308', '#22C55E', '#0EA5E9',
  '#14B8A6', '#F97316', '#EC4899', '#6366F1', '#64748B',
];

export default function SettingsScreen({ onBack, onOpenTimeBlocks }: SettingsScreenProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customColors, setCustomColors] = useState<CustomColor[]>([]);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [hex, setHex] = useState(PRESET_COLORS[0]);
  const [defaultTaskType, setDefaultTaskType] = useState<TaskType>('fixed');
  const [formStyle, setFormStyle] = useState<'academic' | 'simple'>('simple');
  const [customName, setCustomName] = useState('');
  const [customHex, setCustomHex] = useState('#14B8A6');

  const reload = useCallback(() => {
    setCategories(getCategories());
    setCustomColors(getCustomColors());
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setHex(PRESET_COLORS[0]);
    setDefaultTaskType('fixed');
    setFormStyle('simple');
    setEditorVisible(true);
  };

  const openEdit = (category: Category) => {
    setEditing(category);
    setName(category.name);
    setHex(category.color);
    setDefaultTaskType(category.defaultTaskType);
    setFormStyle(category.formStyle);
    setEditorVisible(true);
  };

  const saveCategory = () => {
    try {
      const normalized = normalizeHex(hex);
      if (editing) {
        updateCategory(editing.id, {
          name: name.trim(),
          color: normalized,
          defaultTaskType,
          formStyle,
        });
      } else {
        createCategory({
          name,
          color: normalized,
          defaultTaskType,
          formStyle,
          sortOrder: categories.length,
        });
      }
      setEditorVisible(false);
      reload();
    } catch (error) {
      Alert.alert('Could not save category', error instanceof Error ? error.message : String(error));
    }
  };

  const confirmDelete = (category: Category) => {
    const count = getCategoryTaskCount(category.id);
    Alert.alert(
      `Delete ${category.name}?`,
      `${count} task${count === 1 ? '' : 's'} will move to Personal.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            try {
              deleteCategoryAndReassign(category.id, 'personal');
              reload();
            } catch (error) {
              Alert.alert('Could not delete category', error instanceof Error ? error.message : String(error));
            }
          },
        },
      ]
    );
  };

  const saveCustomColor = () => {
    try {
      createCustomColor(customName, customHex);
      setCustomName('');
      setCustomHex('#14B8A6');
      reload();
    } catch (error) {
      Alert.alert('Could not save color', error instanceof Error ? error.message : String(error));
    }
  };

  const allColorChoices = [
    ...PRESET_COLORS.map((value) => ({ name: value, hex: value })),
    ...customColors.map((item) => ({ name: item.name, hex: item.hex })),
  ];

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={onBack}>
          <Text style={styles.backText}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={styles.header}>Settings</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Categories</Text>
          <TouchableOpacity style={styles.smallAdd} onPress={openCreate}>
            <Text style={styles.smallAddText}>+ Add</Text>
          </TouchableOpacity>
        </View>

        {categories.map((category) => (
          <View key={category.id} style={styles.categoryRow}>
            <View style={[styles.colorDot, { backgroundColor: category.color }]} />
            <View style={styles.categoryMain}>
              <Text style={styles.categoryName}>{category.name}</Text>
              <Text style={styles.categoryMeta}>
                {category.defaultTaskType} · {category.formStyle} · {getCategoryTaskCount(category.id)} task(s)
              </Text>
            </View>
            <TouchableOpacity onPress={() => openEdit(category)} style={styles.rowAction}>
              <Text style={styles.actionText}>Edit</Text>
            </TouchableOpacity>
            {!category.isProtected && (
              <TouchableOpacity onPress={() => confirmDelete(category)} style={styles.rowAction}>
                <Text style={styles.deleteText}>Delete</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}

        <TouchableOpacity style={styles.linkButton} onPress={onOpenTimeBlocks}>
          <Text style={styles.linkText}>Do Not Disturb / Time Blocks →</Text>
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Saved Custom Colors</Text>
        <View style={[styles.preview, { backgroundColor: isValidHex(customHex) ? normalizeHex(customHex) : '#FFFFFF' }]} />
        <TextInput
          style={styles.input}
          value={customName}
          onChangeText={setCustomName}
          placeholder="Color name"
          placeholderTextColor={colors.placeholder}
        />
        <TextInput
          style={styles.input}
          value={customHex}
          onChangeText={setCustomHex}
          autoCapitalize="characters"
          placeholder="#14B8A6"
          placeholderTextColor={colors.placeholder}
        />
        <TouchableOpacity style={styles.saveButton} onPress={saveCustomColor}>
          <Text style={styles.saveButtonText}>Save Custom Color</Text>
        </TouchableOpacity>

        {customColors.map((color) => (
          <View key={color.id} style={styles.categoryRow}>
            <View style={[styles.colorDot, { backgroundColor: color.hex }]} />
            <View style={styles.categoryMain}>
              <Text style={styles.categoryName}>{color.name}</Text>
              <Text style={styles.categoryMeta}>{color.hex}</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                Alert.alert('Delete saved color?', color.name, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => { deleteCustomColor(color.id); reload(); } },
                ]);
              }}
              style={styles.rowAction}
            >
              <Text style={styles.deleteText}>Delete</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      <Modal visible={editorVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setEditorVisible(false)}>
        <View style={styles.modal}>
          <View style={styles.headerRow}>
            <TouchableOpacity onPress={() => setEditorVisible(false)}>
              <Text style={styles.backText}>‹ Cancel</Text>
            </TouchableOpacity>
            <Text style={styles.header}>{editing ? 'Edit Category' : 'New Category'}</Text>
            <View style={styles.headerSpacer} />
          </View>
          <ScrollView>
            <Text style={styles.fieldLabel}>Name</Text>
            <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Category name" placeholderTextColor={colors.placeholder} />

            <Text style={styles.fieldLabel}>Color</Text>
            <View style={styles.swatchWrap}>
              {allColorChoices.map((choice) => {
                const inUse = categories.some((item) => item.color === choice.hex && item.id !== editing?.id);
                return (
                  <TouchableOpacity
                    key={choice.hex}
                    disabled={inUse}
                    onPress={() => setHex(choice.hex)}
                    style={[
                      styles.swatch,
                      { backgroundColor: choice.hex },
                      hex === choice.hex && styles.selectedSwatch,
                      inUse && styles.inUseSwatch,
                    ]}
                  >
                    {inUse && <Text style={styles.inUseText}>In Use</Text>}
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              style={styles.input}
              value={hex}
              onChangeText={setHex}
              autoCapitalize="characters"
              placeholder="#RRGGBB"
              placeholderTextColor={colors.placeholder}
            />

            <Text style={styles.fieldLabel}>Default Task Type</Text>
            <View style={styles.toggleRow}>
              {(['fixed', 'floating'] as TaskType[]).map((type) => (
                <TouchableOpacity
                  key={type}
                  style={[styles.toggle, defaultTaskType === type && styles.toggleSelected]}
                  onPress={() => setDefaultTaskType(type)}
                >
                  <Text style={[styles.toggleText, defaultTaskType === type && styles.toggleTextSelected]}>
                    {type === 'fixed' ? 'Fixed' : 'Floating'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.fieldLabel}>Floating Form Style</Text>
            <View style={styles.toggleRow}>
              {(['academic', 'simple'] as const).map((style) => (
                <TouchableOpacity
                  key={style}
                  style={[styles.toggle, formStyle === style && styles.toggleSelected]}
                  onPress={() => setFormStyle(style)}
                >
                  <Text style={[styles.toggleText, formStyle === style && styles.toggleTextSelected]}>
                    {style === 'academic' ? 'Academic' : 'Simple'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={styles.saveButton} onPress={saveCategory}>
              <Text style={styles.saveButtonText}>Save Category</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, paddingTop: 60, backgroundColor: colors.background },
    scroll: { paddingHorizontal: 16, paddingBottom: 40 },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingHorizontal: 16 },
    backText: { color: colors.accent, fontSize: 16, fontWeight: '600' },
    header: { fontSize: 20, fontWeight: '700', color: colors.text },
    headerSpacer: { width: 50 },
    sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
    sectionTitle: { fontSize: 16, fontWeight: '700', color: colors.text, marginVertical: 12 },
    smallAdd: { backgroundColor: colors.accent, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7 },
    smallAddText: { color: colors.accentText, fontWeight: '700' },
    categoryRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingVertical: 10 },
    colorDot: { width: 18, height: 18, borderRadius: 9, marginRight: 10 },
    categoryMain: { flex: 1 },
    categoryName: { fontSize: 15, fontWeight: '700', color: colors.text },
    categoryMeta: { fontSize: 12, color: colors.secondaryText, marginTop: 2 },
    rowAction: { paddingHorizontal: 7, paddingVertical: 5 },
    actionText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
    deleteText: { color: colors.danger, fontWeight: '700', fontSize: 13 },
    linkButton: { marginTop: 16, marginBottom: 18, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 14, backgroundColor: colors.surface },
    linkText: { color: colors.accent, fontWeight: '700' },
    preview: { height: 44, borderRadius: 8, borderWidth: 1, borderColor: colors.border, marginBottom: 8 },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8, color: colors.text, backgroundColor: colors.surface },
    saveButton: { backgroundColor: colors.accent, borderRadius: 8, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
    saveButtonText: { color: colors.accentText, fontWeight: '700' },
    modal: { flex: 1, backgroundColor: colors.background, paddingTop: 60 },
    fieldLabel: { fontSize: 13, fontWeight: '700', color: colors.secondaryText, marginTop: 12, marginBottom: 6, paddingHorizontal: 16 },
    swatchWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, marginBottom: 10 },
    swatch: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
    selectedSwatch: { borderColor: colors.text },
    inUseSwatch: { opacity: 0.45 },
    inUseText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
    toggleRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16 },
    toggle: { flex: 1, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingVertical: 10, backgroundColor: colors.surface },
    toggleSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
    toggleText: { color: colors.text, fontWeight: '700' },
    toggleTextSelected: { color: colors.accentText },
  });
}
