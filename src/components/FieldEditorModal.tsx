import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, fontWeightFamily, radii, spacing } from '../theme/theme';

type FieldEditorModalProps = {
  visible: boolean;
  title: string;
  value: string;
  placeholder: string;
  fontFamily: string;
  onClose: () => void;
  onSave: (value: string) => void;
};

export function FieldEditorModal({
  visible,
  title,
  value,
  placeholder,
  fontFamily,
  onClose,
  onSave,
}: FieldEditorModalProps) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (visible) {
      setDraft(value);
    }
  }, [value, visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{title}</Text>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={placeholder}
            placeholderTextColor={colors.textSecondary}
            style={[styles.input, { fontFamily }]}
            multiline
            autoFocus
            textAlignVertical="top"
          />
          <View style={styles.actions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={[styles.secondaryButtonText, { fontFamily }]}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                onSave(draft.trim());
                onClose();
              }}
              style={styles.primaryButton}
            >
              <Text style={[styles.primaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: spacing.lg,
    borderWidth: 1.6,
    borderColor: colors.border,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 0,
  },
  title: {
    fontSize: 20,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  input: {
    minHeight: 110,
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.textPrimary,
    fontSize: 16,
  },
  actions: {
    marginTop: spacing.md,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  secondaryButton: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  secondaryButtonText: {
    color: colors.textSecondary,
    fontSize: 15,
  },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
  },
});
