import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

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
          <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{title}</Text>
          <Pressable onPress={onClose} style={styles.closeButton}>
            <Text style={[styles.closeButtonText, { fontFamily }]}>Close</Text>
          </Pressable>
        </View>
        <Text style={[styles.body, { fontFamily }]}>{body}</Text>
        <Pressable onPress={onPressUpgrade} style={styles.ctaButton}>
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
      gap: spacing.xs,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.xs,
    },
    title: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 14,
      lineHeight: 18,
    },
    body: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    ctaButton: {
      marginTop: 2,
      minHeight: 38,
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
      minHeight: 26,
      paddingHorizontal: spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeButtonText: {
      color: colors.textSecondary,
      fontSize: 12,
    },
  });
}
