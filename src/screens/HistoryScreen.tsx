import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Cog6ToothIcon, LockClosedIcon } from 'react-native-heroicons/outline';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import { fetchWeekSketchSummary } from '../services/aiAssistant';
import { trackEvent } from '../services/analytics';
import { getPaywallCopy, HISTORY_FREE_WINDOW_DAYS } from '../services/monetization';
import { useAppStore } from '../store/AppStore';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import { TutorialAnchor } from '../tutorial/postOnboarding/TutorialAnchor';
import { usePostOnboardingTutorial } from '../tutorial/postOnboarding/usePostOnboardingTutorial';
import type { ChallengeIconId, HighlightIconId, ImportantHistoryStatus, TaskState } from '../types/models';
import { DEFAULT_CHALLENGE_ICON_ID, DEFAULT_HIGHLIGHT_ICON_ID } from '../types/models';
import { addDays, parseDateISO, startOfWeekMonday, toDateISO } from '../utils/date';
import { useBlurActiveElementOnWeb } from '../utils/webFocus';
import { getCompletedDailyTaskCountForDate } from '../utils/taskStats';
import { getChallengeIconOption, getHighlightIconOption } from '../utils/reflectionIcons';

type TaskRow = {
  key: string;
  label: string;
  getState: (dateISO: string) => TaskState;
  isActiveOnDate: (dateISO: string) => boolean;
};

type TaskDayVisualState = 'completed' | 'missed' | 'pending' | 'inactive' | 'locked';
function formatWeekdayLabel(date: Date): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date);
}

function formatWeekRange(weekStart: Date): string {
  const weekEnd = addDays(weekStart, 6);
  const startLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(weekStart);
  const endLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(weekEnd);
  return `${startLabel} - ${endLabel}`;
}

