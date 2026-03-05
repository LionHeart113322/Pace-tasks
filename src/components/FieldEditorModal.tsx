import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { LockClosedIcon } from 'react-native-heroicons/outline';

import {
  HIGHLIGHT_MAX_LENGTH,
  REFLECTION_NOTE_MAX_LENGTH,
  TASK_TITLE_MAX_LENGTH,
  sanitizeTaskTitleInput,
} from '../constants/inputLimits';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import { TASK_EDITOR_MODAL_TUTORIAL_ANCHOR_IDS } from '../tutorial/postOnboarding/modalSpotlightTargets';
import { TutorialAnchor } from '../tutorial/postOnboarding/TutorialAnchor';
import { TutorialModalOverlay } from '../tutorial/postOnboarding/TutorialModalOverlay';
import type { AnchorRect } from '../tutorial/postOnboarding/types';
import { usePostOnboardingTutorial } from '../tutorial/postOnboarding/usePostOnboardingTutorial';
import { trackEvent } from '../services/analytics';
import { getFreeLimitErrorMessage } from '../services/freeLimits';
import {
  DEFAULT_TASK_REMINDER_COUNT,
  DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
  DEFAULT_CHALLENGE_ICON_ID,
  DEFAULT_HIGHLIGHT_ICON_ID,
  type AppStoreMutationResult,
  type ChallengeIconId,
  type CheckinTime,
  type HighlightIconId,
  type TaskType,
  type WeekdayIndex,
  normalizeTaskReminderSettings,
} from '../types/models';
import { isValidDateISO, parseDateISO, toDateISO } from '../utils/date';
import { CHALLENGE_ICON_OPTIONS, HIGHLIGHT_ICON_OPTIONS } from '../utils/reflectionIcons';
import { useBlurActiveElementOnWeb } from '../utils/webFocus';

export type TaskEditorDraft = {
  taskType: TaskType;
  title: string;
  dateISO: string;
  important: boolean;
  hasDueTime: boolean;
  dueTime?: CheckinTime;
  remindersEnabled: boolean;
  reminderCount: number;
  reminderIntervalMinutes: number;
  enabledWeekdays: WeekdayIndex[];
  applyToThisDayOnly: boolean;
};

type FieldEditorModalProps = {
  visible: boolean;
  title: string;
  fontFamily: string;
  onClose: () => void;
  submitLabel?: string;
  mode: 'text' | 'task';
  value?: string;
  placeholder?: string;
  onSaveText?: (value: string, iconId?: HighlightIconId | ChallengeIconId) => void;
  reflectionKind?: 'highlight' | 'went-poorly';
  reflectionIconId?: HighlightIconId | ChallengeIconId;
  taskValue?: TaskEditorDraft;
  onSaveTask?: (value: TaskEditorDraft) => AppStoreMutationResult | undefined;
  showApplyToDayToggle?: boolean;
  smartRemindersLocked?: boolean;
  onPressSmartRemindersUpgrade?: () => void;
};

const CALENDAR_WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function resolveReflectionIcon(
  kind?: 'highlight' | 'went-poorly',
  iconId?: HighlightIconId | ChallengeIconId
): HighlightIconId | ChallengeIconId | undefined {
  if (!kind) {
    return undefined;
  }
  if (iconId) {
    return iconId;
  }
  return kind === 'highlight' ? DEFAULT_HIGHLIGHT_ICON_ID : DEFAULT_CHALLENGE_ICON_ID;
}

function toNumber(value: string, max: number): number {
  const parsed = Number(value.replace(/[^0-9]/g, ''));
  if (Number.isNaN(parsed)) {
    return 0;
  }
  return Math.min(max, Math.max(0, parsed));
}

function normalizeDateISO(value: string, fallbackDateISO: string): string {
  return isValidDateISO(value) ? value : fallbackDateISO;
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function buildCalendarDays(visibleMonth: Date): Date[] {
  const firstDayOfMonth = startOfMonth(visibleMonth);
  const firstGridDay = new Date(
    firstDayOfMonth.getFullYear(),
    firstDayOfMonth.getMonth(),
    1 - firstDayOfMonth.getDay()
  );
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(firstGridDay);
    date.setDate(firstGridDay.getDate() + index);
    return date;
  });
}

