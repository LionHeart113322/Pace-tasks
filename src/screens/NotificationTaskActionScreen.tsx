import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import { useAppStore } from '../store/AppStore';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import type { TaskState, TaskType } from '../types/models';
import { toDateISO } from '../utils/date';

type NotificationTaskActionRouteProp = RouteProp<RootStackParamList, 'NotificationTaskAction'>;
type RootNavigation = NativeStackNavigationProp<RootStackParamList>;

type ResolvedTaskTarget = {
  taskId: string;
  taskType: TaskType;
  dateISO: string;
  title: string;
};

function resolveTaskTarget(input: {
  taskId: string;
  dateISO: string;
  hintedTaskType?: TaskType;
  getResolvedDailyTasksForDate: (dateISO: string) => ReturnType<AppStoreResult['getResolvedDailyTasksForDate']>;
  oneTimeTasks: AppStoreResult['state']['oneTimeTasks'];
}): ResolvedTaskTarget | undefined {
  const { taskId, dateISO, hintedTaskType, getResolvedDailyTasksForDate, oneTimeTasks } = input;

  if (hintedTaskType !== 'daily') {
    const oneTimeTask = oneTimeTasks.find((task) => task.id === taskId && task.dateISO === dateISO);
    if (oneTimeTask) {
      return {
        taskId: oneTimeTask.id,
        taskType: 'one-time',
        dateISO: oneTimeTask.dateISO,
        title: oneTimeTask.title,
      };
    }
  }

  if (hintedTaskType !== 'one-time') {
    const dailyTask = getResolvedDailyTasksForDate(dateISO).find((task) => task.id === taskId);
    if (dailyTask) {
      return {
        taskId: dailyTask.id,
        taskType: 'daily',
        dateISO,
        title: dailyTask.title,
      };
    }
  }

  const fallbackOneTimeTask = oneTimeTasks.find((task) => task.id === taskId);
  if (fallbackOneTimeTask) {
    return {
      taskId: fallbackOneTimeTask.id,
      taskType: 'one-time',
      dateISO: fallbackOneTimeTask.dateISO,
      title: fallbackOneTimeTask.title,
    };
  }

  const todayISO = toDateISO(new Date());
  const fallbackDailyTask = getResolvedDailyTasksForDate(todayISO).find((task) => task.id === taskId);
  if (fallbackDailyTask) {
    return {
      taskId: fallbackDailyTask.id,
      taskType: 'daily',
      dateISO: todayISO,
      title: fallbackDailyTask.title,
    };
  }

  return undefined;
}

type AppStoreResult = ReturnType<typeof useAppStore>;

export function NotificationTaskActionScreen() {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<RootNavigation>();
  const route = useRoute<NotificationTaskActionRouteProp>();
  const { state, getResolvedDailyTasksForDate, getTaskState, setTaskState } = useAppStore();
  const fontFamily = state.settings.typographyFontFamily;
  const { taskId, dateISO, taskTitle, taskType } = route.params;

  const resolvedTask = React.useMemo(
    () =>
      resolveTaskTarget({
        taskId,
        dateISO,
        hintedTaskType: taskType,
        getResolvedDailyTasksForDate,
        oneTimeTasks: state.oneTimeTasks,
      }),
    [dateISO, getResolvedDailyTasksForDate, state.oneTimeTasks, taskId, taskType]
  );

  const taskState: TaskState = resolvedTask
    ? getTaskState(resolvedTask.dateISO, resolvedTask.taskType, resolvedTask.taskId)
    : 'default';
  const isAlreadyCompleted = taskState === 'completed';
  const displayTitle = resolvedTask?.title ?? taskTitle ?? 'this task';

  const completeTask = () => {
    if (!resolvedTask) {
      return;
    }
    setTaskState(resolvedTask.dateISO, resolvedTask.taskType, resolvedTask.taskId, 'completed');
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <View style={styles.content}>
        <Text style={[styles.eyebrow, { fontFamily }]}>Task reminder</Text>
        <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>Finish this task now</Text>
        <Text style={[styles.taskTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>"{displayTitle}"</Text>

        <Text style={[styles.meta, { fontFamily }]}>
          {resolvedTask
            ? `Date: ${resolvedTask.dateISO}`
            : 'This task was not found. It may have been deleted or moved.'}
        </Text>

        <Pressable
          onPress={completeTask}
          disabled={!resolvedTask || isAlreadyCompleted}
          style={[styles.primaryAction, (!resolvedTask || isAlreadyCompleted) && styles.primaryActionDisabled]}
        >
          <Text style={[styles.primaryActionText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
            {isAlreadyCompleted ? `Task already completed` : `Complete "${displayTitle}" task`}
          </Text>
        </Pressable>

        <Pressable onPress={() => navigation.navigate('MainTabs')} style={styles.secondaryAction}>
          <Text style={[styles.secondaryActionText, { fontFamily }]}>Back to today</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    eyebrow: {
      color: colors.textSecondary,
      fontSize: 14,
      textAlign: 'center',
      marginBottom: spacing.xs,
    },
    title: {
      color: colors.textPrimary,
      fontSize: 30,
      textAlign: 'center',
    },
    taskTitle: {
      marginTop: spacing.md,
      color: colors.textPrimary,
      fontSize: 20,
      textAlign: 'center',
    },
    meta: {
      marginTop: spacing.sm,
      color: colors.textSecondary,
      fontSize: 13,
      textAlign: 'center',
    },
    primaryAction: {
      marginTop: spacing.lg,
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    primaryActionDisabled: {
      opacity: 0.55,
    },
    primaryActionText: {
      color: colors.textOnAccent,
      fontSize: 15,
      textAlign: 'center',
    },
    secondaryAction: {
      marginTop: spacing.sm,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    secondaryActionText: {
      color: colors.textPrimary,
      fontSize: 14,
      textAlign: 'center',
    },
  });
}
