import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LockClosedIcon, XMarkIcon } from 'react-native-heroicons/outline';

import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';

type InlinePaywallBannerProps = {
  visible: boolean;
  fontFamily: string;
  title: string;
  body: string;
  ctaLabel: string;
  onPressUpgrade: () => void;
  onClose: () => void;
};

export function InlinePaywallBanner({
  visible,
  fontFamily,
  title,
  body,
  ctaLabel,
  onPressUpgrade,
  onClose,
}: InlinePaywallBannerProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!visible) {
    return null;
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={styles.titleWrap}>
            <View style={styles.lockPill}>
              <LockClosedIcon color={colors.textSecondary} size={12} strokeWidth={2.5} />
              <Text style={[styles.lockPillText, { fontFamily }]}>Pro</Text>
            </View>
            <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{title}</Text>
          </View>
          <Pressable onPress={onClose} style={styles.closeButton} accessibilityRole="button" accessibilityLabel="Dismiss upgrade banner">
            <XMarkIcon color={colors.textSecondary} size={16} strokeWidth={2.5} />
          </Pressable>
        </View>
        <Text style={[styles.body, { fontFamily }]}>{body}</Text>
        <Pressable onPress={onPressUpgrade} style={styles.ctaButton} accessibilityRole="button" accessibilityLabel={ctaLabel}>
          <Text style={[styles.ctaButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{ctaLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: {
      position: 'absolute',
      left: spacing.sm,
      right: spacing.sm,
      bottom: spacing.md,
      zIndex: 50,
    },
    card: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.card,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      gap: 6,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: spacing.xs,
    },
    titleWrap: {
      flex: 1,
      gap: 5,
    },
    lockPill: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    lockPillText: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    title: {
      color: colors.textPrimary,
      fontSize: 14,
      lineHeight: 18,
    },
    body: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    ctaButton: {
      marginTop: 2,
      minHeight: 44,
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ctaButtonText: {
      color: colors.textOnAccent,
      fontSize: 13,
    },
    closeButton: {
      width: 28,
      height: 28,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