function isRectEqual(previousRect: AnchorRect | null, nextRect: AnchorRect): boolean {
  return Boolean(
    previousRect &&
      Math.abs(previousRect.x - nextRect.x) < 1 &&
      Math.abs(previousRect.y - nextRect.y) < 1 &&
      Math.abs(previousRect.width - nextRect.width) < 1 &&
      Math.abs(previousRect.height - nextRect.height) < 1
  );
}

export function FieldEditorModal({
  visible,
  title,
  fontFamily,
  onClose,
  submitLabel = 'Save',
  mode,
  value = '',
  placeholder = '',
  onSaveText,
  reflectionKind,
  reflectionIconId,
  taskValue,
  onSaveTask,
  showApplyToDayToggle = false,
  smartRemindersLocked = false,
  onPressSmartRemindersUpgrade,
}: FieldEditorModalProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const tutorial = usePostOnboardingTutorial();
  useBlurActiveElementOnWeb(visible);
  const [textDraft, setTextDraft] = useState(value);
  const [reflectionIconDraft, setReflectionIconDraft] = useState<HighlightIconId | ChallengeIconId | undefined>(() =>
    resolveReflectionIcon(reflectionKind, reflectionIconId)
  );
  const todayISO = useMemo(() => toDateISO(new Date()), []);

  const initialTaskDraft = useMemo<TaskEditorDraft>(
    () => {
      if (taskValue) {
        const reminderSettings = normalizeTaskReminderSettings(
          taskValue.reminderCount,
          taskValue.reminderIntervalMinutes
        );
        if (taskValue.taskType === 'one-time') {
          return {
            ...taskValue,
            dateISO: normalizeDateISO(taskValue.dateISO, todayISO),
            reminderCount: reminderSettings.reminderCount,
            reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
          };
        }
        return {
          ...taskValue,
          reminderCount: reminderSettings.reminderCount,
          reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
        };
      }

      return {
        taskType: 'one-time',
        title: '',
        dateISO: todayISO,
        important: false,
        hasDueTime: false,
        dueTime: undefined,
        remindersEnabled: false,
        reminderCount: DEFAULT_TASK_REMINDER_COUNT,
        reminderIntervalMinutes: DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
        enabledWeekdays: [0, 1, 2, 3, 4, 5, 6],
        applyToThisDayOnly: false,
      };
    },
    [taskValue, todayISO]
  );

  const [taskDraft, setTaskDraft] = useState<TaskEditorDraft>(initialTaskDraft);
  const [hourDraft, setHourDraft] = useState(() => `${initialTaskDraft.dueTime?.hour ?? 9}`);
  const [minuteDraft, setMinuteDraft] = useState(() => `${initialTaskDraft.dueTime?.minute ?? 0}`.padStart(2, '0'));
  const [reminderCountDraft, setReminderCountDraft] = useState(() => `${initialTaskDraft.reminderCount}`);
  const [reminderIntervalDraft, setReminderIntervalDraft] = useState(
    () => `${initialTaskDraft.reminderIntervalMinutes}`
  );
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [taskSaveError, setTaskSaveError] = useState<string | null>(null);
  const [visibleCalendarMonth, setVisibleCalendarMonth] = useState(() =>
    startOfMonth(parseDateISO(normalizeDateISO(initialTaskDraft.dateISO, todayISO)))
  );
  const minuteInputRef = useRef<TextInput>(null);
  const sheetRef = useRef<View>(null);
  const [sheetRect, setSheetRect] = useState<AnchorRect | null>(null);
  const measureSheetRect = useCallback(() => {
    const sheetNode = sheetRef.current;
    if (!sheetNode) {
      setSheetRect((previous) => (previous ? null : previous));
      return;
    }

    sheetNode.measureInWindow((x, y, width, height) => {
      if (width <= 1 || height <= 1) {
        setSheetRect((previous) => (previous ? null : previous));
        return;
      }

      const nextRect: AnchorRect = {
        x,
        y,
        width,
        height,
      };
      setSheetRect((previous) => (isRectEqual(previous, nextRect) ? previous : nextRect));
    });
  }, []);

  const onSheetLayout = useCallback(() => {
    measureSheetRect();
  }, [measureSheetRect]);

  const selectedDateISO = useMemo(
    () => normalizeDateISO(taskDraft.dateISO, todayISO),
    [taskDraft.dateISO, todayISO]
  );
  const selectedDate = useMemo(() => parseDateISO(selectedDateISO), [selectedDateISO]);
  const selectedDateLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(selectedDate),
    [selectedDate]
  );
  const visibleMonthLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
      }).format(visibleCalendarMonth),
    [visibleCalendarMonth]
  );
  const calendarDays = useMemo(() => buildCalendarDays(visibleCalendarMonth), [visibleCalendarMonth]);

  useEffect(() => {
    if (!visible) {
      setSheetRect(null);
      return;
    }

    setTextDraft(value);
    setReflectionIconDraft(resolveReflectionIcon(reflectionKind, reflectionIconId));
    setTaskDraft(initialTaskDraft);
    setHourDraft(`${initialTaskDraft.dueTime?.hour ?? 9}`);
    setMinuteDraft(`${initialTaskDraft.dueTime?.minute ?? 0}`.padStart(2, '0'));
    setReminderCountDraft(`${initialTaskDraft.reminderCount}`);
    setReminderIntervalDraft(`${initialTaskDraft.reminderIntervalMinutes}`);
    setIsCalendarOpen(false);
    setTaskSaveError(null);
    setVisibleCalendarMonth(startOfMonth(parseDateISO(normalizeDateISO(initialTaskDraft.dateISO, todayISO))));
    requestAnimationFrame(() => {
      measureSheetRect();
    });
  }, [initialTaskDraft, measureSheetRect, todayISO, value, visible]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    requestAnimationFrame(() => {
      measureSheetRect();
    });
  }, [measureSheetRect, tutorial.tutorialState.currentStepId, tutorial.tutorialState.status, visible]);

  const reminderPreview = useMemo(
    () => normalizeTaskReminderSettings(reminderCountDraft, reminderIntervalDraft),
    [reminderCountDraft, reminderIntervalDraft]
  );
  const reminderLeadMinutes = reminderPreview.reminderCount * reminderPreview.reminderIntervalMinutes;
  const isImportantLocked = smartRemindersLocked && !taskDraft.important;

  const handlePressSmartRemindersUpgrade = useCallback(
    (surfaceId: string) => {
      trackEvent('locked_surface_tapped', {
        surface_id: surfaceId,
        feature_key: 'smart_reminders',
        screen: 'task_editor_modal',
      });
      onPressSmartRemindersUpgrade?.();
    },
    [onPressSmartRemindersUpgrade]
  );

  const onHourDraftChange = (nextHourText: string) => {
    const normalized = nextHourText.replace(/[^0-9]/g, '').slice(0, 2);
    setHourDraft(normalized);

    if (normalized.length === 0) {
      return;
    }

    if (normalized.length === 1) {
      const firstDigit = Number(normalized);
      if (firstDigit >= 3 && firstDigit <= 9) {
        minuteInputRef.current?.focus();
      }
      return;
    }

    const hourValue = Number(normalized);
    if (hourValue >= 0 && hourValue <= 23) {
      minuteInputRef.current?.focus();
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View ref={sheetRef} collapsable={false} onLayout={onSheetLayout} style={styles.sheet}>
          <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{title}</Text>

          {mode === 'text' ? (
            <View style={styles.textWrap}>
              <TextInput
                value={textDraft}
                onChangeText={setTextDraft}
                placeholder={placeholder}
                maxLength={reflectionKind === 'highlight' ? HIGHLIGHT_MAX_LENGTH : REFLECTION_NOTE_MAX_LENGTH}
                placeholderTextColor={colors.textSecondary}
                style={[styles.input, { fontFamily }]}
                multiline
                autoFocus
                textAlignVertical="top"
              />

              {reflectionKind ? (
                <View style={styles.iconPickerWrap}>
                  <Text style={[styles.iconPickerLabel, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                    Calendar icon
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.iconRow}>
                    {(reflectionKind === 'highlight' ? HIGHLIGHT_ICON_OPTIONS : CHALLENGE_ICON_OPTIONS).map((option) => {
                      const isSelected = reflectionIconDraft === option.id;
                      const accentColor = reflectionKind === 'highlight' ? colors.accent : colors.danger;
                      const accentSoft = reflectionKind === 'highlight' ? colors.accentSoft : colors.dangerSoft;

                      return (
                        <Pressable
                          key={option.id}
                          onPress={() => setReflectionIconDraft(option.id)}
                          style={({ pressed }) => [
                            styles.iconButton,
                            { backgroundColor: isSelected ? accentSoft : colors.surfaceSoft, borderColor: isSelected ? accentColor : colors.border },
                            pressed && styles.iconButtonPressed,
                          ]}
                        >
                          <option.Icon
                            color={isSelected ? accentColor : colors.textSecondary}
                            size={20}
                            strokeWidth={2.2}
                          />
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.taskWrap}>
              <TutorialAnchor id="modal-task-title-input">
                <TextInput
                  value={taskDraft.title}
                  onChangeText={(nextTitle) => {
                    const normalizedTitle = sanitizeTaskTitleInput(nextTitle);
                    setTaskDraft((previous) => ({ ...previous, title: normalizedTitle }));
                    if (normalizedTitle.trim().length > 0) {
                      tutorial.recordStepAction(taskDraft.taskType === 'daily' ? 'daily_name_task' : 'one_time_name_task', {
                        title: normalizedTitle.trim(),
                      });
                    }
                  }}
                  placeholder="Task title"
                  maxLength={TASK_TITLE_MAX_LENGTH}
                  placeholderTextColor={colors.textSecondary}
                  style={[styles.singleLineInput, { fontFamily }]}
                  autoFocus
                />
              </TutorialAnchor>

              <TutorialAnchor id="modal-important-toggle">
                <Pressable
                  onPress={isImportantLocked ? () => handlePressSmartRemindersUpgrade('task_editor_important_toggle_locked') : undefined}
                  style={styles.toggleRow}
                  accessibilityRole="button"
                  accessibilityLabel={isImportantLocked ? 'Important priority is locked on Free. Upgrade to Pro.' : 'Important toggle'}
                >
                  <View style={styles.toggleLabelWithBadge}>
                    <Text style={[styles.toggleLabel, { fontFamily }]}>Important</Text>
                    {isImportantLocked ? (
                      <View style={styles.lockBadge}>
                        <LockClosedIcon color={colors.textSecondary} size={10} strokeWidth={2.5} />
                        <Text style={[styles.lockBadgeText, { fontFamily }]}>Feature locked</Text>
                      </View>
                    ) : null}
                  </View>
                  <Switch
                    value={taskDraft.important}
                    onValueChange={(nextValue) => {
                      setTaskDraft((previous) => ({
                        ...previous,
                        important: nextValue,
                      }));
                      if (taskDraft.taskType === 'one-time') {
                        tutorial.recordStepAction('one_time_important', {
                          important: nextValue,
                        });
                      }
                    }}
                    trackColor={{ false: colors.borderStrong, true: colors.accent }}
                    thumbColor={colors.surface}
                    disabled={isImportantLocked}
                  />
                </Pressable>
              </TutorialAnchor>

              <TutorialAnchor id="modal-due-time-toggle">
                <View style={styles.toggleRow}>
                  <Text style={[styles.toggleLabel, { fontFamily }]}>Due time</Text>
                  <Switch
                    value={taskDraft.hasDueTime}
                    onValueChange={(nextValue) => {
                      setTaskDraft((previous) => ({
                        ...previous,
                        hasDueTime: nextValue,
                        remindersEnabled: nextValue ? previous.remindersEnabled : false,
                      }));
                      tutorial.recordStepAction('daily_due_time_intro', {
                        dueTime: {
                          hour: toNumber(hourDraft, 23),
                          minute: toNumber(minuteDraft, 59),
                        },
                      });
                    }}
                    trackColor={{ false: colors.borderStrong, true: colors.accent }}
                    thumbColor={colors.surface}
                  />
                </View>
              </TutorialAnchor>

              {taskDraft.hasDueTime ? (
                <>
                  <View style={styles.timeRow}>
                    <TextInput
                      value={hourDraft}
                      onChangeText={onHourDraftChange}
                      keyboardType="number-pad"
                      maxLength={2}
                      style={[styles.timeInput, { fontFamily }]}
                      placeholder="HH"
                      placeholderTextColor={colors.textSecondary}
                    />
                    <Text style={[styles.timeSeparator, { fontFamily }]}>:</Text>
                    <TextInput
                      ref={minuteInputRef}
                      value={minuteDraft}
                      onChangeText={(nextValue) => setMinuteDraft(nextValue.replace(/[^0-9]/g, '').slice(0, 2))}
                      keyboardType="number-pad"
                      maxLength={2}
                      style={[styles.timeInput, { fontFamily }]}
                      placeholder="MM"
                      placeholderTextColor={colors.textSecondary}
                    />
                  </View>

                  <TutorialAnchor id="modal-reminders-toggle">
                    <View style={styles.toggleRow}>
                      <Text style={[styles.toggleLabel, { fontFamily }]}>Reminders</Text>
                      <Switch
                        value={taskDraft.remindersEnabled}
                        onValueChange={(nextValue) => {
                          setTaskDraft((previous) => ({
                            ...previous,
                            remindersEnabled: nextValue,
                          }));
                          tutorial.recordStepAction('daily_reminders_intro', {
                            remindersEnabled: nextValue,
                            reminderCount: toNumber(reminderCountDraft, 99),
                            reminderIntervalMinutes: toNumber(reminderIntervalDraft, 999),
                          });
                        }}
                        trackColor={{ false: colors.borderStrong, true: colors.accent }}
                        thumbColor={colors.surface}
                      />
                    </View>
                  </TutorialAnchor>

                  {taskDraft.remindersEnabled ? (
                    smartRemindersLocked ? (
                      <Pressable
                        onPress={() => handlePressSmartRemindersUpgrade('task_editor_reminders_locked_card')}
                        style={styles.lockedRemindersCard}
                        accessibilityRole="button"
                        accessibilityLabel="Advanced reminders are locked. Upgrade to Pro."
                      >
                        <Text
                          style={[
                            styles.lockedRemindersTitle,
                            { fontFamily: fontWeightFamily(fontFamily, 'semiBold') },
                          ]}
                        >
                          Advanced reminders are locked.
                        </Text>
                        <Text style={[styles.lockedRemindersBody, { fontFamily }]}>
                          Run reminder sequences and overdue escalation so tasks do not drift.
                        </Text>
                        <Text style={[styles.lockedRemindersCta, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                          Upgrade to Pro
                        </Text>
                      </Pressable>
                    ) : (
                      <View style={styles.reminderSettingsRow}>
                        <View style={styles.reminderSettingField}>
                          <Text style={[styles.reminderSettingLabel, { fontFamily }]}>Count</Text>
                          <TextInput
                            value={reminderCountDraft}
                            onChangeText={(nextValue) =>
                              setReminderCountDraft(nextValue.replace(/[^0-9]/g, '').slice(0, 2))
                            }
                            keyboardType="number-pad"
                            maxLength={2}
                            style={[styles.reminderSettingInput, { fontFamily }]}
                            placeholder="6"
                            placeholderTextColor={colors.textSecondary}
                          />
                        </View>

                        <View style={styles.reminderSettingField}>
                          <Text style={[styles.reminderSettingLabel, { fontFamily }]}>Time between (min)</Text>
                          <TextInput
                            value={reminderIntervalDraft}
                            onChangeText={(nextValue) =>
                              setReminderIntervalDraft(nextValue.replace(/[^0-9]/g, '').slice(0, 3))
                            }
                            keyboardType="number-pad"
                            maxLength={3}
                            style={[styles.reminderSettingInput, { fontFamily }]}
                            placeholder="30"
                            placeholderTextColor={colors.textSecondary}
                          />
                        </View>
                      </View>
                    )
                  ) : null}

                  {taskDraft.remindersEnabled ? (
                    <Text style={[styles.reminderHint, { fontFamily }]}>
                      {smartRemindersLocked
                        ? 'Free keeps one reminder per task. Pro unlocks custom reminder sequences.'
                        : `Reminders will start ${reminderLeadMinutes} minutes before the due time (${reminderPreview.reminderCount} x ${reminderPreview.reminderIntervalMinutes} min).`}
                    </Text>
                  ) : null}
                </>
              ) : null}

              {taskDraft.taskType === 'daily' ? (
                <TutorialAnchor id="modal-weekdays-selector">
                  <View style={styles.weekdayWrap}>
                  {CALENDAR_WEEKDAY_LABELS.map((label, index) => {
                    const isEnabled = taskDraft.enabledWeekdays.includes(index as WeekdayIndex);
                    return (
                      <Pressable
                        key={`${label}-${index}`}
                        style={[styles.weekdayPill, isEnabled && styles.weekdayPillActive]}
                        onPress={() => {
                          const currentDays = taskDraft.enabledWeekdays;
                          const hasDay = currentDays.includes(index as WeekdayIndex);
                          const nextWeekdays = hasDay
                            ? currentDays.length === 1
                              ? currentDays
                              : (currentDays.filter((day) => day !== index) as WeekdayIndex[])
                            : ([...currentDays, index as WeekdayIndex].sort((a, b) => a - b) as WeekdayIndex[]);
                          setTaskDraft((previous) => ({
                            ...previous,
                            enabledWeekdays: nextWeekdays,
                          }));
                          tutorial.recordStepAction('daily_weekdays', {
                            enabledWeekdays: nextWeekdays,
                          });
                        }}
                      >
                        <Text
                          style={[
                            styles.weekdayPillLabel,
                            isEnabled && styles.weekdayPillLabelActive,
                            { fontFamily: fontWeightFamily(fontFamily, 'semiBold') },
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                  </View>
                </TutorialAnchor>
              ) : (
                <View style={styles.datePickerWrap}>
                  <Pressable
                    onPress={() => setIsCalendarOpen((current) => !current)}
                    style={styles.dateTrigger}
                  >
                    <View style={styles.dateTriggerTextWrap}>
                      <Text style={[styles.dateTriggerTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                        {selectedDateLabel}
                      </Text>
                      <Text style={[styles.dateTriggerSubtitle, { fontFamily }]}>{selectedDateISO}</Text>
                    </View>
                    <Text style={[styles.dateTriggerAction, { fontFamily }]}>
                      {isCalendarOpen ? 'Hide' : 'Change'}
                    </Text>
                  </Pressable>

                  {isCalendarOpen ? (
                    <View style={styles.calendarPanel}>
                      <View style={styles.calendarHeader}>
                        <Pressable
                          style={styles.calendarNavButton}
                          onPress={() =>
                            setVisibleCalendarMonth(
                              (current) => new Date(current.getFullYear(), current.getMonth() - 1, 1)
                            )
                          }
                        >
                          <Text style={[styles.calendarNavLabel, { fontFamily }]}>{"<"}</Text>
                        </Pressable>
                        <Text style={[styles.calendarMonthLabel, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                          {visibleMonthLabel}
                        </Text>
                        <Pressable
                          style={styles.calendarNavButton}
                          onPress={() =>
                            setVisibleCalendarMonth(
                              (current) => new Date(current.getFullYear(), current.getMonth() + 1, 1)
                            )
                          }
                        >
                          <Text style={[styles.calendarNavLabel, { fontFamily }]}>{">"}</Text>
                        </Pressable>
                      </View>

                      <View style={styles.calendarWeekdayRow}>
                        {CALENDAR_WEEKDAY_LABELS.map((label, index) => (
                          <View key={`${label}-${index}`} style={styles.calendarWeekdayCell}>
                            <Text style={[styles.calendarWeekdayLabel, { fontFamily }]}>{label}</Text>
                          </View>
                        ))}
                      </View>

                      <View style={styles.calendarGrid}>
                        {calendarDays.map((calendarDay) => {
                          const dayISO = toDateISO(calendarDay);
                          const isSelected = dayISO === selectedDateISO;
                          const isOutsideMonth = calendarDay.getMonth() !== visibleCalendarMonth.getMonth();
                          const isToday = dayISO === todayISO;
                          return (
                            <View key={dayISO} style={styles.calendarDayCell}>
                              <Pressable
                                onPress={() => {
                                  setTaskDraft((previous) => ({
                                    ...previous,
                                    dateISO: dayISO,
                                  }));
                                  setVisibleCalendarMonth(startOfMonth(calendarDay));
                                  setIsCalendarOpen(false);
                                }}
                                style={[
                                  styles.calendarDayButton,
                                  isOutsideMonth && styles.calendarDayButtonOutsideMonth,
                                  isToday && !isSelected && styles.calendarDayButtonToday,
                                  isSelected && styles.calendarDayButtonSelected,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.calendarDayLabel,
                                    isOutsideMonth && styles.calendarDayLabelOutsideMonth,
                                    isSelected && styles.calendarDayLabelSelected,
                                    { fontFamily: isSelected ? fontWeightFamily(fontFamily, 'semiBold') : fontFamily },
                                  ]}
                                >
                                  {calendarDay.getDate()}
                                </Text>
                              </Pressable>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}
                </View>
              )}

              {showApplyToDayToggle ? (
                <View style={styles.toggleRow}>
                  <Text style={[styles.toggleLabel, { fontFamily }]}>Apply only to this day</Text>
                  <Switch
                    value={taskDraft.applyToThisDayOnly}
                    onValueChange={(nextValue) =>
                      setTaskDraft((previous) => ({
                        ...previous,
                        applyToThisDayOnly: nextValue,
                      }))
                    }
                    trackColor={{ false: colors.borderStrong, true: colors.accent }}
                    thumbColor={colors.surface}
                  />
                </View>
              ) : null}
            </View>
          )}

          <View style={styles.actions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={[styles.secondaryButtonText, { fontFamily }]}>Cancel</Text>
            </Pressable>
            <TutorialAnchor id="modal-task-save-button">
              <Pressable
                onPress={() => {
                if (mode === 'text') {
                  const trimmed = textDraft.trim();
                  const iconId = resolveReflectionIcon(reflectionKind, reflectionIconDraft) as
                    | HighlightIconId
                    | ChallengeIconId
                    | undefined;

                  onSaveText?.(trimmed, iconId);
                  onClose();
                  return;
                }

                const hasDueTime = taskDraft.hasDueTime;
                const dueTime = hasDueTime
                  ? {
                      hour: toNumber(hourDraft, 23),
                      minute: toNumber(minuteDraft, 59),
                    }
                  : undefined;
                const reminderSettings = normalizeTaskReminderSettings(reminderCountDraft, reminderIntervalDraft);
                const reminderCount = smartRemindersLocked ? 1 : reminderSettings.reminderCount;
                const nextDraft: TaskEditorDraft = {
                  ...taskDraft,
                  title: taskDraft.title.trim(),
                  dateISO: selectedDateISO,
                  dueTime,
                  remindersEnabled: hasDueTime ? taskDraft.remindersEnabled : false,
                  reminderCount,
                  reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
                };

                const saveResult = onSaveTask?.(nextDraft);
                if (saveResult && !saveResult.ok) {
                  setTaskSaveError(getFreeLimitErrorMessage(saveResult.errorCode));
                  return;
                }
                const createdTaskId = saveResult?.ok ? saveResult.value : undefined;
                tutorial.recordStepAction(taskDraft.taskType === 'daily' ? 'daily_save_task' : 'one_time_save_task', {
                  taskId: createdTaskId,
                });
                onClose();
              }}
                style={styles.primaryButton}
              >
                <Text style={[styles.primaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  {submitLabel}
                </Text>
              </Pressable>
            </TutorialAnchor>
          </View>
          {taskSaveError ? (
            <Text style={[styles.errorText, { fontFamily }]}>{taskSaveError}</Text>
          ) : null}

        </View>
        <TutorialModalOverlay
          visible={visible}
          containerRect={sheetRect}
          supportedAnchorIds={TASK_EDITOR_MODAL_TUTORIAL_ANCHOR_IDS}
        />
      </View>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      padding: spacing.lg,
    },
    sheet: {
      backgroundColor: colors.surface,
      borderRadius: 24,
      padding: spacing.lg,
      borderWidth: 1.2,
      borderColor: colors.border,
    },
    title: {
      fontSize: 20,
      color: colors.textPrimary,
      marginBottom: spacing.sm,
    },
    textWrap: {
      gap: spacing.sm,
    },
    input: {
      minHeight: 110,
      backgroundColor: colors.surfaceSoft,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      color: colors.textPrimary,
      fontSize: 16,
    },
    iconPickerWrap: {
      gap: spacing.xs,
    },
    iconPickerLabel: {
      color: colors.textSecondary,
      fontSize: 13,
    },
    iconRow: {
      flexDirection: 'row',
      gap: spacing.xs,
      paddingVertical: 2,
    },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: 14,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconButtonPressed: {
      transform: [{ scale: 0.98 }],
      opacity: 0.92,
    },
    taskWrap: {
      gap: spacing.sm,
    },
    singleLineInput: {
      height: 46,
      backgroundColor: colors.surfaceSoft,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.md,
      color: colors.textPrimary,
      fontSize: 16,
    },
    toggleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.sm,
    },
    toggleLabelWithBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flex: 1,
    },
    toggleLabel: {
      color: colors.textPrimary,
      fontSize: 14,
    },
    lockBadge: {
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
    lockBadgeText: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    timeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-start',
    },
    timeInput: {
      width: 58,
      backgroundColor: colors.surfaceSoft,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      textAlign: 'center',
      color: colors.textPrimary,
      fontSize: 16,
      paddingVertical: 8,
    },
    timeSeparator: {
      marginHorizontal: 8,
      color: colors.textPrimary,
      fontSize: 18,
    },
    reminderSettingsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    reminderSettingField: {
      flex: 1,
      gap: 4,
    },
    reminderSettingLabel: {
      color: colors.textSecondary,
      fontSize: 12,
    },
    reminderSettingInput: {
      height: 40,
      backgroundColor: colors.surfaceSoft,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      textAlign: 'center',
      color: colors.textPrimary,
      fontSize: 15,
      paddingHorizontal: 8,
    },
    reminderHint: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 16,
      marginTop: 2,
    },
    lockedRemindersCard: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.input,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      gap: 4,
    },
    lockedRemindersTitle: {
      color: colors.textPrimary,
      fontSize: 13,
    },
    lockedRemindersBody: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 16,
    },
    lockedRemindersCta: {
      color: colors.accent,
      fontSize: 12,
      marginTop: 2,
    },
    datePickerWrap: {
      gap: spacing.xs,
    },
    dateTrigger: {
      minHeight: 52,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    dateTriggerTextWrap: {
      flex: 1,
    },
    dateTriggerTitle: {
      color: colors.textPrimary,
      fontSize: 14,
    },
    dateTriggerSubtitle: {
      color: colors.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    dateTriggerAction: {
      color: colors.accent,
      fontSize: 13,
    },
    calendarPanel: {
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: spacing.sm,
      gap: spacing.xs,
    },
    calendarHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 2,
    },
    calendarNavButton: {
      width: 30,
      height: 30,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    calendarNavLabel: {
      color: colors.textSecondary,
      fontSize: 15,
    },
    calendarMonthLabel: {
      color: colors.textPrimary,
      fontSize: 15,
    },
    calendarWeekdayRow: {
      flexDirection: 'row',
    },
    calendarWeekdayCell: {
      width: '14.2857%',
      alignItems: 'center',
      justifyContent: 'center',
      paddingBottom: 2,
    },
    calendarWeekdayLabel: {
      color: colors.textSecondary,
      fontSize: 12,
    },
    calendarGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
    },
    calendarDayCell: {
      width: '14.2857%',
      alignItems: 'center',
      justifyContent: 'center',
      marginVertical: 2,
    },
    calendarDayButton: {
      width: 34,
      height: 34,
      borderRadius: 17,
      borderWidth: 1,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    calendarDayButtonOutsideMonth: {
      opacity: 0.45,
    },
    calendarDayButtonToday: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    calendarDayButtonSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accent,
    },
    calendarDayLabel: {
      color: colors.textPrimary,
      fontSize: 13,
    },
    calendarDayLabelOutsideMonth: {
      color: colors.textSecondary,
    },
    calendarDayLabelSelected: {
      color: colors.textOnAccent,
    },
    weekdayWrap: {
      flexDirection: 'row',
      gap: 8,
      justifyContent: 'space-between',
      marginTop: 2,
    },
    weekdayPill: {
      width: 32,
      height: 32,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceSoft,
    },
    weekdayPillActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    weekdayPillLabel: {
      color: colors.textSecondary,
      fontSize: 13,
    },
    weekdayPillLabelActive: {
      color: colors.accent,
    },
    actions: {
      marginTop: spacing.md,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
    },
    secondaryButton: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    secondaryButtonText: {
      color: colors.textSecondary,
      fontSize: 15,
    },
    primaryButton: {
      backgroundColor: colors.accent,
      borderRadius: radii.input,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    primaryButtonText: {
      color: colors.textOnAccent,
      fontSize: 15,
    },
    errorText: {
      marginTop: spacing.xs,
      color: colors.danger,
      fontSize: 12,
      lineHeight: 16,
    },
  });
}
