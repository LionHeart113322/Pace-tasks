import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fontWeightFamily, radii, spacing } from '../theme/theme';
import type { TaskState } from '../types/models';

type ChecklistCardProps = {
  title: string;
  subtitle?: string;
  status?: TaskState;
  onPress: () => void;
  mode?: 'toggle' | 'text';
  textValue?: string;
  fontFamily: string;
};

export function ChecklistCard({
  title,
  subtitle,
  status = 'default',
  onPress,
  mode = 'toggle',
  textValue,
  fontFamily,
}: ChecklistCardProps) {
  const isCompleted = status === 'completed';
  const isUncompleted = status === 'uncompleted';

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
              isCompleted && styles.stateText,
              isUncompleted && styles.stateText,
              { fontFamily: fontWeightFamily(fontFamily, 'semiBold') },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                styles.subtitle,
                isCompleted && styles.stateSubtext,
                isUncompleted && styles.stateSubtext,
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
                isCompleted && styles.stateText,
                isUncompleted && styles.stateText,
                { fontFamily },
              ]}
              numberOfLines={2}
            >
              {textValue}
            </Text>
          ) : null}
        </View>

        {mode === 'toggle' ? null : (
          <Text style={[styles.chevron, { fontFamily }]}>{'>'}</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  cardShadow: {
    borderRadius: radii.card,
    marginBottom: spacing.sm * 1.5,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
  },
  cardShadowCompleted: {
    shadowColor: colors.accent,
  },
  cardShadowUncompleted: {
    shadowColor: colors.danger,
  },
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
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: 0,
  },
  title: {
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
  stateText: {
    color: '#FFFFFF',
  },
  stateSubtext: {
    color: '#F7FAF9',
  },
  chevron: {
    color: colors.textSecondary,
    fontSize: 18,
  },
});

