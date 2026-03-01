import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Cog6ToothIcon,
  LockClosedIcon,
  PlusIcon,
  QuestionMarkCircleIcon,
  XMarkIcon,
} from 'react-native-heroicons/outline';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChecklistCard } from '../components/ChecklistCard';
import { DeleteConfirmationModal } from '../components/DeleteConfirmationModal';
import { FieldEditorModal, type TaskEditorDraft } from '../components/FieldEditorModal';
import { UndoToast } from '../components/UndoToast';
import type { RootStackParamList } from '../navigation/types';
import { trackEvent } from '../services/analytics';
import { fetchDaySketchSummary, fetchEasyStartHint, fetchPlaceholderAiReply } from '../services/aiAssistant';
import { type DeletedDailyTaskSnapshot, type DeletedOneTimeTaskSnapshot, useAppStore } from '../store/AppStore';
import { buildShadowStyle, colorWithAlpha } from '../theme/shadow';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import { TutorialAnchor } from '../tutorial/postOnboarding/TutorialAnchor';
import { usePostOnboardingTutorial } from '../tutorial/postOnboarding/usePostOnboardingTutorial';
import type { DailyTask, OneTimeTask, TaskType, TodayScreenSectionId } from '../types/models';
import {
  DEFAULT_TASK_REMINDER_COUNT,
  DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
  DEFAULT_CHALLENGE_ICON_ID,
  DEFAULT_HIGHLIGHT_ICON_ID,
  type ChallengeIconId,
  type HighlightIconId,
} from '../types/models';
import {
  addDays,
  formatDateLong,
  formatDateShort,
  formatDayTitle,
  formatTime,
  isValidDateISO,
  parseDateISO,
  toDateISO,
} from '../utils/date';
import { getCompletedTaskCountForDate } from '../utils/taskStats';
import { blurActiveElementOnWeb, useBlurActiveElementOnWeb } from '../utils/webFocus';

const DATE_DROPDOWN_OPTION_HEIGHT = 36;
const DATE_DROPDOWN_VISIBLE_COUNT = 8;
const DATE_SPAN_DAYS = 31;
const DAILY_MODAL_TUTORIAL_STEP_IDS = new Set([
  'daily_name_task',
  'daily_due_time_intro',
  'daily_reminders_intro',
  'daily_weekdays',
  'daily_save_task',
]);
const ONE_TIME_MODAL_TUTORIAL_STEP_IDS = new Set([
  'one_time_name_task',
  'one_time_important',
  'one_time_save_task',
]);
const TODAY_AUTOSCROLL_TUTORIAL_STEP_IDS = new Set([
  'daily_add_task',
  'one_time_add_task',
  'one_time_behavior',
  'need_help',
  'daily_highlights_today',
]);

type TaskModalState =
  | { mode: 'create-daily' }
  | { mode: 'create-one-time' }
  | { mode: 'edit-daily'; taskId: string }
  | { mode: 'edit-one-time'; taskId: string }
  | null;

type ReflectionModalState = 'highlight' | 'went-poorly' | null;

type HelpTargetTask = {
  taskId: string;
  taskType: TaskType;
  taskTitle: string;
  taskDateISO?: string;
};

type TodayScreenProps = {
  onOpenAiTab: () => void;
};

function buildTaskSubtitle(
  task: { important: boolean; dueTime?: { hour: number; minute: number }; dateISO?: string },
  includeDate = false
): string | undefined {
  const chips: string[] = [];
  if (includeDate && task.dateISO) {
    chips.push(formatDateShort(task.dateISO));
  }
  if (task.important) {
    chips.push('Important');
  }
  if (task.dueTime) {
    chips.push(`Due ${formatTime(task.dueTime)}`);
  }
  return chips.length > 0 ? chips.join(' - ') : undefined;
}

function compareOneTimeTasksBySchedule(left: OneTimeTask, right: OneTimeTask): number {
  if (left.dateISO !== right.dateISO) {
    return left.dateISO > right.dateISO ? 1 : -1;
  }

  const leftMinutes = left.dueTime ? left.dueTime.hour * 60 + left.dueTime.minute : Number.MAX_SAFE_INTEGER;
  const rightMinutes = right.dueTime ? right.dueTime.hour * 60 + right.dueTime.minute : Number.MAX_SAFE_INTEGER;
  if (leftMinutes !== rightMinutes) {
    return leftMinutes - rightMinutes;
  }

  return left.createdAtISO > right.createdAtISO ? 1 : -1;
}

function createEmptyTaskDraft(taskType: 'daily' | 'one-time', dateISO: string): TaskEditorDraft {
  return {
    taskType,
    title: '',
    dateISO,
    important: false,
    hasDueTime: false,
    dueTime: undefined,
    remindersEnabled: false,
    reminderCount: DEFAULT_TASK_REMINDER_COUNT,
    reminderIntervalMinutes: DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
    enabledWeekdays: [0, 1, 2, 3, 4, 5, 6],
    applyToThisDayOnly: false,
  };
}

