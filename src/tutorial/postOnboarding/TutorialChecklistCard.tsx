import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { usePostOnboardingTutorial } from './usePostOnboardingTutorial';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../../theme/theme';

export function TutorialChecklistCard() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const {
    tutorialState,
    checklistItems,
    showChecklistCard,
    canSkip,
    resumeTutorial,
    skipTutorial,
    finalizeTutorial,
  } = usePostOnboardingTutorial();

  if (!showChecklistCard) {
    return null;
  }

  const completedCount = checklistItems.filter((item) => item.completed).length;
  const totalCount = checklistItems.length;
  const canFinish = checklistItems.filter((item) => item.required).every((item) => item.completed);

  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.textPrimary, fontFamily: fontWeightFamily('Nunito_500Medium', 'semiBold') }]}>
          Quick setup
        </Text>
        <Text style={[styles.progress, { color: colors.textSecondary, fontFamily: 'Nunito_500Medium' }]}>
          {`${completedCount}/${totalCount}`}
        </Text>
      </View>

      {checklistItems.map((item) => (
        <View key={item.id} style={styles.row}>
          <View
            style={[
              styles.dot,
              item.completed
                ? { borderColor: colors.accent, backgroundColor: colors.accent }
                : { borderColor: colors.borderStrong, backgroundColor: colors.surfaceSoft },
            ]}
          />
          <Text style={[styles.rowLabel, { color: colors.textSecondary, fontFamily: 'Nunito_500Medium' }]}>
            {item.label}
          </Text>
        </View>
      ))}

      <View style={styles.actionsRow}>
        {tutorialState.status === 'skipped' ? (
          <Pressable
            onPress={resumeTutorial}
            style={[styles.secondaryButton, { borderColor: colors.border, backgroundColor: colors.surfaceSoft }]}
            accessibilityRole="button"
          >
            <Text style={[styles.secondaryButtonText, { color: colors.textPrimary, fontFamily: 'Nunito_600SemiBold' }]}>
              Resume
            </Text>
          </Pressable>
        ) : null}

        {tutorialState.status === 'in-progress' && canSkip ? (
          <Pressable
            onPress={skipTutorial}
            style={[styles.secondaryButton, { borderColor: colors.border, backgroundColor: colors.surfaceSoft }]}
            accessibilityRole="button"
          >
            <Text style={[styles.secondaryButtonText, { color: colors.textPrimary, fontFamily: 'Nunito_600SemiBold' }]}>
              Skip
            </Text>
          </Pressable>
        ) : null}

        {canFinish ? (
          <Pressable
            onPress={finalizeTutorial}
            style={[styles.primaryButton, { backgroundColor: colors.accent }]}
            accessibilityRole="button"
          >
            <Text style={[styles.primaryButtonText, { color: colors.textOnAccent, fontFamily: 'Nunito_600SemiBold' }]}>
              Finish tutorial
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      marginTop: spacing.md,
      borderRadius: radii.card,
      borderWidth: 1,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      width: '100%',
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.xs,
    },
    title: {
      fontSize: 16,
      lineHeight: 22,
    },
    progress: {
      fontSize: 13,
      lineHeight: 18,
    },
    row: {
      minHeight: 24,
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 4,
      gap: 8,
    },
    dot: {
      width: 12,
      height: 12,
      borderRadius: 6,
      borderWidth: 1.2,
    },
    rowLabel: {
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
    },
    actionsRow: {
      marginTop: spacing.sm,
      minHeight: 44,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: spacing.xs,
      flexWrap: 'wrap',
    },
    secondaryButton: {
      minHeight: 44,
      borderRadius: radii.input,
      borderWidth: 1,
      paddingHorizontal: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryButtonText: {
      fontSize: 13,
      lineHeight: 18,
    },
    primaryButton: {
      minHeight: 44,
      borderRadius: radii.input,
      paddingHorizontal: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryButtonText: {
      fontSize: 13,
      lineHeight: 18,
    },
  });
}