function formatDateHeader(dateISO: string): string {
  const date = parseDateISO(dateISO);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function formatCompletionTime(completedAtISO: string): string {
  const date = new Date(completedAtISO);
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function formatImportantStatus(status: ImportantHistoryStatus): string {
  return status === 'missed' ? 'Missed' : status === 'done-late' ? 'Done late' : 'Completed';
}

type HistoryScreenProps = {
  scrollToTopSignal?: number;
};

export function HistoryScreen({ scrollToTopSignal = 0 }: HistoryScreenProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const tutorial = usePostOnboardingTutorial();
  const isHistoryHighlightsTutorialStep =
    tutorial.tutorialState.status === 'in-progress' &&
    tutorial.tutorialState.currentStepId === 'daily_highlights_history';
  const {
    state,
    canShowFullScreenPaywall,
    canShowInlinePaywall,
    canUseFeature,
    queuePaywallPrompt,
  } = useAppStore();
  const fontFamily = state.settings.typographyFontFamily;
  const isFreeTier = state.monetization.planTier === 'free';

  const [selectedWeekStartISO, setSelectedWeekStartISO] = useState(() =>
    toDateISO(startOfWeekMonday(new Date()))
  );
  const [isWeekSummaryLoading, setIsWeekSummaryLoading] = useState(false);
  const [weekSummaryPopup, setWeekSummaryPopup] = useState<{ title: string; text: string } | null>(null);

  const selectedWeekStart = useMemo(() => parseDateISO(selectedWeekStartISO), [selectedWeekStartISO]);
  const todayISO = toDateISO(new Date());
  const historyWindowStartISO = useMemo(
    () => toDateISO(addDays(parseDateISO(todayISO), -(HISTORY_FREE_WINDOW_DAYS - 1))),
    [todayISO]
  );

  const isDateLocked = (dateISO: string) => isFreeTier && dateISO < historyWindowStartISO;

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(selectedWeekStart, index)),
    [selectedWeekStart]
  );
  const weekDayISOs = useMemo(() => weekDays.map((date) => toDateISO(date)), [weekDays]);
  const accessibleWeekDayISOs = useMemo(
    () => weekDayISOs.filter((dateISO) => !isDateLocked(dateISO)),
    [historyWindowStartISO, isFreeTier, weekDayISOs]
  );
  const hasLockedDaysInWeek = useMemo(
    () => weekDayISOs.some((dateISO) => isDateLocked(dateISO)),
    [historyWindowStartISO, isFreeTier, weekDayISOs]
  );
  const isWeekFullyLocked = accessibleWeekDayISOs.length === 0;
  const weekDayISOSet = useMemo(() => new Set(weekDayISOs), [weekDayISOs]);
  const reflectionByDateISO = useMemo(
    () =>
      weekDayISOs.reduce<
        Record<string, { highlight?: string; highlightIconId?: HighlightIconId; wentPoorly?: string; wentPoorlyIconId?: ChallengeIconId }>
      >((accumulator, dateISO) => {
        if (isDateLocked(dateISO)) {
          accumulator[dateISO] = {};
          return accumulator;
        }
        const dayLog = state.logsByDate[dateISO];
        accumulator[dateISO] = {
          highlight: dayLog?.dayHighlight,
          highlightIconId: dayLog?.dayHighlightIconId,
          wentPoorly: dayLog?.dayWentPoorly,
          wentPoorlyIconId: dayLog?.dayWentPoorlyIconId,
        };
        return accumulator;
      }, {}),
    [historyWindowStartISO, isFreeTier, state.logsByDate, weekDayISOs]
  );

  const [reflectionPopup, setReflectionPopup] = useState<
    | null
    | {
        dateISO: string;
        kind: 'highlight' | 'went-poorly';
        text: string;
        iconId: HighlightIconId | ChallengeIconId;
      }
  >(null);
  const isPopupOpen = reflectionPopup !== null || weekSummaryPopup !== null;
  useBlurActiveElementOnWeb(isPopupOpen);
  const mainScrollRef = useRef<ScrollView>(null);
  const popupAnim = useRef(new Animated.Value(0)).current;
  const [highlightsSectionY, setHighlightsSectionY] = useState<number | null>(null);

  useEffect(() => {
    if (scrollToTopSignal <= 0) {
      return;
    }
    mainScrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [scrollToTopSignal]);

  // Auto-scroll to highlights section when the tutorial step is active
  useEffect(() => {
    if (!isHistoryHighlightsTutorialStep || highlightsSectionY === null) {
      return;
    }
    requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({
        y: Math.max(0, highlightsSectionY - spacing.md),
        animated: true,
      });
    });
  }, [isHistoryHighlightsTutorialStep, highlightsSectionY]);

  useEffect(() => {
    if (!isPopupOpen) {
      popupAnim.setValue(0);
      return;
    }

    popupAnim.setValue(0);
    Animated.spring(popupAnim, {
      toValue: 1,
      useNativeDriver: true,
      speed: 18,
      bounciness: 10,
    }).start();
  }, [isPopupOpen, popupAnim]);
  const completedTaskCountByDateISO = useMemo(
    () =>
      accessibleWeekDayISOs.reduce<Record<string, number>>((accumulator, dateISO) => {
        accumulator[dateISO] = getCompletedDailyTaskCountForDate(state, dateISO);
        return accumulator;
      }, {}),
    [accessibleWeekDayISOs, state]
  );
  const weekCompletedTaskCount = useMemo(
    () => Object.values(completedTaskCountByDateISO).reduce((count, dayCount) => count + dayCount, 0),
    [completedTaskCountByDateISO]
  );
  const highlightSnippets = useMemo(
    () =>
      accessibleWeekDayISOs
        .map((dateISO) => reflectionByDateISO[dateISO]?.highlight?.trim() ?? '')
        .filter((value) => value.length > 0)
        .slice(0, 4),
    [accessibleWeekDayISOs, reflectionByDateISO]
  );
  const challengeSnippets = useMemo(
    () =>
      accessibleWeekDayISOs
        .map((dateISO) => reflectionByDateISO[dateISO]?.wentPoorly?.trim() ?? '')
        .filter((value) => value.length > 0)
        .slice(0, 4),
    [accessibleWeekDayISOs, reflectionByDateISO]
  );
  const taskRows = useMemo<TaskRow[]>(() => {
    return state.dailyTasks.map((task) => ({
      key: `daily-${task.id}`,
      label: task.title,
      getState: (dateISO: string): TaskState => state.logsByDate[dateISO]?.dailyTaskStates[task.id] ?? 'default',
      isActiveOnDate: (dateISO: string) => {
        const dayIndex = parseDateISO(dateISO).getDay();
        return task.enabledWeekdays.includes(dayIndex as 0 | 1 | 2 | 3 | 4 | 5 | 6);
      },
    }));
  }, [state.dailyTasks, state.logsByDate]);

  const groupedImportantHistory = useMemo(() => {
    const sorted = state.importantHistory
      .filter((entry) => weekDayISOSet.has(entry.dateISO) && !isDateLocked(entry.dateISO))
      .sort((left, right) => {
      if (left.dateISO !== right.dateISO) {
        return left.dateISO > right.dateISO ? -1 : 1;
      }
      return left.completedAtISO > right.completedAtISO ? -1 : 1;
    });

    const groups: Array<{ dateISO: string; entries: typeof sorted }> = [];
    sorted.forEach((entry) => {
      const existing = groups.find((group) => group.dateISO === entry.dateISO);
      if (existing) {
        existing.entries.push(entry);
        return;
      }
      groups.push({ dateISO: entry.dateISO, entries: [entry] });
    });
    return groups;
  }, [historyWindowStartISO, isFreeTier, state.importantHistory, weekDayISOSet]);

  const promptUpgradeForHistory = (screen: string) => {
    const now = new Date();
    const nowISO = now.toISOString();
    const gate = canUseFeature('history_full', now);
    const copy = getPaywallCopy('limit', 'history_full');

    trackEvent('feature_gate_hit', {
      feature_key: 'history_full',
      used: gate.used,
      limit: gate.limit,
      screen,
    });

    if (isFreeTier) {
      queuePaywallPrompt({
        source: 'limit',
        surface: 'fullscreen',
        featureKey: 'history_full',
        screen,
        requestedAtISO: nowISO,
      });
      return;
    }

    const surface = canShowFullScreenPaywall(nowISO)
      ? 'fullscreen'
      : canShowInlinePaywall(nowISO)
        ? 'inline'
        : null;

    if (surface) {
      queuePaywallPrompt({
        source: 'limit',
        surface,
        featureKey: 'history_full',
        screen,
        requestedAtISO: nowISO,
      });
    } else {
      Alert.alert(copy.title, copy.body);
    }
  };

  const promptUpgradeForHistoryLockedSurface = (payload: { surfaceId: string; screen: string }) => {
    trackEvent('locked_surface_tapped', {
      surface_id: payload.surfaceId,
      feature_key: 'history_full',
      screen: payload.screen,
    });
    promptUpgradeForHistory(payload.screen);
  };

  const moveWeek = (deltaWeeks: number) => {
    const nextWeekStartISO = toDateISO(addDays(selectedWeekStart, deltaWeeks * 7));
    const nextWeekEndISO = toDateISO(addDays(parseDateISO(nextWeekStartISO), 6));
    if (nextWeekEndISO < historyWindowStartISO) {
      if (isFreeTier) {
        promptUpgradeForHistoryLockedSurface({
          surfaceId: 'history_week_nav_locked',
          screen: 'history_week_nav',
        });
        return;
      }
      trackEvent('pro_feature_used', {
        feature_key: 'history_full',
        tier: state.monetization.planTier,
      });
    }
    setSelectedWeekStartISO(nextWeekStartISO);
  };

  const goToCurrentWeek = () => {
    setSelectedWeekStartISO(toDateISO(startOfWeekMonday(new Date())));
  };
  const getTaskDayVisualState = (task: TaskRow, dateISO: string): TaskDayVisualState => {
    if (isDateLocked(dateISO)) {
      return 'locked';
    }
    if (!task.isActiveOnDate(dateISO)) {
      return 'inactive';
    }

    const stateValue = task.getState(dateISO);
    if (stateValue === 'completed') {
      return 'completed';
    }
    if (stateValue === 'uncompleted') {
      return 'missed';
    }
    if (dateISO < todayISO) {
      return 'missed';
    }
    return 'pending';
  };

  const openWeekSummary = () => {
    if (isWeekSummaryLoading) {
      return;
    }
    if (isWeekFullyLocked) {
      promptUpgradeForHistoryLockedSurface({
        surfaceId: 'history_week_summary_locked',
        screen: 'history_week_summary',
      });
      return;
    }

    const weekLabel = formatWeekRange(selectedWeekStart);
    const daysWithHighlights = accessibleWeekDayISOs.reduce(
      (count, dateISO) => count + (reflectionByDateISO[dateISO]?.highlight ? 1 : 0),
      0
    );
    const daysWithChallenges = accessibleWeekDayISOs.reduce(
      (count, dateISO) => count + (reflectionByDateISO[dateISO]?.wentPoorly ? 1 : 0),
      0
    );

    setIsWeekSummaryLoading(true);
    void (async () => {
      try {
        const summary = await fetchWeekSketchSummary({
          weekLabel,
          completedTaskCount: weekCompletedTaskCount,
          daysWithHighlights,
          daysWithChallenges,
          highlightSnippets,
          challengeSnippets,
        });
        setWeekSummaryPopup({
          title: `Week sketch - ${weekLabel}`,
          text: summary,
        });
      } finally {
        setIsWeekSummaryLoading(false);
      }
    })();
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView
        ref={mainScrollRef}
        contentContainerStyle={styles.content}
      >
        <View style={styles.headerRow}>
          <Text style={[styles.header, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>History</Text>
          <Pressable onPress={() => navigation.navigate('Settings')} style={styles.headerGearButton}>
            <Cog6ToothIcon color={colors.textSecondary} size={22} strokeWidth={2.2} />
          </Pressable>
        </View>

        <View style={styles.weekControlsCard}>
          <Text style={[styles.weekRange, { fontFamily }]}>{formatWeekRange(selectedWeekStart)}</Text>

          <View style={styles.weekButtonsRow}>
            <Pressable onPress={() => moveWeek(-1)} style={styles.weekArrowButton} hitSlop={8}>
              <Text style={[styles.weekArrowButtonText, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>{'<'}</Text>
            </Pressable>

            <Pressable onPress={goToCurrentWeek} style={styles.currentWeekLinkButton}>
              <Text style={[styles.currentWeekLinkText, { fontFamily }]}>Current week</Text>
            </Pressable>

            <Pressable onPress={() => moveWeek(1)} style={styles.weekArrowButton} hitSlop={8}>
              <Text style={[styles.weekArrowButtonText, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>{'>'}</Text>
            </Pressable>
          </View>

          {!isFreeTier && state.settings.showWeekSummarySection ? (
            <View style={styles.weekSummaryCard}>
              <Text style={[styles.weekCompletedValue, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>
                {weekCompletedTaskCount}
              </Text>
              <Text style={[styles.weekCompletedMeta, { fontFamily }]}>completed tasks this week</Text>
              <Pressable onPress={openWeekSummary} disabled={isWeekSummaryLoading} style={styles.summaryButton}>
                <Text style={[styles.summaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  {isWeekSummaryLoading ? 'Generating sketch...' : 'Summarize this week'}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {isFreeTier ? (
          <Pressable
            onPress={() =>
              promptUpgradeForHistoryLockedSurface({
                surfaceId: 'history_lock_banner',
                screen: 'history_lock_banner',
              })
            }
            style={styles.lockedHistoryCard}
            accessibilityRole="button"
            accessibilityLabel="History is locked. Upgrade to Pro."
          >
            <View style={styles.lockedHistoryPill}>
              <LockClosedIcon color={colors.textSecondary} size={12} strokeWidth={2.6} />
              <Text style={[styles.lockedHistoryPillText, { fontFamily }]}>Feature locked</Text>
            </View>
            <Text style={[styles.lockedHistoryTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
              Past history is locked.
            </Text>
            <Text style={[styles.lockedHistoryBody, { fontFamily }]}>
              {hasLockedDaysInWeek
                ? 'Free shows 14 days. Pro unlocks your full timeline.'
                : 'Unlock full history now so older weeks stay visible as your streak grows.'}
            </Text>
            <Text style={[styles.lockedHistoryCta, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
              Upgrade to Pro
            </Text>
          </Pressable>
        ) : null}

        {state.settings.historyScreenSections.map((section) => {
          const isForcedTutorialSection = section.id === 'history-highlights' && isHistoryHighlightsTutorialStep;
          if (!section.enabled && !isForcedTutorialSection) {
            return null;
          }

          if (section.id === 'history-calendar') {
            return (
              <React.Fragment key={section.id}>
                <View style={styles.tasksSection}>
                  <Text style={[styles.tasksSectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Tasks</Text>
                  {isFreeTier && hasLockedDaysInWeek ? (
                    <Text style={[styles.lockedHistoryHint, { fontFamily }]}>
                      Unlock full history to review older weeks and long-term patterns.
                    </Text>
                  ) : null}
                  {taskRows.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Text style={[styles.emptyTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                        No daily tasks to display
                      </Text>
                      <Text style={[styles.emptySubtitle, { fontFamily }]}>Add daily tasks to see weekly status circles here.</Text>
                    </View>
                  ) : (
                    <>
                      <View style={styles.taskCalendarCard}>
                        <View style={styles.taskCalendarRow}>
                          {weekDays.map((date) => {
                            const dateISO = toDateISO(date);
                            const isLockedDate = isDateLocked(dateISO);
                            return (
                              <View key={`task-calendar-${dateISO}`} style={styles.taskCalendarDayCell}>
                                <Text style={[styles.taskCalendarWeekdayLabel, isLockedDate && styles.taskCalendarLockedLabel, { fontFamily }]}>
                                  {formatWeekdayLabel(date)}
                                </Text>
                                <Text
                                  style={[
                                    styles.taskCalendarDateNumber,
                                    isLockedDate && styles.taskCalendarLockedLabel,
                                    { fontFamily: fontWeightFamily(fontFamily, 'semiBold') },
                                  ]}
                                >
                                  {date.getDate()}
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                      </View>

                      {taskRows.map((task) => (
                        <View key={task.key} style={styles.taskStripItem}>
                          <Text style={[styles.taskStripTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]} numberOfLines={1}>
                            {task.label}
                          </Text>
                          <View style={styles.taskStripRow}>
                            {weekDays.map((date) => {
                              const dateISO = toDateISO(date);
                              const visualState = getTaskDayVisualState(task, dateISO);
                              const isCompleted = visualState === 'completed';
                              const isMissed = visualState === 'missed';
                              const isPending = visualState === 'pending';
                              const isInactive = visualState === 'inactive';
                              const isLocked = visualState === 'locked';

                              return (
                                <View key={`${task.key}-${dateISO}`} style={styles.taskStripDayCell}>
                                  <View
                                    style={[
                                      styles.taskStripDayCircle,
                                      isPending && styles.taskStripDayCirclePending,
                                      isCompleted && styles.taskStripDayCircleCompleted,
                                      isMissed && styles.taskStripDayCircleMissed,
                                      isInactive && styles.taskStripDayCircleInactive,
                                      isLocked && styles.taskStripDayCircleLocked,
                                    ]}
                                  />
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      ))}
                    </>
                  )}
                </View>

                <View style={styles.legendRow}>
                  <View style={[styles.legendBadge, styles.legendDone]}>
                    <Text style={[styles.legendText, { fontFamily }]}>Done</Text>
                  </View>
                  <View style={[styles.legendBadge, styles.legendMissed]}>
                    <Text style={[styles.legendText, { fontFamily }]}>Missed</Text>
                  </View>
                  <View style={[styles.legendBadge, styles.legendPending]}>
                    <Text style={[styles.legendText, { fontFamily }]}>Pending</Text>
                  </View>
                </View>
                <Text style={[styles.legendNote, { fontFamily }]}>
                  Past days with no update are shown as missed.
                </Text>
              </React.Fragment>
            );
          }

          if (section.id === 'history-highlights') {
            return (
              <View
                key={section.id}
                style={styles.tasksSection}
                onLayout={(event) => {
                  const nextY = event.nativeEvent.layout.y;
                  setHighlightsSectionY((previous) =>
                    previous !== null && Math.abs(previous - nextY) < 1 ? previous : nextY
                  );
                }}
              >
                <Text style={[styles.tasksSectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Highlights</Text>
                <TutorialAnchor id="history-highlights-section">
                  <Pressable
                    style={styles.highlightsStripCard}
                    onPress={() => tutorial.recordStepAction('daily_highlights_history')}
                  >
                    <View style={styles.taskStripRow}>
                      {weekDays.map((date) => {
                        const dateISO = toDateISO(date);
                        const isLockedDate = isDateLocked(dateISO);
                        const reflection = reflectionByDateISO[dateISO];
                        const highlightText = reflection?.highlight;
                        const wentPoorlyText = reflection?.wentPoorly;
                        const highlightIconId = reflection?.highlightIconId ?? DEFAULT_HIGHLIGHT_ICON_ID;
                        const wentPoorlyIconId = reflection?.wentPoorlyIconId ?? DEFAULT_CHALLENGE_ICON_ID;

                        return (
                          <View key={`reflection-${dateISO}`} style={styles.taskStripDayCell}>
                            {isLockedDate ? (
                              <Pressable
                                onPress={() =>
                                  promptUpgradeForHistoryLockedSurface({
                                    surfaceId: 'history_reflection_locked_day',
                                    screen: 'history_reflection_locked_day',
                                  })
                                }
                                style={[styles.taskStripDayCircle, styles.taskStripDayCircleLocked]}
                                accessibilityRole="button"
                                accessibilityLabel="Locked history day. Upgrade to Pro."
                              />
                            ) : highlightText || wentPoorlyText ? (
                              <View style={styles.highlightsDayStack}>
                                {highlightText ? (
                                  <Pressable
                                    onPress={() => {
                                      tutorial.recordStepAction('daily_highlights_history');
                                      setReflectionPopup({
                                        dateISO,
                                        kind: 'highlight',
                                        text: highlightText,
                                        iconId: highlightIconId,
                                      });
                                    }}
                                    style={({ pressed }) => [
                                      styles.reflectionIconPill,
                                      styles.reflectionIconPillHighlight,
                                      pressed && styles.reflectionIconPressed,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel="View highlight"
                                  >
                                    {React.createElement(getHighlightIconOption(highlightIconId).Icon, {
                                      color: colors.accent,
                                      size: 16,
                                      strokeWidth: 2.3,
                                    })}
                                  </Pressable>
                                ) : null}

                                {wentPoorlyText ? (
                                  <Pressable
                                    onPress={() => {
                                      tutorial.recordStepAction('daily_highlights_history');
                                      setReflectionPopup({
                                        dateISO,
                                        kind: 'went-poorly',
                                        text: wentPoorlyText,
                                        iconId: wentPoorlyIconId,
                                      });
                                    }}
                                    style={({ pressed }) => [
                                      styles.reflectionIconPill,
                                      styles.reflectionIconPillWentPoorly,
                                      pressed && styles.reflectionIconPressed,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel="View what went poorly"
                                  >
                                    {React.createElement(getChallengeIconOption(wentPoorlyIconId).Icon, {
                                      color: colors.danger,
                                      size: 16,
                                      strokeWidth: 2.3,
                                    })}
                                  </Pressable>
                                ) : null}
                              </View>
                            ) : (
                              <View style={[styles.taskStripDayCircle, styles.taskStripDayCircleInactive]} />
                            )}
                          </View>
                        );
                      })}
                    </View>
                  </Pressable>
                </TutorialAnchor>
              </View>
            );
          }

          return (
            <View key={section.id} style={styles.importantSection}>
              <Text style={[styles.importantHeader, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                Important completions
              </Text>

              {groupedImportantHistory.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={[styles.emptyTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                    No important tasks this week
                  </Text>
                  <Text style={[styles.emptySubtitle, { fontFamily }]}>
                    Complete or miss an important task and it will appear for this week.
                  </Text>
                </View>
              ) : (
                groupedImportantHistory.map((group) => (
                  <View key={group.dateISO} style={styles.dayCard}>
                    <Text style={[styles.dayTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                      {formatDateHeader(group.dateISO)}
                    </Text>
                    {group.entries.map((entry) => {
                      const isMissed = entry.status === 'missed';
                      return (
                        <View key={entry.id} style={[styles.entryRow, isMissed && styles.entryRowMissed]}>
                          <Text style={[styles.entryTitle, isMissed && styles.entryTitleMissed, { fontFamily }]}>{entry.taskTitle}</Text>
                          <Text style={[styles.entryMeta, isMissed && styles.entryMetaMissed, { fontFamily }]}>
                            {entry.taskType === 'daily' ? 'Daily' : 'One-time'} - {formatImportantStatus(entry.status)} -{' '}
                            {formatCompletionTime(entry.completedAtISO)}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ))
              )}
            </View>
          );
        })}

        {reflectionPopup ? (
          <Modal transparent visible animationType="none" onRequestClose={() => setReflectionPopup(null)}>
            <Pressable style={styles.popupBackdrop} onPress={() => setReflectionPopup(null)}>
              <Animated.View
                style={[
                  styles.popupBubble,
                  reflectionPopup.kind === 'highlight' ? styles.popupBubbleHighlight : styles.popupBubbleWentPoorly,
                  {
                    opacity: popupAnim,
                    transform: [
                      {
                        translateY: popupAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [10, 0],
                        }),
                      },
                      {
                        scale: popupAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.9, 1],
                        }),
                      },
                      {
                        rotate: popupAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['-2deg', '0deg'],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <View style={styles.popupHeaderRow}>
                  {reflectionPopup.kind === 'highlight'
                    ? React.createElement(getHighlightIconOption(reflectionPopup.iconId as HighlightIconId).Icon, {
                        color: colors.accent,
                        size: 20,
                        strokeWidth: 2.4,
                      })
                    : React.createElement(getChallengeIconOption(reflectionPopup.iconId as ChallengeIconId).Icon, {
                        color: colors.danger,
                        size: 20,
                        strokeWidth: 2.4,
                      })}
                  <Text style={[styles.popupTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                    {reflectionPopup.kind === 'highlight' ? 'Highlight' : 'Needs work'}
                  </Text>
                </View>
                <Text style={[styles.popupText, { fontFamily }]}>{reflectionPopup.text}</Text>
              </Animated.View>
            </Pressable>
          </Modal>
        ) : null}
        {weekSummaryPopup ? (
          <Modal transparent visible animationType="none" onRequestClose={() => setWeekSummaryPopup(null)}>
            <Pressable style={styles.popupBackdrop} onPress={() => setWeekSummaryPopup(null)}>
              <Animated.View
                style={[
                  styles.popupBubble,
                  styles.popupBubbleSummary,
                  {
                    opacity: popupAnim,
                    transform: [
                      {
                        translateY: popupAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [10, 0],
                        }),
                      },
                      {
                        scale: popupAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.9, 1],
                        }),
                      },
                      {
                        rotate: popupAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['-2deg', '0deg'],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Text style={[styles.popupTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  {weekSummaryPopup.title}
                </Text>
                <Text style={[styles.popupText, { fontFamily }]}>{weekSummaryPopup.text}</Text>
              </Animated.View>
            </Pressable>
          </Modal>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  const compactY = (value: number) => value * 0.7;

  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      paddingHorizontal: spacing.md,
      paddingBottom: compactY(spacing.xl),
    },
    headerRow: {
      marginTop: compactY(spacing.sm),
      marginBottom: compactY(spacing.md),
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
      minHeight: 40,
    },
    headerGearButton: {
      position: 'absolute',
      right: 0,
      top: 2,
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
    },
    header: {
      fontSize: 40,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    weekControlsCard: {
      marginBottom: compactY(spacing.md),
      alignItems: 'center',
    },
    lockedHistoryCard: {
      marginBottom: compactY(spacing.md),
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: compactY(spacing.sm),
      gap: 4,
    },
    lockedHistoryPill: {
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
    lockedHistoryPillText: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    lockedHistoryTitle: {
      color: colors.textPrimary,
      fontSize: 15,
    },
    lockedHistoryBody: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 16,
    },
    lockedHistoryCta: {
      color: colors.accent,
      fontSize: 13,
      marginTop: 2,
    },
    lockedHistoryHint: {
      marginTop: 3,
      marginBottom: 8,
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 16,
    },
    weekRange: {
      color: colors.textSecondary,
      fontSize: 16,
      marginTop: compactY(2),
      textAlign: 'center',
    },
    weekButtonsRow: {
      marginTop: compactY(spacing.sm),
      flexDirection: 'row',
      gap: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    weekSummaryCard: {
      marginTop: compactY(spacing.sm),
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: compactY(spacing.sm),
      alignItems: 'center',
      width: '100%',
    },
    weekCompletedValue: {
      marginTop: compactY(2),
      color: colors.accent,
      fontSize: 32,
      textAlign: 'center',
    },
    weekCompletedMeta: {
      color: colors.textSecondary,
      fontSize: 13,
      textAlign: 'center',
    },
    summaryButton: {
      marginTop: compactY(spacing.sm),
      width: '100%',
      minHeight: 40,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    summaryButtonText: {
      color: colors.textPrimary,
      fontSize: 13,
      textAlign: 'center',
    },
    weekArrowButton: {
      minWidth: 26,
      minHeight: 26,
      alignItems: 'center',
      justifyContent: 'center',
    },
    weekArrowButtonText: {
      color: colors.textPrimary,
      fontSize: 22,
      lineHeight: 22,
      textAlign: 'center',
    },
    currentWeekLinkButton: {
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 6,
      paddingHorizontal: spacing.sm,
    },
    currentWeekLinkText: {
      color: colors.textPrimary,
      fontSize: 14,
      textAlign: 'center',
    },
    tasksSection: {
      marginBottom: compactY(spacing.sm),
    },
    tasksSectionTitle: {
      color: colors.textPrimary,
      fontSize: 18,
      marginBottom: compactY(spacing.xs),
    },
    taskCalendarCard: {
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: compactY(spacing.sm),
      marginBottom: compactY(spacing.sm),
    },
    taskCalendarRow: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
    },
    taskCalendarDayCell: {
      width: '14%',
      alignItems: 'center',
      justifyContent: 'flex-start',
    },
    taskCalendarWeekdayLabel: {
      color: colors.textSecondary,
      fontSize: 11,
      marginBottom: compactY(4),
      textAlign: 'center',
    },
    taskCalendarDateNumber: {
      color: colors.textPrimary,
      fontSize: 13,
      textAlign: 'center',
      lineHeight: 18,
    },
    taskCalendarLockedLabel: {
      opacity: 0.4,
    },
    taskStripItem: {
      paddingVertical: compactY(spacing.xs),
      marginBottom: compactY(spacing.sm),
    },
    taskStripTitle: {
      color: colors.textPrimary,
      fontSize: 15,
      marginBottom: compactY(spacing.xs),
    },
    taskStripRow: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    taskStripDayCell: {
      width: '14%',
      alignItems: 'center',
      justifyContent: 'center',
    },
    taskStripDayCircle: {
      width: 32,
      height: 32,
      borderRadius: 8,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    taskStripDayCirclePending: {
      borderColor: colors.borderStrong,
      backgroundColor: colors.surfaceSoft,
    },
    taskStripDayCircleCompleted: {
      borderColor: colors.accent,
      backgroundColor: colors.accent,
    },
    taskStripDayCircleMissed: {
      borderColor: colors.danger,
      backgroundColor: colors.danger,
    },
    taskStripDayCircleInactive: {
      borderColor: colors.border,
      backgroundColor: 'transparent',
      opacity: 0.45,
    },
    taskStripDayCircleLocked: {
      borderColor: colors.border,
      borderStyle: 'dashed',
      backgroundColor: colors.surfaceSoft,
      opacity: 0.7,
    },
    highlightsStripCard: {
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: compactY(spacing.sm),
    },
    highlightsDayStack: {
      minHeight: compactY(66),
      justifyContent: 'center',
      alignItems: 'center',
      gap: compactY(6),
    },
    reflectionIconPill: {
      width: 28,
      height: 28,
      borderWidth: 1,
      borderRadius: 8,
      borderStyle: 'dashed',
      alignItems: 'center',
      justifyContent: 'center',
    },
    reflectionIconPillHighlight: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
      transform: [{ rotate: '-1.5deg' }],
    },
    reflectionIconPillWentPoorly: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
      transform: [{ rotate: '1.4deg' }],
    },
    reflectionIconPressed: {
      opacity: 0.9,
    },
    popupBackdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
    },
    popupBubble: {
      width: '100%',
      maxWidth: 420,
      borderRadius: 18,
      borderWidth: 1.2,
      borderStyle: 'dashed',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    popupBubbleHighlight: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    popupBubbleWentPoorly: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    popupBubbleSummary: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    popupHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      marginBottom: compactY(spacing.xs),
    },
    popupTitle: {
      color: colors.textPrimary,
      fontSize: 16,
    },
    popupText: {
      color: colors.textPrimary,
      fontSize: 14,
      lineHeight: 20,
    },
    legendRow: {
      marginTop: compactY(spacing.md),
      flexDirection: 'row',
      gap: spacing.sm,
    },
    legendBadge: {
      flex: 1,
      borderRadius: 999,
      paddingHorizontal: spacing.xs,
      paddingVertical: compactY(10),
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
    },
    legendDone: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    legendMissed: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    legendPending: {
      backgroundColor: colors.surfaceSoft,
      borderColor: colors.borderStrong,
    },
    legendText: {
      color: colors.textPrimary,
      fontSize: 13,
      textAlign: 'center',
    },
    legendNote: {
      marginTop: compactY(spacing.xs),
      color: colors.textSecondary,
      fontSize: 12,
      textAlign: 'center',
    },
    importantSection: {
      marginTop: compactY(spacing.lg),
    },
    importantHeader: {
      color: colors.textPrimary,
      fontSize: 22,
      marginBottom: compactY(spacing.sm),
    },
    emptyCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.card,
      paddingHorizontal: spacing.md,
      paddingVertical: compactY(spacing.md),
      alignItems: 'center',
    },
    emptyTitle: {
      color: colors.textPrimary,
      fontSize: 17,
      marginBottom: compactY(4),
    },
    emptySubtitle: {
      color: colors.textSecondary,
      fontSize: 13,
      textAlign: 'center',
    },
    dayCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.card,
      paddingHorizontal: spacing.md,
      paddingVertical: compactY(spacing.md),
      marginBottom: compactY(spacing.md),
    },
    dayTitle: {
      color: colors.textPrimary,
      fontSize: 16,
      marginBottom: compactY(spacing.sm),
    },
    entryRow: {
      paddingTop: compactY(spacing.sm),
      marginTop: compactY(spacing.sm),
    },
    entryRowMissed: {
      backgroundColor: colors.dangerSoft,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingHorizontal: spacing.sm,
      paddingBottom: compactY(spacing.sm),
    },
    entryTitle: {
      color: colors.textPrimary,
      fontSize: 15,
    },
    entryTitleMissed: {
      color: colors.danger,
    },
    entryMeta: {
      color: colors.textSecondary,
      fontSize: 12,
      marginTop: compactY(2),
    },
    entryMetaMissed: {
      color: colors.danger,
    },
  });
}