export function TodayScreen({ onOpenAiTab }: TodayScreenProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { height: windowHeight } = useWindowDimensions();
  const tutorial = usePostOnboardingTutorial();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    state,
    ensureDayLog,
    getResolvedDailyTasksForDate,
    getOneTimeTasksForDate,
    getTaskState,
    cycleTaskState,
    addDailyTask,
    addOneTimeTask,
    updateDailyTask,
    updateDailyTaskForDate,
    updateOneTimeTask,
    deleteDailyTaskWithUndo,
    undoDeleteDailyTask,
    deleteOneTimeTaskWithUndo,
    undoDeleteOneTimeTask,
    setDayReflection,
    canShowFullScreenPaywall,
    canShowInlinePaywall,
    canUseFeature,
    queuePaywallPrompt,
    ensureAiTaskChat,
    appendAiTaskChatMessage,
    setActiveAiTask,
  } = useAppStore();

  const [modalState, setModalState] = useState<TaskModalState>(null);
  const [reflectionModalState, setReflectionModalState] = useState<ReflectionModalState>(null);
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
  const [isHelpSelectMode, setIsHelpSelectMode] = useState(false);
  const [helpTargetTask, setHelpTargetTask] = useState<HelpTargetTask | null>(null);
  const [helpHintText, setHelpHintText] = useState('');
  const [helpFollowupText, setHelpFollowupText] = useState('');
  const [isHintLoading, setIsHintLoading] = useState(false);
  const [isHelpFollowupSending, setIsHelpFollowupSending] = useState(false);
  const [isDaySummaryLoading, setIsDaySummaryLoading] = useState(false);
  const [daySummaryPopup, setDaySummaryPopup] = useState<{ title: string; text: string } | null>(null);
  const [dailyDeleteUndo, setDailyDeleteUndo] = useState<{
    snapshots: DeletedDailyTaskSnapshot[];
    timerKey: number;
  } | null>(null);
  const [oneTimeDeleteUndo, setOneTimeDeleteUndo] = useState<{
    snapshots: DeletedOneTimeTaskSnapshot[];
    timerKey: number;
  } | null>(null);
  const [pendingDailyDeleteTask, setPendingDailyDeleteTask] = useState<DailyTask | null>(null);
  const [pendingOneTimeDeleteTask, setPendingOneTimeDeleteTask] = useState<OneTimeTask | null>(null);
  useBlurActiveElementOnWeb(helpTargetTask !== null || daySummaryPopup !== null);
  const mainScrollRef = useRef<ScrollView>(null);
  const dropdownScrollRef = useRef<ScrollView>(null);
  const scrollOffsetRef = useRef(0);
  const previousTutorialStepIdRef = useRef<string | null>(null);
  const lastTutorialAutoScrollRef = useRef<{ stepId: string; targetOffset: number } | null>(null);
  const fontFamily = state.settings.typographyFontFamily;
  const isSmartReminderLocked = state.monetization.planTier === 'free';
  const isAiLocked = state.monetization.planTier === 'free';
  const isTutorialInteractionLocked = tutorial.isInteractionLocked;
  const isDailyHighlightsTutorialStep =
    tutorial.tutorialState.status === 'in-progress' && tutorial.tutorialState.currentStepId === 'daily_highlights_today';

  const todayISO = toDateISO(new Date());
  const minDateISO = toDateISO(addDays(parseDateISO(todayISO), -DATE_SPAN_DAYS));
  const maxDateISO = toDateISO(addDays(parseDateISO(todayISO), DATE_SPAN_DAYS));

  const [selectedDateISO, setSelectedDateISO] = useState(todayISO);
  const [upcomingPlannerDateISO, setUpcomingPlannerDateISO] = useState(todayISO);
  const selectedDate = useMemo(() => parseDateISO(selectedDateISO), [selectedDateISO]);

  const selectedDayLog = state.logsByDate[selectedDateISO];
  const highlightOfDay = selectedDayLog?.dayHighlight ?? '';
  const wentPoorlyNote = selectedDayLog?.dayWentPoorly ?? '';
  const highlightIconId: HighlightIconId = selectedDayLog?.dayHighlightIconId ?? DEFAULT_HIGHLIGHT_ICON_ID;
  const wentPoorlyIconId: ChallengeIconId = selectedDayLog?.dayWentPoorlyIconId ?? DEFAULT_CHALLENGE_ICON_ID;

  const dailyTasks = useMemo(() => getResolvedDailyTasksForDate(selectedDateISO), [getResolvedDailyTasksForDate, selectedDateISO]);
  const oneTimeTasks = useMemo(
    () => getOneTimeTasksForDate(selectedDateISO).slice().sort(compareOneTimeTasksBySchedule),
    [getOneTimeTasksForDate, selectedDateISO]
  );
  const upcomingOneTimeTasks = useMemo(
    () => state.oneTimeTasks.filter((task) => task.dateISO > todayISO).sort(compareOneTimeTasksBySchedule),
    [state.oneTimeTasks, todayISO]
  );

  const upcomingPlannerDateOptions = useMemo(() => {
    const dates = new Set(upcomingOneTimeTasks.map((task) => task.dateISO));
    dates.add(upcomingPlannerDateISO);
    return Array.from(dates).sort((a, b) => (a > b ? 1 : -1));
  }, [upcomingPlannerDateISO, upcomingOneTimeTasks]);

  const comingUpOneTimeTasksForPlannerDate = useMemo(
    () => upcomingOneTimeTasks.filter((task) => task.dateISO === upcomingPlannerDateISO),
    [upcomingOneTimeTasks, upcomingPlannerDateISO]
  );

  useEffect(() => {
    ensureDayLog(selectedDateISO);
  }, [ensureDayLog, selectedDateISO]);

  const completedTaskCount = useMemo(
    () => getCompletedTaskCountForDate(state, selectedDateISO),
    [selectedDateISO, state]
  );

  const dateDropdownOptions = useMemo(() => {
    const today = parseDateISO(todayISO);
    const options = new Set<string>();
    for (let offset = -DATE_SPAN_DAYS; offset <= DATE_SPAN_DAYS; offset += 1) {
      options.add(toDateISO(addDays(today, offset)));
    }
    options.add(selectedDateISO);
    return Array.from(options).sort((a, b) => (a > b ? -1 : 1));
  }, [selectedDateISO, todayISO]);

  useEffect(() => {
    if (!isDateDropdownOpen) {
      return;
    }

    const selectedIndex = dateDropdownOptions.findIndex((optionDateISO) => optionDateISO === selectedDateISO);
    if (selectedIndex < 0) {
      return;
    }

    const targetOffset = Math.max(0, (selectedIndex - 2) * DATE_DROPDOWN_OPTION_HEIGHT);

    requestAnimationFrame(() => {
      dropdownScrollRef.current?.scrollTo({ y: targetOffset, animated: false });
    });
  }, [dateDropdownOptions, isDateDropdownOpen, selectedDateISO]);

  const moveDateByDays = (offset: number) => {
    setSelectedDateISO((previousDateISO) => {
      const nextDateISO = toDateISO(addDays(parseDateISO(previousDateISO), offset));
      if (nextDateISO < minDateISO || nextDateISO > maxDateISO) {
        return previousDateISO;
      }
      return nextDateISO;
    });
    setIsDateDropdownOpen(false);
  };

  const dailyTaskById = useMemo(
    () =>
      dailyTasks.reduce<Record<string, DailyTask>>((accumulator, task) => {
        accumulator[task.id] = task;
        return accumulator;
      }, {}),
    [dailyTasks]
  );

  const oneTimeTaskById = useMemo(
    () =>
      state.oneTimeTasks.reduce<Record<string, OneTimeTask>>((accumulator, task) => {
        accumulator[task.id] = task;
        return accumulator;
      }, {}),
    [state.oneTimeTasks]
  );

  const taskDraft = useMemo<TaskEditorDraft | undefined>(() => {
    if (!modalState) {
      return undefined;
    }

    if (modalState.mode === 'create-daily' || modalState.mode === 'create-one-time') {
      return createEmptyTaskDraft(modalState.mode === 'create-daily' ? 'daily' : 'one-time', selectedDateISO);
    }

    if (modalState.mode === 'edit-daily') {
      const resolved = dailyTaskById[modalState.taskId];
      const baseTask = state.dailyTasks.find((task) => task.id === modalState.taskId);
      if (!resolved || !baseTask) {
        return undefined;
      }
      return {
        taskType: 'daily',
        title: resolved.title,
        dateISO: selectedDateISO,
        important: resolved.important,
        hasDueTime: !!resolved.dueTime,
        dueTime: resolved.dueTime,
        remindersEnabled: resolved.remindersEnabled,
        reminderCount: resolved.reminderCount,
        reminderIntervalMinutes: resolved.reminderIntervalMinutes,
        enabledWeekdays: baseTask.enabledWeekdays,
        applyToThisDayOnly: false,
      };
    }

    const oneTime = oneTimeTaskById[modalState.taskId];
    if (!oneTime) {
      return undefined;
    }
    return {
      taskType: 'one-time',
      title: oneTime.title,
      dateISO: oneTime.dateISO,
      important: oneTime.important,
      hasDueTime: !!oneTime.dueTime,
      dueTime: oneTime.dueTime,
      remindersEnabled: oneTime.remindersEnabled,
      reminderCount: oneTime.reminderCount,
      reminderIntervalMinutes: oneTime.reminderIntervalMinutes,
      enabledWeekdays: [0, 1, 2, 3, 4, 5, 6],
      applyToThisDayOnly: false,
    };
  }, [dailyTaskById, modalState, oneTimeTaskById, selectedDateISO, state.dailyTasks]);

  useEffect(() => {
    if (tutorial.tutorialState.status !== 'in-progress') {
      previousTutorialStepIdRef.current = null;
      return;
    }
    const stepId = tutorial.tutorialState.currentStepId;
    const previousStepId = previousTutorialStepIdRef.current;
    previousTutorialStepIdRef.current = stepId;
    const isDailyModalStep = DAILY_MODAL_TUTORIAL_STEP_IDS.has(stepId);
    const isOneTimeModalStep = ONE_TIME_MODAL_TUTORIAL_STEP_IDS.has(stepId);

    if (isDailyModalStep && modalState?.mode !== 'create-daily') {
      setModalState({ mode: 'create-daily' });
      return;
    }

    if (isOneTimeModalStep && modalState?.mode !== 'create-one-time') {
      setModalState({ mode: 'create-one-time' });
      return;
    }

    const wasModalStep =
      (previousStepId !== null && DAILY_MODAL_TUTORIAL_STEP_IDS.has(previousStepId)) ||
      (previousStepId !== null && ONE_TIME_MODAL_TUTORIAL_STEP_IDS.has(previousStepId));
    if (
      wasModalStep &&
      !isDailyModalStep &&
      !isOneTimeModalStep &&
      (modalState?.mode === 'create-daily' || modalState?.mode === 'create-one-time')
    ) {
      setModalState(null);
    }
  }, [modalState?.mode, tutorial.tutorialState.currentStepId, tutorial.tutorialState.status]);

  useEffect(() => {
    if (tutorial.tutorialState.status !== 'in-progress') {
      return;
    }
    if (tutorial.tutorialState.currentStepId === 'need_help') {
      return;
    }
    if (!isHelpSelectMode) {
      return;
    }
    setIsHelpSelectMode(false);
    setIsDateDropdownOpen(false);
  }, [isHelpSelectMode, tutorial.tutorialState.currentStepId, tutorial.tutorialState.status]);

  useEffect(() => {
    if (tutorial.tutorialState.status !== 'in-progress') {
      lastTutorialAutoScrollRef.current = null;
      return;
    }

    const stepId = tutorial.tutorialState.currentStepId;
    if (!TODAY_AUTOSCROLL_TUTORIAL_STEP_IDS.has(stepId)) {
      lastTutorialAutoScrollRef.current = null;
      return;
    }

    const anchorRect = tutorial.activeAnchorRect;
    if (!anchorRect) {
      return;
    }

    const targetCenterY = windowHeight * 0.52;
    const anchorCenterY = anchorRect.y + anchorRect.height / 2;
    const delta = anchorCenterY - targetCenterY;
    if (Math.abs(delta) < 24) {
      return;
    }

    const nextOffset = Math.max(0, scrollOffsetRef.current + delta);
    const last = lastTutorialAutoScrollRef.current;
    if (last && last.stepId === stepId && Math.abs(last.targetOffset - nextOffset) < 8) {
      return;
    }

    lastTutorialAutoScrollRef.current = {
      stepId,
      targetOffset: nextOffset,
    };
    requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({ y: nextOffset, animated: true });
    });
  }, [
    tutorial.activeAnchorRect?.height,
    tutorial.activeAnchorRect?.width,
    tutorial.activeAnchorRect?.x,
    tutorial.activeAnchorRect?.y,
    tutorial.tutorialState.currentStepId,
    tutorial.tutorialState.status,
    windowHeight,
  ]);

  const onSaveTask = (draft: TaskEditorDraft) => {
    if (!modalState) {
      return undefined;
    }

    if (draft.title.trim().length === 0) {
      Alert.alert('Task title required', 'Please enter a task title.');
      return undefined;
    }

    const reminderCount = isSmartReminderLocked ? 1 : draft.reminderCount;

    if (modalState.mode === 'create-daily') {
      const createdTaskId = addDailyTask({
        title: draft.title,
        important: draft.important,
        dueTime: draft.hasDueTime ? draft.dueTime : undefined,
        remindersEnabled: draft.hasDueTime && draft.remindersEnabled,
        reminderCount,
        reminderIntervalMinutes: draft.reminderIntervalMinutes,
        enabledWeekdays: draft.enabledWeekdays,
      });
      return createdTaskId;
    }

    if (modalState.mode === 'create-one-time') {
      if (!isValidDateISO(draft.dateISO)) {
        Alert.alert('Invalid date', 'Please use YYYY-MM-DD.');
        return undefined;
      }
      return addOneTimeTask({
        title: draft.title,
        important: draft.important,
        dueTime: draft.hasDueTime ? draft.dueTime : undefined,
        remindersEnabled: draft.hasDueTime && draft.remindersEnabled,
        reminderCount,
        reminderIntervalMinutes: draft.reminderIntervalMinutes,
        dateISO: draft.dateISO,
      });
    }

    if (modalState.mode === 'edit-daily') {
      if (draft.applyToThisDayOnly) {
        return updateDailyTaskForDate(selectedDateISO, modalState.taskId, {
          title: draft.title,
          important: draft.important,
          dueTime: draft.hasDueTime && draft.dueTime ? draft.dueTime : null,
          remindersEnabled: draft.hasDueTime && draft.remindersEnabled,
          reminderCount,
          reminderIntervalMinutes: draft.reminderIntervalMinutes,
        });
      }

      return updateDailyTask(modalState.taskId, {
        title: draft.title,
        important: draft.important,
        dueTime: draft.hasDueTime && draft.dueTime ? draft.dueTime : null,
        remindersEnabled: draft.hasDueTime && draft.remindersEnabled,
        reminderCount,
        reminderIntervalMinutes: draft.reminderIntervalMinutes,
        enabledWeekdays: draft.enabledWeekdays,
      });
    }

    if (!isValidDateISO(draft.dateISO)) {
      Alert.alert('Invalid date', 'Please use YYYY-MM-DD.');
      return undefined;
    }
    return updateOneTimeTask(modalState.taskId, {
      title: draft.title,
      important: draft.important,
      dueTime: draft.hasDueTime && draft.dueTime ? draft.dueTime : null,
      remindersEnabled: draft.hasDueTime && draft.remindersEnabled,
      reminderCount,
      reminderIntervalMinutes: draft.reminderIntervalMinutes,
      dateISO: draft.dateISO,
    });
  };

  const onSaveReflection = (value: string, iconId?: HighlightIconId | ChallengeIconId) => {
    if (reflectionModalState === 'highlight') {
      setDayReflection(selectedDateISO, { highlight: value, highlightIconId: (iconId as HighlightIconId | undefined) });
      return;
    }
    if (reflectionModalState === 'went-poorly') {
      setDayReflection(selectedDateISO, { wentPoorly: value, wentPoorlyIconId: (iconId as ChallengeIconId | undefined) });
    }
  };

  const totalTaskCount = dailyTasks.length + oneTimeTasks.length;

  const deleteDailyTaskWithUndoToast = (task: DailyTask) => {
    const snapshot = deleteDailyTaskWithUndo(task.id);
    if (!snapshot) {
      return;
    }
    setDailyDeleteUndo((previous) => ({
      snapshots: [...(previous?.snapshots ?? []), snapshot],
      timerKey: Date.now(),
    }));
  };

  const confirmDeleteDailyTask = (task: DailyTask) => setPendingDailyDeleteTask(task);
  const closeDailyDeleteConfirmation = () => setPendingDailyDeleteTask(null);

  const confirmDailyDeleteFromModal = () => {
    if (!pendingDailyDeleteTask) {
      return;
    }

    deleteDailyTaskWithUndoToast(pendingDailyDeleteTask);
    closeDailyDeleteConfirmation();
  };

  const undoLastDailyDelete = () => {
    if (!dailyDeleteUndo) {
      return;
    }
    [...dailyDeleteUndo.snapshots].reverse().forEach((snapshot) => {
      undoDeleteDailyTask(snapshot);
    });
    setDailyDeleteUndo(null);
  };

  const clearDailyUndo = () => setDailyDeleteUndo(null);

  const deleteOneTimeTaskWithUndoToast = (task: OneTimeTask) => {
    const snapshot = deleteOneTimeTaskWithUndo(task.id);
    if (!snapshot) {
      return;
    }
    setOneTimeDeleteUndo((previous) => ({
      snapshots: [...(previous?.snapshots ?? []), snapshot],
      timerKey: Date.now(),
    }));
  };

  const confirmDeleteOneTimeTask = (task: OneTimeTask) => setPendingOneTimeDeleteTask(task);
  const closeOneTimeDeleteConfirmation = () => setPendingOneTimeDeleteTask(null);

  const confirmOneTimeDeleteFromModal = () => {
    if (!pendingOneTimeDeleteTask) {
      return;
    }

    deleteOneTimeTaskWithUndoToast(pendingOneTimeDeleteTask);
    closeOneTimeDeleteConfirmation();
  };

  const undoLastOneTimeDelete = () => {
    if (!oneTimeDeleteUndo) {
      return;
    }
    [...oneTimeDeleteUndo.snapshots].reverse().forEach((snapshot) => {
      undoDeleteOneTimeTask(snapshot);
    });
    setOneTimeDeleteUndo(null);
  };

  const clearOneTimeUndo = () => setOneTimeDeleteUndo(null);

  const queueLimitPaywallPrompt = (
    featureKey: 'ai_coach' | 'smart_reminders',
    screen: string,
    nowISO: string
  ): boolean => {
    const surface = canShowFullScreenPaywall(nowISO) ? 'fullscreen' : canShowInlinePaywall(nowISO) ? 'inline' : null;
    if (!surface) {
      return false;
    }
    queuePaywallPrompt({
      source: 'limit',
      surface,
      featureKey,
      screen,
      requestedAtISO: nowISO,
    });
    return true;
  };

  const gateAiCoach = (screen: string): boolean => {
    const now = new Date();
    const gate = canUseFeature('ai_coach', now);
    if (gate.allowed) {
      return true;
    }

    const nowISO = now.toISOString();
    trackEvent('feature_gate_hit', {
      feature_key: 'ai_coach',
      used: gate.used,
      limit: gate.limit,
      screen,
    });

    if (!queueLimitPaywallPrompt('ai_coach', screen, nowISO)) {
      Alert.alert('Pace Pro required', 'AI task assistance is available on Pro.');
    }

    return false;
  };

  const recordAiCoachUse = () => {
    if (state.monetization.planTier !== 'free') {
      trackEvent('pro_feature_used', {
        feature_key: 'ai_coach',
        tier: state.monetization.planTier,
      });
    }
  };

  const promptSmartReminderUpgrade = () => {
    const now = new Date();
    const nowISO = now.toISOString();
    trackEvent('feature_gate_hit', {
      feature_key: 'smart_reminders',
      screen: 'today_task_editor',
    });

    if (queueLimitPaywallPrompt('smart_reminders', 'today_task_editor', nowISO)) {
      return;
    }

    Alert.alert(
      'Basic reminders are active.',
      'Pro unlocks reminder sequences and overdue escalation so tasks do not drift.'
    );
  };

  const resetHelpComposer = (hintLoading = false) => {
    setHelpHintText('');
    setHelpFollowupText('');
    setIsHintLoading(hintLoading);
    setIsHelpFollowupSending(false);
  };

  const enterHelpSelectionMode = () => {
    setHelpTargetTask(null);
    resetHelpComposer();
    const nextIsEnabled = !isHelpSelectMode;
    setIsHelpSelectMode(nextIsEnabled);
    if (nextIsEnabled) {
      tutorial.recordStepAction('need_help');
    }
    setIsDateDropdownOpen(false);
  };

  const closeHintModal = () => {
    setHelpTargetTask(null);
    resetHelpComposer();
  };

  const openHintForTask = (task: HelpTargetTask) => {
    if (!gateAiCoach('today_help_hint')) {
      return;
    }
    blurActiveElementOnWeb();
    setIsHelpSelectMode(false);
    setHelpTargetTask(task);
    resetHelpComposer(true);

    ensureAiTaskChat({
      taskId: task.taskId,
      taskTitle: task.taskTitle,
      taskType: task.taskType,
      taskDateISO: task.taskDateISO,
    });
    setActiveAiTask(task.taskId);

    void (async () => {
      try {
        const hint = await fetchEasyStartHint({
          taskTitle: task.taskTitle,
          taskType: task.taskType,
          taskDateISO: task.taskDateISO,
        });
        setHelpHintText(hint);
        appendAiTaskChatMessage({
          taskId: task.taskId,
          role: 'assistant',
          content: hint,
        });
        recordAiCoachUse();
      } catch {
        closeHintModal();
        void gateAiCoach('today_help_hint');
      } finally {
        setIsHintLoading(false);
      }
    })();
  };

  const submitHelpFollowup = () => {
    if (!helpTargetTask || isHelpFollowupSending) {
      return;
    }

    const message = helpFollowupText.trim();
    if (message.length === 0) {
      return;
    }
    if (!gateAiCoach('today_help_followup')) {
      return;
    }

    const existingMessages = state.aiTaskChats[helpTargetTask.taskId]?.messages ?? [];
    const history = existingMessages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role,
        content: message.content,
      }));

    setIsHelpFollowupSending(true);
    appendAiTaskChatMessage({
      taskId: helpTargetTask.taskId,
      role: 'user',
      content: message,
    });
    setActiveAiTask(helpTargetTask.taskId);
    closeHintModal();
    onOpenAiTab();

    void (async () => {
      try {
        const reply = await fetchPlaceholderAiReply({
          taskTitle: helpTargetTask.taskTitle,
          taskType: helpTargetTask.taskType,
          taskDateISO: helpTargetTask.taskDateISO,
          message,
          history,
        });
        appendAiTaskChatMessage({
          taskId: helpTargetTask.taskId,
          role: 'assistant',
          content: reply,
        });
        recordAiCoachUse();
      } catch {
        void gateAiCoach('today_help_followup');
      } finally {
        setIsHelpFollowupSending(false);
      }
    })();
  };

  const canMoveToPrevious = selectedDateISO > minDateISO;
  const canMoveToNext = selectedDateISO < maxDateISO;
  const exitHelpSelectionMode = () => {
    if (!isHelpSelectMode) {
      return;
    }
    setIsHelpSelectMode(false);
    setIsDateDropdownOpen(false);
  };

  const openDaySummary = () => {
    if (isDaySummaryLoading) {
      return;
    }
    if (!gateAiCoach('today_day_summary')) {
      return;
    }

    setIsDaySummaryLoading(true);
    void (async () => {
      const summaryDateLabel = formatDateLong(selectedDate);
      try {
        const summary = await fetchDaySketchSummary({
          dateISO: selectedDateISO,
          completedTaskCount,
          totalTaskCount,
          dailyTaskCount: dailyTasks.length,
          oneTimeTaskCount: oneTimeTasks.length,
          highlight: highlightOfDay,
          challenge: wentPoorlyNote,
        });
        setDaySummaryPopup({
          title: `Day sketch - ${summaryDateLabel}`,
          text: summary,
        });
        recordAiCoachUse();
      } catch {
        void gateAiCoach('today_day_summary');
      } finally {
        setIsDaySummaryLoading(false);
      }
    })();
  };

  const renderOneTimeTaskCard = (task: OneTimeTask, includeDate: boolean) => (
    <ChecklistCard
      key={task.id}
      title={task.title}
      subtitle={buildTaskSubtitle(task, includeDate)}
      status={getTaskState(task.dateISO, 'one-time', task.id)}
      onPress={() =>
        isHelpSelectMode
          ? openHintForTask({
              taskId: task.id,
              taskType: 'one-time',
              taskTitle: task.title,
              taskDateISO: task.dateISO,
            })
          : cycleTaskState(task.dateISO, 'one-time', task.id)
      }
      onDeletePress={isHelpSelectMode ? undefined : () => confirmDeleteOneTimeTask(task)}
      fontFamily={fontFamily}
    />
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView
        ref={mainScrollRef}
        contentContainerStyle={styles.content}
        scrollEnabled={!isTutorialInteractionLocked}
        onScroll={(event) => {
          scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
      >
        <Pressable onPress={exitHelpSelectionMode} disabled={!isHelpSelectMode} style={styles.helpDismissTapArea}>
          <View style={styles.headerRow}>
          <Pressable
            onPress={() => navigation.navigate('Settings')}
            style={[styles.headerGearButton, isHelpSelectMode && styles.helpDimmed]}
            disabled={isHelpSelectMode}
          >
            <Cog6ToothIcon color={colors.textSecondary} size={22} strokeWidth={2.2} />
          </Pressable>
          <View
            style={[
              styles.headerTextWrap,
              isHelpSelectMode && styles.helpDimmed,
              isHelpSelectMode ? styles.pointerEventsNone : styles.pointerEventsAuto,
            ]}
          >
            <Text style={[styles.dayTitle, { fontFamily }]}>{formatDayTitle(selectedDate)}</Text>
            <View style={styles.dateHeadlineRow}>
              <Pressable
                onPress={() => moveDateByDays(-1)}
                style={[styles.arrowButton, !canMoveToPrevious && styles.arrowButtonDisabled]}
                disabled={!canMoveToPrevious}
              >
                <ChevronLeftIcon color={canMoveToPrevious ? colors.textSecondary : colors.border} size={16} strokeWidth={2.2} />
              </Pressable>

              <View style={styles.dropdownWrap}>
                <Pressable onPress={() => setIsDateDropdownOpen((current) => !current)} style={styles.dateTriggerButton}>
                  <Text style={[styles.dateText, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>
                    {formatDateLong(selectedDate)}
                  </Text>
                  <ChevronDownIcon color={colors.textSecondary} size={16} strokeWidth={2.4} />
                </Pressable>

                {isDateDropdownOpen ? (
                  <View style={styles.dropdownMenu}>
                    <ScrollView
                      ref={dropdownScrollRef}
                      showsVerticalScrollIndicator={true}
                      nestedScrollEnabled
                      style={styles.dropdownScroll}
                    >
                      {dateDropdownOptions.map((optionDateISO) => {
                        const isSelected = optionDateISO === selectedDateISO;

                        return (
                          <Pressable
                            key={optionDateISO}
                            onPress={() => {
                              setSelectedDateISO(optionDateISO);
                              setIsDateDropdownOpen(false);
                            }}
                            style={[styles.dropdownOption, isSelected && styles.dropdownOptionSelected]}
                          >
                            <Text
                              style={[
                                styles.dropdownOptionLabel,
                                isSelected && styles.dropdownOptionLabelSelected,
                                { fontFamily: isSelected ? fontWeightFamily(fontFamily, 'semiBold') : fontFamily },
                              ]}
                            >
                              {optionDateISO === todayISO ? 'Today' : formatDateShort(optionDateISO)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : null}
              </View>

              <Pressable
                onPress={() => moveDateByDays(1)}
                style={[styles.arrowButton, !canMoveToNext && styles.arrowButtonDisabled]}
                disabled={!canMoveToNext}
              >
                <ChevronRightIcon color={canMoveToNext ? colors.textSecondary : colors.border} size={16} strokeWidth={2.2} />
              </Pressable>
            </View>
          </View>
          </View>

          <View
            style={[
              styles.summaryCard,
              isHelpSelectMode && styles.helpDimmed,
              isHelpSelectMode ? styles.pointerEventsNone : styles.pointerEventsAuto,
            ]}
          >
            <Text style={[styles.summaryMeta, { fontFamily }]}>{`${completedTaskCount} completed tasks`}</Text>
            <Pressable
              onPress={openDaySummary}
              disabled={isDaySummaryLoading}
              style={[styles.summaryButton, isAiLocked && styles.summaryButtonLocked]}
            >
              <View style={styles.summaryButtonContent}>
                {isAiLocked ? <LockClosedIcon color={colors.textSecondary} size={13} strokeWidth={2.3} /> : null}
                <Text style={[styles.summaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  {isDaySummaryLoading ? 'Generating sketch...' : 'Summarize this day'}
                </Text>
              </View>
            </Pressable>
          </View>

          {state.settings.todayScreenSections.map((section) => {
            const isForcedTutorialSection = section.id === 'daily-reflection' && isDailyHighlightsTutorialStep;
            if (!section.enabled && !isForcedTutorialSection) {
              return null;
            }

            if (section.id === 'daily-tasks') {
              return (
                <View key={section.id} style={styles.sectionSpacing}>
                  <View style={styles.sectionHeader}>
                    <View style={styles.dailySectionHeaderLeft}>
                      <Text style={[styles.sectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Daily tasks</Text>
                      <TutorialAnchor id="today-need-help">
                        <Pressable
                          onPress={isAiLocked ? () => void gateAiCoach('today_need_help_button') : enterHelpSelectionMode}
                          style={[
                            styles.helpButton,
                            isHelpSelectMode && styles.helpButtonActive,
                            isAiLocked && styles.helpButtonLocked,
                          ]}
                        >
                          {isAiLocked ? (
                            <LockClosedIcon color={colors.textSecondary} size={14} strokeWidth={2.4} />
                          ) : (
                            <QuestionMarkCircleIcon
                              color={isHelpSelectMode ? colors.textOnAccent : colors.accent}
                              size={15}
                              strokeWidth={2.3}
                            />
                          )}
                          <Text
                            style={[
                              styles.helpButtonText,
                              isHelpSelectMode && styles.helpButtonTextActive,
                              isAiLocked && styles.helpButtonTextLocked,
                              { fontFamily: fontWeightFamily(fontFamily, 'semiBold') },
                            ]}
                          >
                            {isAiLocked ? 'Need help (Pro)' : 'Need help?'}
                          </Text>
                        </Pressable>
                      </TutorialAnchor>
                    </View>
                    {!isHelpSelectMode ? (
                      <TutorialAnchor id="today-add-daily">
                        <Pressable
                          onPress={() => {
                            tutorial.recordStepAction('daily_add_task');
                            setModalState({ mode: 'create-daily' });
                          }}
                          style={styles.addButton}
                        >
                          <PlusIcon color={colors.textOnAccent} size={16} strokeWidth={2.6} />
                          <Text style={[styles.addButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Add</Text>
                        </Pressable>
                      </TutorialAnchor>
                    ) : null}
                  </View>
                  {isHelpSelectMode ? (
                    <Text style={[styles.helpModeLabel, { fontFamily }]}>
                      Select one task below and I will give the easiest first step.
                    </Text>
                  ) : null}

                  {dailyTasks.map((task) => {
                    const onDailyTaskPress = () => {
                      if (isHelpSelectMode) {
                        openHintForTask({
                          taskId: task.id,
                          taskType: 'daily',
                          taskTitle: task.title,
                          taskDateISO: selectedDateISO,
                        });
                        return;
                      }

                      cycleTaskState(selectedDateISO, 'daily', task.id);
                    };

                    return (
                      <ChecklistCard
                        key={task.id}
                        title={task.title}
                        subtitle={buildTaskSubtitle(task)}
                        status={getTaskState(selectedDateISO, 'daily', task.id)}
                        onPress={onDailyTaskPress}
                        onDeletePress={isHelpSelectMode ? undefined : () => confirmDeleteDailyTask(task)}
                        fontFamily={fontFamily}
                      />
                    );
                  })}

                  {dailyTasks.length === 0 ? (
                    <Text style={[styles.emptyLabel, { fontFamily }]}>No daily tasks scheduled for this day.</Text>
                  ) : null}
                </View>
              );
            }

            if (section.id === 'daily-reflection') {
              return (
                <View
                  key={section.id}
                  style={[
                    styles.sectionSpacing,
                    isHelpSelectMode && styles.helpDimmed,
                    isHelpSelectMode ? styles.pointerEventsNone : styles.pointerEventsAuto,
                  ]}
                >
                  <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Daily reflection</Text>
                  </View>

                  <TutorialAnchor id="today-daily-highlight-card">
                    <Pressable
                      onPress={() => {
                        tutorial.recordStepAction('daily_highlights_today');
                        setReflectionModalState('highlight');
                      }}
                      style={styles.reflectionCard}
                    >
                      <Text style={[styles.reflectionCardTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                        Highlight of the day
                      </Text>
                      <Text
                        style={[styles.reflectionCardBody, { fontFamily }]}
                        numberOfLines={highlightOfDay.length > 0 ? 2 : 1}
                      >
                        {highlightOfDay.length > 0 ? highlightOfDay : 'Add your best moment from today.'}
                      </Text>
                    </Pressable>
                  </TutorialAnchor>

                  <Pressable onPress={() => setReflectionModalState('went-poorly')} style={styles.reflectionCard}>
                    <Text style={[styles.reflectionCardTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                      What went poorly
                    </Text>
                    <Text
                      style={[styles.reflectionCardBody, { fontFamily }]}
                      numberOfLines={wentPoorlyNote.length > 0 ? 2 : 1}
                    >
                      {wentPoorlyNote.length > 0 ? wentPoorlyNote : 'Add one thing that did not go well.'}
                    </Text>
                  </Pressable>
                </View>
              );
            }

            if (section.id === 'one-time-tasks') {
              return (
                <TutorialAnchor key={section.id} id="today-one-time-section">
                  <View style={styles.sectionSpacing}>
                    <View style={styles.sectionHeader}>
                      <Text style={[styles.sectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>One-time tasks</Text>
                      {!isHelpSelectMode ? (
                        <TutorialAnchor id="today-add-one-time">
                          <Pressable
                            onPress={() => {
                              tutorial.recordStepAction('one_time_add_task');
                              setModalState({ mode: 'create-one-time' });
                            }}
                            style={styles.addButton}
                          >
                            <PlusIcon color={colors.textOnAccent} size={16} strokeWidth={2.6} />
                            <Text style={[styles.addButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Add</Text>
                          </Pressable>
                        </TutorialAnchor>
                      ) : null}
                    </View>

                    {oneTimeTasks.map((task) => renderOneTimeTaskCard(task, false))}

                    {oneTimeTasks.length === 0 ? (
                      <Text style={[styles.emptyLabel, { fontFamily }]}>No one-time tasks for this date.</Text>
                    ) : null}
                  </View>
                </TutorialAnchor>
              );
            }

            const sectionId: TodayScreenSectionId = section.id;
            if (sectionId === 'tasks-coming-up') {
              return (
                <View key={section.id} style={styles.sectionSpacing}>
                  <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Tasks coming up</Text>
                  </View>

                  {upcomingPlannerDateOptions.length > 0 ? (
                    <View style={styles.plannerDateChipsWrap}>
                      {upcomingPlannerDateOptions.map((dateISO) => {
                        const isSelected = dateISO === upcomingPlannerDateISO;

                        return (
                          <Pressable
                            key={dateISO}
                            onPress={() => setUpcomingPlannerDateISO(dateISO)}
                            style={[styles.plannerDateChip, isSelected && styles.plannerDateChipActive]}
                          >
                            <Text
                              style={[
                                styles.plannerDateChipText,
                                isSelected && styles.plannerDateChipTextActive,
                                { fontFamily: isSelected ? fontWeightFamily(fontFamily, 'semiBold') : fontFamily },
                              ]}
                            >
                              {dateISO === todayISO ? 'Today' : formatDateShort(dateISO)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  {comingUpOneTimeTasksForPlannerDate.map((task) => renderOneTimeTaskCard(task, true))}

                  {comingUpOneTimeTasksForPlannerDate.length === 0 ? (
                    <Text style={[styles.emptyLabel, { fontFamily }]}>No one-time tasks for this date.</Text>
                  ) : null}
                </View>
              );
            }

            return null;
          })}
        </Pressable>
      </ScrollView>

      <UndoToast
        visible={dailyDeleteUndo !== null}
        timerKey={dailyDeleteUndo?.timerKey ?? 0}
        label={
          dailyDeleteUndo && dailyDeleteUndo.snapshots.length > 1
            ? `${dailyDeleteUndo.snapshots.length} daily tasks deleted`
            : 'Daily task deleted'
        }
        fontFamily={fontFamily}
        onUndo={undoLastDailyDelete}
        onExpire={clearDailyUndo}
      />

      <UndoToast
        visible={oneTimeDeleteUndo !== null}
        timerKey={oneTimeDeleteUndo?.timerKey ?? 0}
        label={
          oneTimeDeleteUndo && oneTimeDeleteUndo.snapshots.length > 1
            ? `${oneTimeDeleteUndo.snapshots.length} tasks deleted`
            : 'One-time task deleted'
        }
        fontFamily={fontFamily}
        onUndo={undoLastOneTimeDelete}
        onExpire={clearOneTimeUndo}
      />

      <DeleteConfirmationModal
        visible={pendingDailyDeleteTask !== null}
        title="Delete daily task?"
        message={
          pendingDailyDeleteTask
            ? `"${pendingDailyDeleteTask.title}" will be removed.`
            : ''
        }
        fontFamily={fontFamily}
        onCancel={closeDailyDeleteConfirmation}
        onConfirm={confirmDailyDeleteFromModal}
      />

      <DeleteConfirmationModal
        visible={pendingOneTimeDeleteTask !== null}
        title="Delete task?"
        message={
          pendingOneTimeDeleteTask
            ? `"${pendingOneTimeDeleteTask.title}" will be removed.`
            : ''
        }
        fontFamily={fontFamily}
        onCancel={closeOneTimeDeleteConfirmation}
        onConfirm={confirmOneTimeDeleteFromModal}
      />

      {daySummaryPopup ? (
        <Modal transparent visible animationType="fade" onRequestClose={() => setDaySummaryPopup(null)}>
          <Pressable style={styles.summaryPopupBackdrop} onPress={() => setDaySummaryPopup(null)}>
            <View style={styles.summaryPopupCard}>
              <Text style={[styles.summaryPopupTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                {daySummaryPopup.title}
              </Text>
              <Text style={[styles.summaryPopupText, { fontFamily }]}>{daySummaryPopup.text}</Text>
            </View>
          </Pressable>
        </Modal>
      ) : null}

      <Modal
        visible={helpTargetTask !== null}
        transparent
        animationType="fade"
        onRequestClose={closeHintModal}
      >
        <View style={styles.helpModalBackdrop}>
          <View style={styles.helpModalCard}>
            <View style={styles.helpModalHeader}>
              <Text style={[styles.helpModalTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                Tiny start for: {helpTargetTask?.taskTitle ?? 'Task'}
              </Text>
              <Pressable onPress={closeHintModal} style={styles.helpModalCloseButton}>
                <XMarkIcon color={colors.textSecondary} size={18} strokeWidth={2.6} />
              </Pressable>
            </View>

            {isHintLoading ? (
              <View style={styles.helpLoadingWrap}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={[styles.helpLoadingText, { fontFamily }]}>Finding your easiest first step...</Text>
              </View>
            ) : (
              <Text style={[styles.helpHintText, { fontFamily }]}>{helpHintText}</Text>
            )}

            <View style={styles.helpComposerWrap}>
              <TextInput
                value={helpFollowupText}
                onChangeText={setHelpFollowupText}
                editable={!isHintLoading}
                placeholder="Do you need further help?"
                placeholderTextColor={colors.textSecondary}
                style={[styles.helpInput, { fontFamily }]}
                returnKeyType="send"
                onSubmitEditing={submitHelpFollowup}
              />
              <Pressable
                onPress={submitHelpFollowup}
                disabled={isHintLoading}
                style={[styles.helpSendButton, isHintLoading && styles.helpSendButtonDisabled]}
              >
                <Text style={[styles.helpSendButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Send</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <FieldEditorModal
        visible={modalState !== null && !!taskDraft}
        title={
          modalState?.mode === 'create-daily'
            ? 'Add daily task'
            : modalState?.mode === 'create-one-time'
            ? 'Add one-time task'
            : modalState?.mode === 'edit-daily'
              ? 'Edit daily task'
              : 'Edit one-time task'
        }
        fontFamily={fontFamily}
        mode="task"
        taskValue={taskDraft}
        smartRemindersLocked={isSmartReminderLocked}
        onPressSmartRemindersUpgrade={promptSmartReminderUpgrade}
        showApplyToDayToggle={modalState?.mode === 'edit-daily'}
        onSaveTask={onSaveTask}
        onClose={() => setModalState(null)}
      />

      <FieldEditorModal
        visible={reflectionModalState !== null}
        title={reflectionModalState === 'highlight' ? 'Highlight of the day' : 'What went poorly today?'}
        fontFamily={fontFamily}
        mode="text"
        value={reflectionModalState === 'highlight' ? highlightOfDay : wentPoorlyNote}
        reflectionKind={reflectionModalState === 'highlight' ? 'highlight' : reflectionModalState === 'went-poorly' ? 'went-poorly' : undefined}
        reflectionIconId={reflectionModalState === 'highlight' ? highlightIconId : wentPoorlyIconId}
        placeholder={
          reflectionModalState === 'highlight'
            ? 'What was the best part of this day?'
            : 'What could have gone better today?'
        }
        submitLabel="Save note"
        onSaveText={onSaveReflection}
        onClose={() => setReflectionModalState(null)}
      />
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
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xl,
      alignItems: 'center',
    },
    helpDismissTapArea: {
      width: '100%',
    },
    headerRow: {
      marginTop: spacing.sm,
      width: '100%',
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: spacing.md,
      position: 'relative',
    },
    headerGearButton: {
      position: 'absolute',
      right: 0,
      top: 0,
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTextWrap: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    pointerEventsAuto: {
      pointerEvents: 'auto',
    },
    pointerEventsNone: {
      pointerEvents: 'none',
    },
    summaryCard: {
      marginTop: spacing.md / 2,
      width: '100%',
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
    },
    summaryMeta: {
      color: colors.textSecondary,
      fontSize: 13,
      textAlign: 'center',
    },
    summaryButton: {
      marginTop: spacing.sm,
      minHeight: 40,
      width: '100%',
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    summaryButtonLocked: {
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    summaryButtonContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    summaryButtonText: {
      color: colors.textPrimary,
      fontSize: 13,
      textAlign: 'center',
    },
    dayTitle: {
      marginTop: 2,
      fontSize: 16,
      color: colors.textSecondary,
    },
    dateHeadlineRow: {
      marginTop: spacing.xs,
      marginBottom: spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    arrowButton: {
      minWidth: 26,
      minHeight: 26,
      paddingHorizontal: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    arrowButtonDisabled: {
      opacity: 0.35,
    },
    dropdownWrap: {
      position: 'relative',
      zIndex: 6,
    },
    dateTriggerButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingHorizontal: 2,
    },
    dateText: {
      fontSize: 26,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    dropdownMenu: {
      position: 'absolute',
      top: 42,
      left: -8,
      right: -8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingVertical: 4,
      ...buildShadowStyle({
        color: colors.shadow,
        offsetY: 4,
        blurRadius: 10,
        opacity: 0.14,
      }),
      elevation: 7,
    },
    dropdownScroll: {
      maxHeight: DATE_DROPDOWN_OPTION_HEIGHT * DATE_DROPDOWN_VISIBLE_COUNT,
    },
    dropdownOption: {
      paddingHorizontal: spacing.sm,
      height: DATE_DROPDOWN_OPTION_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dropdownOptionSelected: {
      backgroundColor: colors.surfaceSoft,
    },
    dropdownOptionLabel: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    dropdownOptionLabelSelected: {
      color: colors.textPrimary,
    },
    sectionSpacing: {
      marginTop: spacing.md,
      width: '100%',
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    dailySectionHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    helpButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    helpButtonActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accent,
    },
    helpButtonLocked: {
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    helpButtonText: {
      color: colors.accent,
      fontSize: 12,
    },
    helpButtonTextLocked: {
      color: colors.textSecondary,
    },
    helpButtonTextActive: {
      color: colors.textOnAccent,
    },
    helpModeLabel: {
      marginTop: -2,
      marginBottom: spacing.sm,
      color: colors.textSecondary,
      fontSize: 13,
    },
    helpDimmed: {
      opacity: 0.34,
    },
    sectionTitle: {
      fontSize: 17,
      color: colors.textPrimary,
    },
    reflectionCard: {
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      marginBottom: spacing.sm,
    },
    reflectionCardTitle: {
      color: colors.textPrimary,
      fontSize: 14,
    },
    reflectionCardBody: {
      marginTop: 4,
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 999,
      backgroundColor: colors.accent,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    addButtonText: {
      color: colors.textOnAccent,
      fontSize: 13,
    },
    emptyLabel: {
      color: colors.textSecondary,
      fontSize: 14,
      marginBottom: spacing.sm,
    },
    plannerDateChipsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginBottom: spacing.xs,
    },
    plannerDateChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    plannerDateChipActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    plannerDateChipText: {
      color: colors.textSecondary,
      fontSize: 12,
    },
    plannerDateChipTextActive: {
      color: colors.accent,
    },
    helpModalBackdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
    },
    helpModalCard: {
      width: '100%',
      maxWidth: 420,
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: spacing.md,
    },
    helpModalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    helpModalTitle: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: 16,
    },
    helpModalCloseButton: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceSoft,
      borderWidth: 1,
      borderColor: colors.border,
    },
    helpLoadingWrap: {
      marginTop: spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    helpLoadingText: {
      color: colors.textSecondary,
      fontSize: 14,
    },
    helpHintText: {
      marginTop: spacing.sm,
      color: colors.textPrimary,
      fontSize: 16,
      lineHeight: 22,
      textDecorationLine: 'underline',
      textDecorationStyle: 'solid',
      textDecorationColor: colorWithAlpha(colors.accent, 0.62),
    },
    helpComposerWrap: {
      marginTop: spacing.md,
      flexDirection: 'row',
      gap: spacing.xs,
    },
    helpInput: {
      flex: 1,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      color: colors.textPrimary,
      paddingHorizontal: spacing.sm,
      paddingVertical: 10,
      fontSize: 14,
    },
    helpSendButton: {
      minWidth: 74,
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
    },
    helpSendButtonDisabled: {
      opacity: 0.5,
    },
    helpSendButtonText: {
      color: colors.textOnAccent,
      fontSize: 14,
    },
    summaryPopupBackdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
    },
    summaryPopupCard: {
      width: '100%',
      maxWidth: 420,
      borderRadius: 18,
      borderWidth: 1.2,
      borderStyle: 'dashed',
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      gap: spacing.xs,
    },
    summaryPopupTitle: {
      color: colors.textPrimary,
      fontSize: 16,
    },
    summaryPopupText: {
      color: colors.textPrimary,
      fontSize: 14,
      lineHeight: 20,
    },
  });
}
