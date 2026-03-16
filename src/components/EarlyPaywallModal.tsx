import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CheckIcon, XMarkIcon } from 'react-native-heroicons/outline';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { PaywallBullet } from '../services/monetization';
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
  bullets?: PaywallBullet[];
  previewEyebrow?: string;
  previewTitle?: string;
  previewBody?: string;
  previewChips?: string[];
  offerTitle?: string;
  reassurance?: string;
  footerActionLabel?: string;
  onRestorePurchases?: () => void;
};

export function EarlyPaywallModal({
  visible,
  fontFamily,
  onStartTrial,
  onNotNow,
  eyebrow = 'PACE PRO',
  title = 'Finish more of what you planned.',
  copy = 'Pace Pro helps you decide faster, follow through longer, and see proof that your system is working.',
  primaryCtaLabel = 'Start 7-Day Free Trial',
  secondaryCtaLabel = 'Keep using free',
  bullets = [],
  previewEyebrow = 'What changes with Pro',
  previewTitle = 'Less hesitation. More finished tasks.',
  previewBody = 'When your day gets messy, Pace gives you the next move, keeps nudging, and shows progress you can actually feel.',
  previewChips = [],
  offerTitle = '7-day free trial',
  reassurance = 'Then $4.99/month. Cancel anytime.',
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

            <View style={styles.previewCard}>
              <Text style={[styles.previewEyebrow, { fontFamily }]}>{previewEyebrow}</Text>
              <Text style={[styles.previewTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                {previewTitle}
              </Text>
              <Text style={[styles.previewBody, { fontFamily }]}>{previewBody}</Text>
              {previewChips.length > 0 ? (
                <View style={styles.previewChipRow}>
                  {previewChips.map((chip) => (
                    <View key={chip} style={styles.previewChip}>
                      <Text style={[styles.previewChipText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                        {chip}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            <View style={styles.featureList}>
              {bullets.map((bullet) => (
                <View key={bullet.text} style={[styles.featureCard, bullet.highlight ? styles.featureCardHighlight : null]}>
                  <View style={[styles.featureIconWrap, bullet.highlight ? styles.featureIconWrapHighlight : null]}>
                    <CheckIcon color={bullet.highlight ? colors.textOnAccent : colors.accent} size={14} strokeWidth={2.8} />
                  </View>
                  <View style={styles.featureTextWrap}>
                    <Text
                      style={[
                        styles.featureTitle,
                        { fontFamily: bullet.highlight ? fontWeightFamily(fontFamily, 'semiBold') : fontFamily },
                      ]}
                    >
                      {bullet.text}
                    </Text>
                    {bullet.detail ? (
                      <Text style={[styles.featureDetail, { fontFamily }]}>{bullet.detail}</Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>

            {reassurance ? (
              <View style={styles.offerCard}>
                {offerTitle ? (
                  <Text style={[styles.offerTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{offerTitle}</Text>
                ) : null}
                <Text style={[styles.reassuranceText, { fontFamily }]}>{reassurance}</Text>
              </View>
            ) : null}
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
      gap: spacing.md,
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
      color: colors.textSecondary,
      fontSize: 15,
      lineHeight: 22,
    },
    previewCard: {
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      padding: spacing.md,
      gap: spacing.xs,
    },
    previewEyebrow: {
      color: colors.accent,
      fontSize: 12,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    previewTitle: {
      color: colors.textPrimary,
      fontSize: 18,
      lineHeight: 24,
    },
    previewBody: {
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
    previewChipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginTop: spacing.xs,
    },
    previewChip: {
      borderRadius: 999,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    previewChipText: {
      color: colors.accent,
      fontSize: 12,
    },
    featureList: {
      gap: spacing.xs,
    },
    featureCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
    },
    featureCardHighlight: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    featureIconWrap: {
      marginTop: 1,
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    featureIconWrapHighlight: {
      backgroundColor: colors.accent,
    },
    featureTextWrap: {
      flex: 1,
      gap: 2,
    },
    featureTitle: {
      color: colors.textPrimary,
      fontSize: 15,
      lineHeight: 20,
    },
    featureDetail: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    offerCard: {
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      gap: 2,
    },
    offerTitle: {
      color: colors.textPrimary,
      fontSize: 14,
    },
    reassuranceText: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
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
