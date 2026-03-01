import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import { useBlurActiveElementOnWeb } from '../utils/webFocus';

type DeleteConfirmationModalProps = {
  visible: boolean;
  title: string;
  message: string;
  fontFamily: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export function DeleteConfirmationModal({
  visible,
  title,
  message,
  fontFamily,
  onCancel,
  onConfirm,
}: DeleteConfirmationModalProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  useBlurActiveElementOnWeb(visible);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{title}</Text>
          <Text style={[styles.message, { fontFamily }]}>{message}</Text>

          <View style={styles.actions}>
            <Pressable onPress={onCancel} style={styles.cancelButton}>
              <Text style={[styles.cancelButtonText, { fontFamily }]}>No</Text>
            </Pressable>
            <Pressable onPress={onConfirm} style={styles.confirmButton}>
              <Text style={[styles.confirmButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                Yes, delete
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: spacing.md,
      gap: spacing.sm,
    },
    title: {
      color: colors.textPrimary,
      fontSize: 18,
    },
    message: {
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
    actions: {
      marginTop: spacing.xs,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
    },
    cancelButton: {
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    cancelButtonText: {
      color: colors.textPrimary,
      fontSize: 14,
    },
    confirmButton: {
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    confirmButtonText: {
      color: colors.danger,
      fontSize: 14,
    },
  });
}
