import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChecklistCard } from '../components/ChecklistCard';
import { FieldEditorModal } from '../components/FieldEditorModal';
import { ProgressPill } from '../components/ProgressPill';
import { useAppStore } from '../store/AppStore';
import { createEmptyDailyLog } from '../types/models';
import { colors, fontWeightFamily, spacing } from '../theme/theme';
import { formatDateLong, formatDayTitle, toDateISO } from '../utils/date';

type EditableField = 'win' | 'firstTaskTomorrow' | null;

export function TodayScreen() {
  const {
    state,
    ensureDailyLog,
    toggleBlock,
    cycleNoDopamineBreaks,
    setWin,
    setFirstTaskTomorrow,
  } = useAppStore();

  const [activeField, setActiveField] = useState<EditableField>(null);

  const today = new Date();
  const dateISO = toDateISO(today);
  const fontFamily = state.settings.typographyFontFamily;
  const workTasks = state.settings.workTasks;

  useEffect(() => {
    ensureDailyLog(dateISO);
  }, [dateISO, ensureDailyLog]);

  const todayLog = state.logsByDate[dateISO] ?? createEmptyDailyLog(dateISO, workTasks.length);

  const completedCount = useMemo(
    () =>
      workTasks.reduce(
        (count, _, index) => (todayLog.blocksCompleted[index] === 'completed' ? count + 1 : count),
        0
      ),
    [todayLog.blocksCompleted, workTasks]
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <View style={styles.headerTextWrap}>
            <Text style={[styles.dayTitle, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>
              {formatDayTitle(today)}
            </Text>
            <Text style={[styles.dateText, { fontFamily }]}>{formatDateLong(today)}</Text>
          </View>
        </View>

        <View style={styles.progressWrap}>
          <ProgressPill completed={completedCount} total={workTasks.length} fontFamily={fontFamily} />
        </View>

        <View style={styles.sectionSpacing}>
          {workTasks.map((taskName, index) => (
            <ChecklistCard
              key={`block-${index}`}
              title={taskName}
              subtitle="Work task"
              status={todayLog.blocksCompleted[index]}
              onPress={() => toggleBlock(dateISO, index)}
              fontFamily={fontFamily}
            />
          ))}

          <ChecklistCard
            title="No dopamine breaks?"
            subtitle="Stay distraction-free"
            status={todayLog.noDopamineBreaks ?? 'default'}
            onPress={() => cycleNoDopamineBreaks(dateISO)}
            fontFamily={fontFamily}
          />

          <ChecklistCard
            title="Win of the day"
            mode="text"
            textValue={todayLog.win}
            subtitle={todayLog.win ? undefined : 'Tap to add'}
            onPress={() => setActiveField('win')}
            fontFamily={fontFamily}
          />

          <ChecklistCard
            title="Tomorrow's first task"
            mode="text"
            textValue={todayLog.firstTaskTomorrow}
            subtitle={todayLog.firstTaskTomorrow ? undefined : 'Tap to add'}
            onPress={() => setActiveField('firstTaskTomorrow')}
            fontFamily={fontFamily}
          />
        </View>
      </ScrollView>

      <FieldEditorModal
        visible={activeField !== null}
        title={activeField === 'win' ? 'Win of the day' : "Tomorrow's first task"}
        value={activeField === 'win' ? todayLog.win ?? '' : todayLog.firstTaskTomorrow ?? ''}
        placeholder={
          activeField === 'win' ? 'What went well today?' : 'What is the first thing to do tomorrow?'
        }
        onClose={() => setActiveField(null)}
        onSave={(value) => {
          if (activeField === 'win') {
            setWin(dateISO, value);
            return;
          }
          setFirstTaskTomorrow(dateISO, value);
        }}
        fontFamily={fontFamily}
      />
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
    alignItems: 'center',
  },
  headerRow: {
    marginTop: spacing.sm,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  headerTextWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressWrap: {
    width: '100%',
    alignItems: 'center',
  },
  dayTitle: {
    fontSize: 44,
    color: colors.textPrimary,
    lineHeight: 48,
  },
  dateText: {
    marginTop: 2,
    fontSize: 16,
    color: colors.textSecondary,
  },
  sectionSpacing: {
    marginTop: spacing.md,
    width: '100%',
  },
});
