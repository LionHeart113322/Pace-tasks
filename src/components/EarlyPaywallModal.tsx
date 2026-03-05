import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CheckIcon, XMarkIcon } from 'react-native-heroicons/outline';
import { SafeAreaView } from 'react-native-safe-area-context';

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
  bullets?: string[];
  reassurance?: string;
  footerActionLabel?: string;
  onRestorePurchases?: () => void;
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
  secondaryCtaLabel = 'Not now',
  bullets = [],
  reassurance = '7-day trial. Cancel anytime.',
  footerActionLabel = 'Restore purchases',
  onRestorePurchases,
}: EarlyPaywallModalProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onNotNow}>
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.screen}>
        <View style={styles.contentWrap}>
          <View style={styles.headerRow}>
            <Text style={[styles.eyebrow, { fontFamily }]}>{eyebrow}</Text>
            <Pressable onPress={onNotNow} style={styles.closeButton} accessibilityRole="button" accessibilityLabel="Close upgrade offer">
              <XMarkIcon color={colors.textSecondary} size={18} strokeWidth={2.4} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>{title}</Text>
            <Text style={[styles.copy, { fontFamily }]}>{copy}</Text>

            <View style={styles.bulletList}>
              {bullets.map((bullet) => (
                <View key={bullet} style={styles.bulletRow}>
                  <View style={styles.bulletIconWrap}>
                    <CheckIcon color={colors.accent} size={14} strokeWidth={2.7} />
                  </View>
                  <Text style={[styles.bulletText, { fontFamily }]}>{bullet}</Text>
                </View>
              ))}
            </View>

            <View style={styles.reassuranceWrap}>
              <Text style={[styles.reassuranceText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                {reassurance}
              </Text>
            </View>
          </ScrollView>

          <View style={styles.actionsWrap}>
            <Pressable onPress={onStartTrial} style={styles.primaryButton} accessibilityRole="button" accessibilityLabel={primaryCtaLabel}>
              <Text style={[styles.primaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                {primaryCtaLabel}
              </Text>
            </Pressable>

            <Pressable onPress={onNotNow} style={styles.secondaryButton} accessibilityRole="button" accessibilityLabel={secondaryCtaLabel}>
              <Text style={[styles.secondaryButtonText, { fontFamily }]}>{secondaryCtaLabel}</Text>
            </Pressable>

            {onRestorePurchases ? (
              <Pressable onPress={onRestorePurchases} style={styles.footerButton} accessibilityRole="button" accessibilityLabel={footerActionLabel}>
                <Text style={[styles.footerButtonText, { fontFamily }]}>{footerActionLabel}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    contentWrap: {
      flex: 1,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xs,
      paddingBottom: spacing.md,
      gap: spacing.sm,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 34,
    },
    closeButton: {
      width: 30,
      height: 30,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    scrollArea: {
      flex: 1,
    },
    content: {
      paddingBottom: spacing.md,
    },
    eyebrow: {
      color: colors.accent,
      fontSize: 12,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
    },
    title: {
      marginTop: spacing.xs,
      color: colors.textPrimary,
      fontSize: 30,
      lineHeight: 34,
    },
    copy: {
      marginTop: spacing.xs,
      color: colors.textSecondary,
      fontSize: 15,
      lineHeight: 22,
    },
    bulletList: {
      marginTop: spacing.md,
      gap: spacing.xs,
    },
    bulletRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
    },
    bulletIconWrap: {
      marginTop: 2,
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bulletText: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 14,
      lineHeight: 20,
    },
    reassuranceWrap: {
      marginTop: spacing.md,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: 8,
    },
    reassuranceText: {
      color: colors.textSecondary,
      fontSize: 12,
    },
    actionsWrap: {
      gap: spacing.xs,
      paddingTop: spacing.xs,
    },
    primaryButton: {
      minHeight: 52,
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryButtonText: {
      color: colors.textOnAccent,
      fontSize: 16,
    },
    secondaryButton: {
      minHeight: 42,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryButtonText: {
      color: colors.textSecondary,
      fontSize: 14,
    },
    footerButton: {
      minHeight: 38,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    footerButtonText: {
      color: colors.textPrimary,
      fontSize: 13,
    },
  });
}
