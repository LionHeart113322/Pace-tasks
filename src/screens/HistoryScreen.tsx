import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppStore } from '../store/AppStore';
import { colors, fontWeightFamily, radii, spacing } from '../theme/theme';
import type { DailyLog, TaskState } from '../types/models';
import { addDays, parseDateISO, startOfWeekMonday, toDateISO } from '../utils/date';

type TaskRow = {
  key: string;
  label: string;
  getState: (log: DailyLog | undefined) => TaskState;
};

function formatDayHeader(date: Date): string {
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'narrow' }).format(date);
  const day = new Intl.DateTimeFormat('en-US', { day: 'numeric' }).format(date);
  return `${weekday}\n${day}`;
}

function formatWeekRange(weekStart: Date): string {
  const weekEnd = addDays(weekStart, 6);
  const startLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(weekStart);
  const endLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(weekEnd);
  return `${startLabel} - ${endLabel}`;
}

export function HistoryScreen() {
  const { state } = useAppStore();
  const fontFamily = state.settings.typographyFontFamily;

  const [selectedWeekStartISO, setSelectedWeekStartISO] = useState(() =>
    toDateISO(startOfWeekMonday(new Date()))
  );

  const selectedWeekStart = useMemo(() => parseDateISO(selectedWeekStartISO), [selectedWeekStartISO]);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(selectedWeekStart, index)),
    [selectedWeekStart]
  );

  const taskRows = useMemo<TaskRow[]>(() => {
    const blockRows = state.settings.workTasks.map((taskName, index) => ({
      key: `block-${index}`,
      label: taskName,
      getState: (log: DailyLog | undefined): TaskState => log?.blocksCompleted[index] ?? 'default',
    }));

    return [
      ...blockRows,
      {
        key: 'no-dopamine-breaks',
        label: 'No dopamine breaks',
        getState: (log: DailyLog | undefined): TaskState => log?.noDopamineBreaks ?? 'default',
      },
    ];
  }, [state.settings.workTasks]);

  const moveWeek = (deltaWeeks: number) => {
    setSelectedWeekStartISO((currentISO) => {
      const current = parseDateISO(currentISO);
      return toDateISO(addDays(current, deltaWeeks * 7));
    });
  };

  const goToCurrentWeek = () => {
    setSelectedWeekStartISO(toDateISO(startOfWeekMonday(new Date())));
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.header, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>History</Text>

        <View style={styles.weekControlsCard}>
          <Text style={[styles.weekLabel, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Week view</Text>
          <Text style={[styles.weekRange, { fontFamily }]}>{formatWeekRange(selectedWeekStart)}</Text>

          <View style={styles.weekButtonsRow}>
            <Pressable onPress={() => moveWeek(-1)} style={styles.secondaryButton}>
              <Text style={[styles.secondaryButtonText, { fontFamily }]}>{'< Prev'}</Text>
            </Pressable>

            <Pressable onPress={goToCurrentWeek} style={styles.secondaryButton}>
              <Text style={[styles.secondaryButtonText, { fontFamily }]}>Current week</Text>
            </Pressable>

            <Pressable onPress={() => moveWeek(1)} style={styles.secondaryButton}>
              <Text style={[styles.secondaryButtonText, { fontFamily }]}>{'Next >'}</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.gridWrap}>
          <View style={[styles.gridRow, styles.headerRow]}>
            <Text style={[styles.taskHeaderCell, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Tasks</Text>
            {weekDays.map((date) => {
              const dateISO = toDateISO(date);
              return (
                <Text
                  key={`header-${dateISO}`}
                  style={[styles.dayHeaderCell, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}
                >
                  {formatDayHeader(date)}
                </Text>
              );
            })}
          </View>

          {taskRows.map((task) => (
            <View key={task.key} style={styles.gridRow}>
              <Text style={[styles.taskCell, { fontFamily }]} numberOfLines={2}>
                {task.label}
              </Text>

              {weekDays.map((date) => {
                const dateISO = toDateISO(date);
                const log = state.logsByDate[dateISO];
                const stateValue = task.getState(log);
                const isCompleted = stateValue === 'completed';
                const isUncompleted = stateValue === 'uncompleted';

                return (
                  <View
                    key={`${task.key}-${dateISO}`}
                    style={[
                      styles.dayCell,
                      isCompleted && styles.dayCellCompleted,
                      isUncompleted && styles.dayCellUncompleted,
                    ]}
                  />
                );
              })}
            </View>
          ))}
        </View>

        <View style={styles.legendRow}>
          <View style={[styles.legendBadge, styles.legendDone]}>
            <Text style={[styles.legendText, { fontFamily }]}>Done</Text>
          </View>
          <View style={[styles.legendBadge, styles.legendMissed]}>
            <Text style={[styles.legendText, { fontFamily }]}>Missed</Text>
          </View>
          <View style={[styles.legendBadge, styles.legendPending]}>
            <Text style={[styles.legendText, { fontFamily }]}>Yet to demolish</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
  },
  header: {
    marginTop: spacing.sm,
    fontSize: 40,
    color: colors.textPrimary,
    marginBottom: spacing.md,
    alignSelf: 'center',
    textAlign: 'center',
  },
  weekControlsCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 0.8,
    borderColor: colors.border,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 0,
  },
  weekLabel: {
    color: colors.textPrimary,
    fontSize: 18,
  },
  weekRange: {
    color: colors.textSecondary,
    fontSize: 16,
    marginTop: 2,
  },
  weekButtonsRow: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  secondaryButton: {
    flex: 1,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSoft,
    paddingVertical: 8,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: colors.textPrimary,
    fontSize: 14,
  },
  gridWrap: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 0.8,
    borderColor: colors.border,
    overflow: 'hidden',
    width: '100%',
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 0,
  },
  headerRow: {
    backgroundColor: colors.surfaceSoft,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    minHeight: 54,
  },
  taskHeaderCell: {
    width: 112,
    paddingHorizontal: spacing.sm,
    color: colors.textPrimary,
    fontSize: 13,
    textAlignVertical: 'center',
  },
  dayHeaderCell: {
    flex: 1,
    textAlign: 'center',
    textAlignVertical: 'center',
    color: colors.textPrimary,
    fontSize: 11,
    lineHeight: 14,
    paddingTop: 6,
  },
  taskCell: {
    width: 112,
    paddingHorizontal: spacing.sm,
    color: colors.textPrimary,
    fontSize: 13,
    textAlignVertical: 'center',
  },
  dayCell: {
    flex: 1,
    borderLeftWidth: 1,
    borderWidth: 1,
    borderTopWidth: 0,
    borderBottomWidth: 0,
    borderRightWidth: 0,
    borderColor: '#DCE4E2',
    backgroundColor: '#EEF2F1',
  },
  dayCellCompleted: {
    borderColor: '#2E9C67',
    backgroundColor: '#2E9C67',
  },
  dayCellUncompleted: {
    borderColor: '#DD5C5C',
    backgroundColor: '#DD5C5C',
  },
  legendRow: {
    marginTop: spacing.md,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  legendBadge: {
    flex: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.xs,
    paddingVertical: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  legendDone: {
    backgroundColor: '#CDEEDB',
    borderColor: '#68C397',
  },
  legendMissed: {
    backgroundColor: '#FCE4E4',
    borderColor: '#F1B6B6',
  },
  legendPending: {
    backgroundColor: '#EEF2F1',
    borderColor: '#D3DBD8',
  },
  legendText: {
    color: colors.textPrimary,
    fontSize: 13,
    textAlign: 'center',
  },
});
