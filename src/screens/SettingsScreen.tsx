import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { BUILT_IN_PRESET_COLORS, Category, CustomColor, normalizeHex, isValidHex } from '@/models/Category';
import { TaskType } from '@/models/Assignment';
import {
  createCategory,
  createCustomColor,
  deleteCategoryAndReassign,
  deleteCustomColor,
  getCategories,
  getCategoryTaskCount,
  getCustomColors,
  getBooleanSetting,
  setBooleanSetting,
  updateCategory,
} from '@/storage/database';
import { useAppTheme, ThemeColors } from '@/theme/colors';

interface SettingsScreenProps {
  onBack: () => void;
  onOpenTimeBlocks: () => void;
}

const PRESET_COLORS = [...BUILT_IN_PRESET_COLORS];
const CUSTOM_COLOR_DEFAULT = '#3B82F6';

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  if (!isValidHex(hex)) return null;
  const normalized = normalizeHex(hex);
  return {
    r: parseInt(normalized.slice(1, 3), 16),
    g: parseInt(normalized.slice(3, 5), 16),
    b: parseInt(normalized.slice(5, 7), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const channel = (value: number) => Math.min(255, Math.max(0, value)).toString(16).padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

export default function SettingsScreen({ onBack, onOpenTimeBlocks }: SettingsScreenProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customColors, setCustomColors] = useState<CustomColor[]>([]);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [hex, setHex] = useState<string>(PRESET_COLORS[0]);
  const [defaultTaskType, setDefaultTaskType] = useState<TaskType>('fixed');
  const [formStyle, setFormStyle] = useState<'academic' | 'simple'>('simple');
  const [customName, setCustomName] = useState('');
  const [customHex, setCustomHex] = useState(CUSTOM_COLOR_DEFAULT);
  const [keepPinned, setKeepPinned] = useState(true);

  const reload = useCallback(() => {
    setCategories(getCategories());
    setCustomColors(getCustomColors());
    setKeepPinned(getBooleanSetting('keepManuallyMovedTasksPinned', true));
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
      setCustomHex(CUSTOM_COLOR_DEFAULT);
      reload();
    } catch (error) {
      Alert.alert('Could not save color', error instanceof Error ? error.message : String(error));
    }
  };

  const allColorChoices = [
    ...PRESET_COLORS.map((hex, index) => ({ key: `preset-${hex}-${index}`, hex })),
    ...customColors.map((item) => ({ key: `custom-${item.id}`, hex: item.hex })),
  ].filter((choice, index, choices) =>
    choices.findIndex((candidate) => candidate.hex === choice.hex) === index
  );

  const customRgb = hexToRgb(customHex) ?? { r: 59, g: 130, b: 246 };

  const updateCustomChannel = (channel: 'r' | 'g' | 'b', value: number) => {
    const rgb = hexToRgb(customHex) ?? customRgb;
    const next = { ...rgb, [channel]: Math.min(255, Math.max(0, value)) };
    setCustomHex(rgbToHex(next.r, next.g, next.b));
  };

  const updateCustomHex = (value: string) => {
    setCustomHex(value);
  };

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

        <Text style={styles.sectionTitle}>Calendar Sync</Text>
        <View style={styles.settingRow}>
          <View style={styles.settingMain}>
            <Text style={styles.settingLabel}>Keep manually moved tasks pinned</Text>
            <Text style={styles.settingHelper}>
              When off, Re-sync moves dragged floating tasks back into open slots and out of Do Not Disturb.
            </Text>
          </View>
          <Switch
            value={keepPinned}
            onValueChange={(value) => {
              setKeepPinned(value);
              setBooleanSetting('keepManuallyMovedTasksPinned', value);
            }}
          />
        </View>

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
          onChangeText={updateCustomHex}
          autoCapitalize="characters"
          placeholder="#RRGGBB"
          placeholderTextColor={colors.placeholder}
        />
        {([
          ['Red', 'r', customRgb.r],
          ['Green', 'g', customRgb.g],
          ['Blue', 'b', customRgb.b],
        ] as const).map(([label, channel, value]) => (
          <View key={channel} style={styles.rgbRow}>
            <Text style={styles.rgbLabel}>{label} {value}</Text>
            <TouchableOpacity
              style={styles.stepButton}
              onPress={() => updateCustomChannel(channel, value - 5)}
            >
              <Text style={styles.stepButtonText}>−</Text>
            </TouchableOpacity>
            <View style={styles.rgbTrack}>
              <View style={[styles.rgbFill, { width: `${(value / 255) * 100}%` }]} />
            </View>
            <TouchableOpacity
              style={styles.stepButton}
              onPress={() => updateCustomChannel(channel, value + 5)}
            >
              <Text style={styles.stepButtonText}>+</Text>
            </TouchableOpacity>
          </View>
        ))}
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
                    key={choice.key}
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
    settingRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: 12, marginBottom: 8 },
    settingMain: { flex: 1, paddingRight: 12 },
    settingLabel: { color: colors.text, fontSize: 15, fontWeight: '700' },
    settingHelper: { color: colors.secondaryText, fontSize: 12, marginTop: 4 },
    rgbRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
    rgbLabel: { width: 82, color: colors.text, fontSize: 13, fontWeight: '700' },
    stepButton: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    stepButtonText: { color: colors.accent, fontSize: 20, fontWeight: '700' },
    rgbTrack: { flex: 1, height: 10, borderRadius: 5, backgroundColor: colors.border, marginHorizontal: 8, overflow: 'hidden' },
    rgbFill: { height: '100%', backgroundColor: colors.accent },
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
