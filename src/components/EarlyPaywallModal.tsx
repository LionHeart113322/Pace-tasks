import React, { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';

type EarlyPaywallModalProps = {
  visible: boolean;
  fontFamily: string;
  onStartTrial: () => void;
  onNotNow: () => void;
  eyebrow?: string;
  title?: string;
  copy?: string;
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
};

export function EarlyPaywallModal({
  visible,
  fontFamily,
  onStartTrial,
  onNotNow,
  eyebrow = 'Pace Pro',
  title = 'Free tracks tasks. Pro pushes you to finish.',
  copy = 'Your always-there accountability friend: coach, pressure reminders, and safe backup.',
  primaryCtaLabel = 'Start 7-day Pro trial',
  secondaryCtaLabel = 'Keep free mode',
}: EarlyPaywallModalProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onNotNow}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={[styles.eyebrow, { fontFamily }]}>{eyebrow}</Text>
          <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>{title}</Text>
          <Text style={[styles.copy, { fontFamily }]}>{copy}</Text>

          <Pressable onPress={onStartTrial} style={styles.primaryButton}>
            <Text style={[styles.primaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
              {primaryCtaLabel}
            </Text>
          </Pressable>

          <Pressable onPress={onNotNow} style={styles.secondaryButton}>
            <Text style={[styles.secondaryButtonText, { fontFamily }]}>{secondaryCtaLabel}</Text>
          </Pressable>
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
      paddingHorizontal: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    card: {
      width: '100%',
      maxWidth: 420,
      borderRadius: radii.card,
      borderWidth: 1.2,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: spacing.md,
    },
    eyebrow: {
      color: colors.accent,
      fontSize: 12,
      letterSpacing: 0.3,
      textTransform: 'uppercase',
    },
    title: {
      marginTop: 4,
      color: colors.textPrimary,
      fontSize: 24,
    },
    copy: {
      marginTop: spacing.xs,
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
    primaryButton: {
      marginTop: spacing.md,
      minHeight: 44,
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryButtonText: {
      color: colors.textOnAccent,
      fontSize: 15,
    },
    secondaryButton: {
      marginTop: spacing.xs,
      minHeight: 40,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryButtonText: {
      color: colors.textPrimary,
      fontSize: 14,
    },
  });
}
