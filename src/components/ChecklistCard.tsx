import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { buildShadowStyle, colorWithAlpha } from '../theme/shadow';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import type { TaskState } from '../types/models';

type ChecklistCardProps = {
  title: string;
  subtitle?: string;
  status?: TaskState;
  onPress: () => void;
  onDeletePress?: () => void;
  deleteLabel?: string;
  mode?: 'toggle' | 'text';
  textValue?: string;
  fontFamily: string;
};

export function ChecklistCard({
  title,
  subtitle,
  status = 'default',
  onPress,
  onDeletePress,
  deleteLabel = 'x',
  mode = 'toggle',
  textValue,
  fontFamily,
}: ChecklistCardProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const isCompleted = status === 'completed';
  const isUncompleted = status === 'uncompleted';
  const softDeleteColor = isCompleted
    ? colorWithAlpha(colors.textOnAccent, 0.76)
    : isUncompleted
      ? colorWithAlpha(colors.textOnDanger, 0.76)
      : colorWithAlpha(colors.textSecondary, 0.72);

  return (
    <View
      style={[
        styles.cardShadow,
        isCompleted && styles.cardShadowCompleted,
        isUncompleted && styles.cardShadowUncompleted,
      ]}
    >
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.card,
          isCompleted && styles.cardCompleted,
          isUncompleted && styles.cardUncompleted,
          pressed && styles.cardPressed,
        ]}
      >
        <View style={styles.content}>
          <Text
            style={[
              styles.title,
              isCompleted && styles.stateTextAccent,
              isUncompleted && styles.stateTextDanger,
              { fontFamily: fontWeightFamily(fontFamily, 'semiBold') },
            ]}
            numberOfLines={2}
            ellipsizeMode="tail"
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                styles.subtitle,
                isCompleted && styles.stateSubtextAccent,
                isUncompleted && styles.stateSubtextDanger,
                { fontFamily },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
          {mode === 'text' && textValue ? (
            <Text
              style={[
                styles.value,
                isCompleted && styles.stateTextAccent,
                isUncompleted && styles.stateTextDanger,
                { fontFamily },
              ]}
              numberOfLines={2}
            >
              {textValue}
            </Text>
          ) : null}
        </View>

        {onDeletePress ? (
          <Pressable
            onPress={(event) => {
              event.stopPropagation?.();
              onDeletePress();
            }}
            style={styles.deleteButton}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Delete task"
          >
            <Text style={[styles.deleteButtonText, { color: softDeleteColor, fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
              {deleteLabel}
            </Text>
          </Pressable>
        ) : mode === 'toggle' ? null : (
          <Text style={[styles.chevron, { fontFamily }]}>{'>'}</Text>
        )}
      </Pressable>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    cardShadow: {
      borderRadius: radii.card,
      marginBottom: spacing.sm * 1.5,
      ...buildShadowStyle({
        color: colors.shadow,
        offsetY: 0,
        blurRadius: 12,
        opacity: 0.18,
      }),
      elevation: 6,
    },
    cardShadowCompleted: buildShadowStyle({
      color: colors.accent,
      offsetY: 0,
      blurRadius: 12,
      opacity: 0.18,
    }),
    cardShadowUncompleted: buildShadowStyle({
      color: colors.danger,
      offsetY: 0,
      blurRadius: 12,
      opacity: 0.18,
    }),
    card: {
      backgroundColor: colors.surface,
      borderRadius: radii.card,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1.6,
      borderColor: colors.surface,
      overflow: 'hidden',
    },
    cardPressed: {
      transform: [{ scale: 0.99 }],
      opacity: 0.9,
    },
    cardCompleted: {
      backgroundColor: colors.accent,
      borderColor: colors.accent,
    },
    cardUncompleted: {
      backgroundColor: colors.danger,
      borderColor: colors.danger,
    },
    content: {
      flex: 1,
      minWidth: 0,
      alignItems: 'center',
      justifyContent: 'center',
      paddingRight: spacing.xs,
    },
    title: {
      width: '100%',
      flexShrink: 1,
      fontSize: 23,
      lineHeight: 28,
      color: colors.textPrimary,
      marginBottom: 2,
      textAlign: 'center',
    },
    subtitle: {
      fontSize: 13,
      lineHeight: 17,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    value: {
      marginTop: 8,
      fontSize: 14,
      lineHeight: 18,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    stateTextAccent: {
      color: colors.textOnAccent,
    },
    stateTextDanger: {
      color: colors.textOnDanger,
    },
    stateSubtextAccent: {
      color: colors.textOnAccent,
      opacity: 0.92,
    },
    stateSubtextDanger: {
      color: colors.textOnDanger,
      opacity: 0.9,
    },
    chevron: {
      color: colors.textSecondary,
      fontSize: 18,
    },
    deleteButton: {
      marginLeft: spacing.sm,
      paddingHorizontal: spacing.xs,
      paddingVertical: spacing.xs / 2,
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    deleteButtonText: {
      fontSize: 22,
      lineHeight: 22,
      marginTop: -1,
    },
  });
}

