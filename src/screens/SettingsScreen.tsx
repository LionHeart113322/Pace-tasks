import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { Session } from '@supabase/supabase-js';
import { ChevronDownIcon, ChevronLeftIcon, ChevronUpIcon, LockClosedIcon } from 'react-native-heroicons/outline';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useBilling } from '../billing';
import { DeleteConfirmationModal } from '../components/DeleteConfirmationModal';
import { FieldEditorModal, type TaskEditorDraft } from '../components/FieldEditorModal';
import { AUTH_PASSWORD_MAX_LENGTH } from '../constants/inputLimits';
import type { RootStackParamList } from '../navigation/types';
import { trackEvent } from '../services/analytics';
import { getFreeLimitErrorMessage } from '../services/freeLimits';
import { getPaywallCopy } from '../services/monetization';
import { requestNotificationPermissions, scheduleOneTimeTaskTestNotification } from '../services/notifications';
import { PLAN_TIER_PREVIEW_OVERRIDE } from '../services/planTierPreview';
import {
  deleteMyAccount,
  getSupabaseSession,
  isSupabaseConfigured,
  canSupabaseSessionChangePassword,
  onSupabaseAuthStateChange,
  signOutSupabase,
  updateAccountPassword,
} from '../services/supabase';
import { useAppStore } from '../store/AppStore';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import { TutorialAnchor } from '../tutorial/postOnboarding/TutorialAnchor';
import { usePostOnboardingTutorial } from '../tutorial/postOnboarding/usePostOnboardingTutorial';
import {
  DEFAULT_DAILY_CHECKIN_REMINDER_COUNT,
  DEFAULT_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES,
  MAX_DAILY_CHECKIN_REMINDER_COUNT,
  MAX_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES,
  DEFAULT_TASK_REMINDER_COUNT,
  DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
  HISTORY_CALENDAR_SECTION_ID,
  TODAY_DAILY_TASKS_SECTION_ID,
  TODAY_ONE_TIME_TASKS_SECTION_ID,
  type CheckinTime,
  type DailyTask,
  type HistoryScreenSectionId,
  type OneTimeTask,
  type ProFeatureKey,
  type TodayScreenSectionId,
} from '../types/models';
import { toDateISO } from '../utils/date';

type SettingsModalState =
  | { mode: 'create-daily' }
  | { mode: 'edit-daily'; taskId: string }
  | null;

type SettingsScreenProps = {
  onRestartOnboardingForTesting?: () => Promise<void>;
  onRestartTutorialForTesting?: () => Promise<void>;
};

type TimeDraft = {
  hour: string;
  minute: string;
};

function sanitizeNumber(value: string, max: number): number {
  const parsed = Number(value.replace(/[^0-9]/g, ''));
  if (Number.isNaN(parsed)) {
    return 0;
  }
  return Math.min(max, Math.max(0, parsed));
}

function formatWeekdayLabel(days: number[]): string {
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  if (days.length === 7) {
    return 'Every day';
  }
  return days
    .slice()
    .sort((a, b) => a - b)
    .map((day) => labels[day] ?? '?')
    .join(', ');
}

function formatTaskMeta(task: { important: boolean; dueTime?: { hour: number; minute: number } }): string {
  const parts: string[] = [];
  if (task.important) {
    parts.push('Important');
  }
  if (task.dueTime) {
    const date = new Date();
    date.setHours(task.dueTime.hour, task.dueTime.minute, 0, 0);
    parts.push(
      `Due ${new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      }).format(date)}`
    );
  }
  return parts.length > 0 ? parts.join(' - ') : 'No due time';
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

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.replace(/supabase/gi, 'account');
  }
  if (typeof error === 'object' && error && 'message' in error) {
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeMessage === 'string' && maybeMessage.trim().length > 0) {
      return maybeMessage.replace(/supabase/gi, 'account');
    }
  }
  return 'Unexpected error. Please try again.';
}

const TODAY_SECTION_LABELS: Record<TodayScreenSectionId, string> = {
  'daily-tasks': 'Daily tasks',
  'daily-reflection': 'Daily reflection',
  'one-time-tasks': 'One-time tasks',
  'tasks-coming-up': 'Tasks coming up',
};

const HISTORY_SECTION_LABELS: Record<HistoryScreenSectionId, string> = {
  'history-calendar': 'History calendar',
  'history-highlights': 'Highlights',
  'history-important-completions': 'Important completions',
};
function moveSection<T>(sections: T[], fromIndex: number, direction: -1 | 1): T[] {
  const targetIndex = fromIndex + direction;
  if (fromIndex < 0 || targetIndex < 0 || fromIndex >= sections.length || targetIndex >= sections.length) {
    return sections;
  }

  const next = [...sections];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

export function SettingsScreen({ onRestartOnboardingForTesting, onRestartTutorialForTesting }: SettingsScreenProps) {
  const { colors, themeMode, themePreference, setThemePreference } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const tutorial = usePostOnboardingTutorial();
  const { mode: billingMode, snapshot: entitlementSnapshot } = useBilling();
  const {
    state,
    addDailyTask,
    canShowFullScreenPaywall,
    canShowInlinePaywall,
    canUseFeature,
    updateDailyTask,
    queuePaywallPrompt,
    setCheckinTimes,
    setDailyCheckinReminderSettings,
    setCloudSyncEnabled,
    setNotificationsEnabled,
    setSoundEffectsEnabled,
    setTodayScreenSections,
    setHistoryScreenSections,
    setShowDaySummarySection,
    setShowWeekSummarySection,
    setDeveloperPlanTierOverride,
  } = useAppStore();

  const fontFamily = state.settings.typographyFontFamily;
  const followsSystemTheme = themePreference === 'system';
  const supabaseConfigured = isSupabaseConfigured();
  const todayISO = toDateISO(new Date());
  const developerPlanTierOverride = state.monetization.developerPlanTierOverride;
  const isFreeTier = state.monetization.planTier === 'free';
  const subscriptionStatusText = developerPlanTierOverride
    ? `Developer override active: ${developerPlanTierOverride.toUpperCase()} tier.`
    : PLAN_TIER_PREVIEW_OVERRIDE
    ? `Preview override active: ${PLAN_TIER_PREVIEW_OVERRIDE.toUpperCase()} tier.`
    : billingMode === 'OFF'
      ? 'Billing is disabled in this build.'
      : entitlementSnapshot.isEntitled
        ? 'Pro access is active.'
        : 'No active subscription detected.';
  const isSmartRemindersLocked = isFreeTier;
  const forceReminderEditorForTutorial =
    tutorial.tutorialState.status === 'in-progress' &&
    (tutorial.tutorialState.currentStepId === 'daily_reminders_settings_intro' ||
      tutorial.tutorialState.currentStepId === 'daily_reminders_count' ||
      tutorial.tutorialState.currentStepId === 'daily_reminders_interval' ||
      tutorial.tutorialState.currentStepId === 'daily_reminders_save');
  const showSmartReminderLockCard = isSmartRemindersLocked && !forceReminderEditorForTutorial;

  const [modalState, setModalState] = useState<SettingsModalState>(null);
  const [timeDrafts, setTimeDrafts] = useState<TimeDraft[]>([]);
  const [dailyReminderCountDraft, setDailyReminderCountDraft] = useState(
    `${DEFAULT_DAILY_CHECKIN_REMINDER_COUNT}`
  );
  const [dailyReminderIntervalDraft, setDailyReminderIntervalDraft] = useState(
    `${DEFAULT_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES}`
  );
  const [checkinTimesError, setCheckinTimesError] = useState<string | null>(null);
  const [pendingReminderDeleteIndex, setPendingReminderDeleteIndex] = useState<number | null>(null);
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [isPasswordEditorOpen, setIsPasswordEditorOpen] = useState(false);
  const [nextPassword, setNextPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [notificationPermissionBusy, setNotificationPermissionBusy] = useState(false);
  const [onboardingResetBusy, setOnboardingResetBusy] = useState(false);
  const [tutorialResetBusy, setTutorialResetBusy] = useState(false);
  const [isCustomizationExpanded, setIsCustomizationExpanded] = useState(false);
  const [dailyCheckinSectionY, setDailyCheckinSectionY] = useState<number | null>(null);
  const canChangePassword = !authSession || canSupabaseSessionChangePassword(authSession);
  const mainScrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    setTimeDrafts(
      state.settings.checkinTimes.map((time) => ({
        hour: `${time.hour}`,
        minute: `${time.minute}`.padStart(2, '0'),
      }))
    );
  }, [state.settings.checkinTimes]);

  useEffect(() => {
    setDailyReminderCountDraft(`${isFreeTier ? 1 : state.settings.dailyCheckinReminderCount}`);
    setDailyReminderIntervalDraft(`${state.settings.dailyCheckinReminderIntervalMinutes}`);
  }, [isFreeTier, state.settings.dailyCheckinReminderCount, state.settings.dailyCheckinReminderIntervalMinutes]);

  useEffect(() => {
    if (!supabaseConfigured) {
      setAuthSession(null);
      return;
    }

    let isMounted = true;

    void (async () => {
      try {
        const session = await getSupabaseSession();
        if (isMounted) {
          setAuthSession(session);
        }
      } catch {
        if (isMounted) {
          setAuthSession(null);
        }
      }
    })();

    const unsubscribe = onSupabaseAuthStateChange((_event, session) => {
      if (isMounted) {
        setAuthSession(session);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [supabaseConfigured]);

  useEffect(() => {
    if (!authSession && state.settings.cloudSyncEnabled) {
      setCloudSyncEnabled(false);
    }
  }, [authSession, setCloudSyncEnabled, state.settings.cloudSyncEnabled]);

  useEffect(() => {
    if (canChangePassword) {
      return;
    }
    setIsPasswordEditorOpen(false);
    setNextPassword('');
    setConfirmPassword('');
  }, [canChangePassword]);

  useEffect(() => {
    if (tutorial.tutorialState.status !== 'in-progress') {
      return;
    }

    const stepId = tutorial.tutorialState.currentStepId;
    const isReminderTutorialStep =
      stepId === 'daily_reminders_settings_intro' ||
      stepId === 'daily_reminders_count' ||
      stepId === 'daily_reminders_interval' ||
      stepId === 'daily_reminders_save';

    if (stepId === 'finish') {
      requestAnimationFrame(() => {
        mainScrollRef.current?.scrollTo({ y: 0, animated: true });
      });
      return;
    }

    if (!isReminderTutorialStep || dailyCheckinSectionY === null) {
      return;
    }

    requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({
        y: Math.max(0, dailyCheckinSectionY - spacing.md),
        animated: true,
      });
    });
  }, [dailyCheckinSectionY, tutorial.tutorialState.currentStepId, tutorial.tutorialState.status]);

  const taskDraft = useMemo<TaskEditorDraft | undefined>(() => {
    if (!modalState) {
      return undefined;
    }

    const task = modalState.mode === 'edit-daily' ? state.dailyTasks.find((item) => item.id === modalState.taskId) : undefined;
    if (modalState.mode === 'edit-daily' && !task) {
      return undefined;
    }

    return {
      taskType: 'daily',
      title: task?.title ?? '',
      dateISO: todayISO,
      important: task?.important ?? false,
      hasDueTime: !!task?.dueTime,
      dueTime: task?.dueTime,
      remindersEnabled: task?.remindersEnabled ?? false,
      reminderCount: task?.reminderCount ?? DEFAULT_TASK_REMINDER_COUNT,
      reminderIntervalMinutes: task?.reminderIntervalMinutes ?? DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
      enabledWeekdays: task?.enabledWeekdays ?? [0, 1, 2, 3, 4, 5, 6],
      applyToThisDayOnly: false,
    };
  }, [modalState, state.dailyTasks, todayISO]);

  const promptUpgradeForFeature = (featureKey: ProFeatureKey, screen: string) => {
    const now = new Date();
    const nowISO = now.toISOString();
    const gate = canUseFeature(featureKey, now);
    const copy = getPaywallCopy('limit', featureKey);

    trackEvent('feature_gate_hit', {
      feature_key: featureKey,
      used: gate.used,
      limit: gate.limit,
      screen,
    });

    if (isFreeTier) {
      queuePaywallPrompt({
        source: 'limit',
        surface: 'fullscreen',
        featureKey,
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
        featureKey,
        screen,
        requestedAtISO: nowISO,
      });
    } else {
      Alert.alert(copy.title, copy.body);
    }
  };

  const onSaveTask = (draft: TaskEditorDraft) => {
    if (draft.title.trim().length === 0) {
      Alert.alert('Task title required', 'Please enter a task title.');
      return;
    }
    if (!modalState) {
      return;
    }

    const reminderCount = isSmartRemindersLocked ? 1 : draft.reminderCount;
    const shouldTrackSmartReminders = !isSmartRemindersLocked && draft.hasDueTime && draft.remindersEnabled;

    let mutationResult;
    if (modalState.mode === 'create-daily') {
      mutationResult = addDailyTask({
        title: draft.title,
        important: draft.important,
        dueTime: draft.hasDueTime && draft.dueTime ? draft.dueTime : undefined,
        remindersEnabled: draft.hasDueTime && draft.remindersEnabled,
        reminderCount,
        reminderIntervalMinutes: draft.reminderIntervalMinutes,
        enabledWeekdays: draft.enabledWeekdays,
      });
    } else if (modalState.mode === 'edit-daily') {
      mutationResult = updateDailyTask(modalState.taskId, {
        title: draft.title,
        important: draft.important,
        dueTime: draft.hasDueTime && draft.dueTime ? draft.dueTime : null,
        remindersEnabled: draft.hasDueTime && draft.remindersEnabled,
        reminderCount,
        reminderIntervalMinutes: draft.reminderIntervalMinutes,
        enabledWeekdays: draft.enabledWeekdays,
      });
    }

    if (mutationResult?.ok && shouldTrackSmartReminders) {
      trackEvent('pro_feature_used', {
        feature_key: 'smart_reminders',
        tier: state.monetization.planTier,
      });
    }

    return mutationResult;
  };

  const saveCheckinTimes = () => {
    if (timeDrafts.length === 0) {
      Alert.alert('Add a check-in time', 'At least one check-in time is required.');
      return;
    }

    const nextTimes: CheckinTime[] = timeDrafts.map((draft) => ({
      hour: sanitizeNumber(draft.hour, 23),
      minute: sanitizeNumber(draft.minute, 59),
    }));
    const reminderCount = isSmartRemindersLocked
      ? 1
      : sanitizeNumber(dailyReminderCountDraft, MAX_DAILY_CHECKIN_REMINDER_COUNT);
    const reminderIntervalMinutes = sanitizeNumber(
      dailyReminderIntervalDraft,
      MAX_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES
    );
    const checkinResult = setCheckinTimes(nextTimes);
    if (!checkinResult.ok) {
      setCheckinTimesError(getFreeLimitErrorMessage(checkinResult.errorCode));
      return;
    }

    setCheckinTimesError(null);
    setDailyCheckinReminderSettings(reminderCount, reminderIntervalMinutes);

    if (!isSmartRemindersLocked) {
      trackEvent('pro_feature_used', {
        feature_key: 'smart_reminders',
        tier: state.monetization.planTier,
      });
    }
  };

  const pendingReminderDeleteLabel = useMemo(() => {
    if (pendingReminderDeleteIndex === null) {
      return 'this check-in time';
    }
    const draft = timeDrafts[pendingReminderDeleteIndex];
    if (!draft) {
      return 'this check-in time';
    }

    const date = new Date();
    date.setHours(sanitizeNumber(draft.hour, 23), sanitizeNumber(draft.minute, 59), 0, 0);
    const formatted = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
    return formatted;
  }, [pendingReminderDeleteIndex, timeDrafts]);

  const removeReminderByIndex = (index: number) => {
    setCheckinTimesError(null);
    setTimeDrafts((previous) => previous.filter((_, itemIndex) => itemIndex !== index));
  };

  const closeReminderDeleteConfirmation = () => setPendingReminderDeleteIndex(null);

  const confirmDeleteReminder = (index: number) => {
    if (timeDrafts.length === 1) {
      Alert.alert('At least one time required', 'You need at least one check-in time.');
      return;
    }

    setPendingReminderDeleteIndex(index);
  };

  const confirmReminderDeleteFromModal = () => {
    if (pendingReminderDeleteIndex === null) {
      return;
    }

    if (timeDrafts.length === 1) {
      Alert.alert('At least one time required', 'You need at least one check-in time.');
    } else {
      removeReminderByIndex(pendingReminderDeleteIndex);
    }

    closeReminderDeleteConfirmation();
  };

  const handleAddCheckinTime = () => {
    if (isSmartRemindersLocked && timeDrafts.length >= 2) {
      promptUpgradeForFeature('smart_reminders', 'settings_checkin_times');
      return;
    }

    setCheckinTimesError(null);
    setTimeDrafts((previous) => [...previous, { hour: '9', minute: '00' }]);
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutSupabase();
      setCloudSyncEnabled(false);
      setIsPasswordEditorOpen(false);
      setNextPassword('');
      setConfirmPassword('');
    } catch (error) {
      Alert.alert('Sign out failed', getErrorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const runAccountDeletion = async () => {
    if (!authSession) {
      Alert.alert('Not signed in', 'Sign in first to delete your account.');
      return;
    }

    setAuthBusy(true);
    try {
      await deleteMyAccount();
      setCloudSyncEnabled(false);
      setIsPasswordEditorOpen(false);
      setNextPassword('');
      setConfirmPassword('');
      Alert.alert('Account deleted', 'Your account and cloud data were permanently deleted.');
    } catch (error) {
      Alert.alert('Delete account failed', getErrorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete account permanently?',
      'This will permanently delete your account and cloud data. This action cannot be undone.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete permanently',
          style: 'destructive',
          onPress: () => {
            void runAccountDeletion();
          },
        },
      ]
    );
  };

  const openLegalDocument = (type: 'privacy' | 'terms' | 'support') => {
    navigation.navigate('LegalDocument', { type });
  };

  const handlePasswordUpdate = async () => {
    if (!authSession) {
      Alert.alert('Not signed in', 'Sign in first to update your password.');
      return;
    }
    if (!canSupabaseSessionChangePassword(authSession)) {
      Alert.alert('Unavailable', 'Password changes are not available for Google sign-in accounts.');
      return;
    }

    const trimmedPassword = nextPassword.trim();
    if (trimmedPassword.length < 8) {
      Alert.alert('Password too short', 'Use at least 8 characters.');
      return;
    }
    if (trimmedPassword !== confirmPassword.trim()) {
      Alert.alert('Passwords do not match', 'Re-enter both password fields.');
      return;
    }

    setPasswordBusy(true);
    try {
      await updateAccountPassword(trimmedPassword);
      setNextPassword('');
      setConfirmPassword('');
      setIsPasswordEditorOpen(false);
      Alert.alert('Password updated', 'Your password has been changed.');
    } catch (error) {
      Alert.alert('Password update failed', getErrorMessage(error));
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleSetDeveloperProMode = () => {
    setDeveloperPlanTierOverride('pro');
    trackEvent('developer_plan_tier_override_changed', {
      source: 'settings_testing',
      override_tier: 'pro',
    });
  };

  const handleSetDeveloperFreeMode = () => {
    setDeveloperPlanTierOverride('free');
    trackEvent('developer_plan_tier_override_changed', {
      source: 'settings_testing',
      override_tier: 'free',
    });
  };

  const handleUseBillingPlanTier = () => {
    setDeveloperPlanTierOverride(undefined);
    trackEvent('developer_plan_tier_override_changed', {
      source: 'settings_testing',
      override_tier: 'none',
    });
  };

  const handleRestartOnboardingForTesting = async () => {
    if (!onRestartOnboardingForTesting) {
      Alert.alert('Unavailable', 'Onboarding reset is not available in this build.');
      return;
    }

    setOnboardingResetBusy(true);
    try {
      await onRestartOnboardingForTesting();
    } catch (error) {
      Alert.alert('Could not start onboarding', getErrorMessage(error));
    } finally {
      setOnboardingResetBusy(false);
    }
  };

  const handleRestartTutorialForTesting = async () => {
    if (!onRestartTutorialForTesting) {
      Alert.alert('Unavailable', 'Tutorial reset is not available in this build.');
      return;
    }

    setTutorialResetBusy(true);
    try {
      await onRestartTutorialForTesting();
    } catch (error) {
      Alert.alert('Could not start tutorial', getErrorMessage(error));
    } finally {
      setTutorialResetBusy(false);
    }
  };

  const handleEnableNotifications = async () => {
    if (notificationPermissionBusy) {
      return;
    }

    setNotificationPermissionBusy(true);
    try {
      const granted = await requestNotificationPermissions();
      setNotificationsEnabled(granted);
      if (!granted) {
        Alert.alert('Notifications not enabled', 'Allow notifications in your device settings, then try again.');
      }
    } catch (error) {
      Alert.alert('Could not enable notifications', getErrorMessage(error));
    } finally {
      setNotificationPermissionBusy(false);
    }
  };

  const handleSendTaskNotificationTest = async () => {
    if (notificationPermissionBusy) {
      return;
    }

    const firstOneTimeTask = state.oneTimeTasks.slice().sort(compareOneTimeTasksBySchedule)[0];
    if (!firstOneTimeTask) {
      Alert.alert('No one-time tasks', 'Add a one-time task first, then run this test.');
      return;
    }

    setNotificationPermissionBusy(true);
    try {
      const granted = await requestNotificationPermissions();
      setNotificationsEnabled(granted);
      if (!granted) {
        Alert.alert('Notifications not enabled', 'Allow notifications in your device settings, then try again.');
        return;
      }

      const scheduledId = await scheduleOneTimeTaskTestNotification({
        taskId: firstOneTimeTask.id,
        taskTitle: firstOneTimeTask.title,
        dateISO: firstOneTimeTask.dateISO,
      });
      if (!scheduledId) {
        Alert.alert('Test notification not sent', 'Could not schedule the test notification. Try again.');
        return;
      }

      Alert.alert(
        'Test notification sent',
        `A notification was queued for "${firstOneTimeTask.title}". Tap it to open quick complete.`
      );
    } catch (error) {
      Alert.alert('Could not send test notification', getErrorMessage(error));
    } finally {
      setNotificationPermissionBusy(false);
    }
  };

  const handlePreviewTaskNotificationAction = () => {
    const firstOneTimeTask = state.oneTimeTasks.slice().sort(compareOneTimeTasksBySchedule)[0];
    if (firstOneTimeTask) {
      navigation.navigate('NotificationTaskAction', {
        taskId: firstOneTimeTask.id,
        dateISO: firstOneTimeTask.dateISO,
        taskType: 'one-time',
        taskTitle: firstOneTimeTask.title,
      });
      return;
    }

    const firstDailyTask = state.dailyTasks[0];
    if (firstDailyTask) {
      navigation.navigate('NotificationTaskAction', {
        taskId: firstDailyTask.id,
        dateISO: todayISO,
        taskType: 'daily',
        taskTitle: firstDailyTask.title,
      });
      return;
    }

    navigation.navigate('NotificationTaskAction', {
      taskId: 'notification-preview-task',
      dateISO: todayISO,
      taskType: 'one-time',
      taskTitle: 'Preview task',
    });
  };

  const handleCloudSyncToggle = () => {
    if (!authSession) {
      Alert.alert('Not signed in', 'Sign in first to use cloud backup.');
      return;
    }

    const nextEnabled = !state.settings.cloudSyncEnabled;
    setCloudSyncEnabled(nextEnabled);
    if (nextEnabled) {
      trackEvent('pro_feature_used', {
        feature_key: 'cloud_sync',
        tier: state.monetization.planTier,
      });
    }
  };

  const moveTodaySection = (sectionId: TodayScreenSectionId, direction: -1 | 1) => {
    const fromIndex = state.settings.todayScreenSections.findIndex((section) => section.id === sectionId);
    if (fromIndex < 0) {
      return;
    }
    setTodayScreenSections(moveSection(state.settings.todayScreenSections, fromIndex, direction));
  };

  const moveHistorySection = (sectionId: HistoryScreenSectionId, direction: -1 | 1) => {
    const fromIndex = state.settings.historyScreenSections.findIndex((section) => section.id === sectionId);
    if (fromIndex < 0) {
      return;
    }
    setHistoryScreenSections(moveSection(state.settings.historyScreenSections, fromIndex, direction));
  };

  const toggleTodaySection = (sectionId: TodayScreenSectionId, enabled: boolean) => {
    let nextSections = state.settings.todayScreenSections.map((section) =>
      section.id === sectionId ? { ...section, enabled } : section
    );

    if (!enabled && sectionId === TODAY_DAILY_TASKS_SECTION_ID) {
      const oneTimeSection = nextSections.find((section) => section.id === TODAY_ONE_TIME_TASKS_SECTION_ID);
      if (oneTimeSection && !oneTimeSection.enabled) {
        nextSections = nextSections.map((section) =>
          section.id === TODAY_ONE_TIME_TASKS_SECTION_ID ? { ...section, enabled: true } : section
        );
      }
    }

    if (!enabled && sectionId === TODAY_ONE_TIME_TASKS_SECTION_ID) {
      const dailySection = nextSections.find((section) => section.id === TODAY_DAILY_TASKS_SECTION_ID);
      if (dailySection && !dailySection.enabled) {
        nextSections = nextSections.map((section) =>
          section.id === TODAY_DAILY_TASKS_SECTION_ID ? { ...section, enabled: true } : section
        );
      }
    }

    setTodayScreenSections(nextSections);
  };

  const toggleHistorySection = (sectionId: HistoryScreenSectionId, enabled: boolean) => {
    if (sectionId === HISTORY_CALENDAR_SECTION_ID) {
      return;
    }
    const nextSections = state.settings.historyScreenSections.map((section) =>
      section.id === sectionId ? { ...section, enabled } : section
    );
    setHistoryScreenSections(nextSections);
  };

  const signedInEmail = authSession?.user.email ?? null;
  const updateTimeDraft = (index: number, patch: Partial<TimeDraft>) => {
    setCheckinTimesError(null);
    setTimeDrafts((previous) =>
      previous.map((entry, itemIndex) => (itemIndex === index ? { ...entry, ...patch } : entry))
    );
  };

  const renderTaskRow = (task: DailyTask, onEdit: () => void, compactTopSpacing = false) => (
    <View key={task.id} style={[styles.taskRow, compactTopSpacing && styles.taskRowCompactTop]}>
      <View style={styles.taskRowTextWrap}>
        <Text style={[styles.taskRowTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{task.title}</Text>
        <Text style={[styles.taskRowMeta, { fontFamily }]}>{`${formatWeekdayLabel(task.enabledWeekdays)} - ${formatTaskMeta(task)}`}</Text>
      </View>
      <View style={styles.taskRowActions}>
        <Pressable onPress={onEdit} style={styles.taskActionButton}>
          <Text style={[styles.taskActionButtonText, { fontFamily }]}>Edit</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView
        ref={mainScrollRef}
        contentContainerStyle={styles.content}
      >
        <View style={styles.headerRow}>
          <TutorialAnchor id="settings-back-button">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() => navigation.goBack()}
              style={styles.backButton}
            >
              <ChevronLeftIcon color={colors.textPrimary} size={22} strokeWidth={2.4} />
            </Pressable>
          </TutorialAnchor>
          <Text style={[styles.header, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>Settings</Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.sectionTitleBlock}>
          <Text style={[styles.sectionTitle, styles.sectionTitleOutside, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
            Appearance
          </Text>
          <View style={[styles.sectionCard, styles.sectionCardBoxed]}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleLabelWrap}>
              <Text style={[styles.toggleLabel, { fontFamily }]}>Use device appearance</Text>
              <Text style={[styles.toggleDescription, { fontFamily }]}>Matches your phone's system theme.</Text>
            </View>
            <Switch
              value={followsSystemTheme}
              onValueChange={(enabled) => {
                setThemePreference(enabled ? 'system' : themeMode);
              }}
              trackColor={{ false: colors.borderStrong, true: colors.accent }}
              thumbColor={colors.surface}
              ios_backgroundColor={colors.borderStrong}
            />
          </View>
          <View style={[styles.toggleRow, followsSystemTheme && styles.toggleRowDisabled]}>
            <View style={styles.toggleLabelWrap}>
              <Text style={[styles.toggleLabel, { fontFamily }]}>Dark mode</Text>
              <Text style={[styles.toggleDescription, { fontFamily }]}>Use a deep dark theme with a subtle blue tint.</Text>
            </View>
            <Switch
              value={themeMode === 'dark'}
              onValueChange={(enabled) => {
                setThemePreference(enabled ? 'dark' : 'light');
              }}
              disabled={followsSystemTheme}
              trackColor={{ false: colors.borderStrong, true: colors.accent }}
              thumbColor={colors.surface}
              ios_backgroundColor={colors.borderStrong}
            />
          </View>
          </View>
        </View>

        <View style={styles.sectionTitleBlock}>
          <Text style={[styles.sectionTitle, styles.sectionTitleOutside, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
            Sound
          </Text>
          <View style={[styles.sectionCard, styles.sectionCardBoxed]}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleLabelWrap}>
              <Text style={[styles.toggleLabel, { fontFamily }]}>Sound effects</Text>
              <Text style={[styles.toggleDescription, { fontFamily }]}>Play sounds for task actions.</Text>
            </View>
            <Switch
              value={state.settings.soundEffectsEnabled}
              onValueChange={setSoundEffectsEnabled}
              trackColor={{ false: colors.borderStrong, true: colors.accent }}
              thumbColor={colors.surface}
              ios_backgroundColor={colors.borderStrong}
            />
          </View>
          </View>
        </View>

        <View style={styles.sectionTitleBlock}>
          <Text style={[styles.sectionTitle, styles.sectionTitleOutside, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
            Layout and sections
          </Text>
          <View style={[styles.sectionCard, styles.sectionCardBoxed]}>
            <Pressable
              onPress={() => setIsCustomizationExpanded((current) => !current)}
              style={styles.customizeToggleButton}
            >
              <View style={styles.toggleLabelWrap}>
                <Text style={[styles.toggleLabel, { fontFamily }]}>Customize what you need for the app</Text>
                <Text style={[styles.toggleDescription, { fontFamily }]}>
                  Show or hide sections and move them up or down.
                </Text>
              </View>
              {isCustomizationExpanded ? (
                <ChevronUpIcon color={colors.textSecondary} size={18} strokeWidth={2.4} />
              ) : (
                <ChevronDownIcon color={colors.textSecondary} size={18} strokeWidth={2.4} />
              )}
            </Pressable>

            {isCustomizationExpanded ? (
              <>
                <View style={styles.apiDivider} />

                <Text style={[styles.customizeGroupTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  Today screen
                </Text>
                {state.settings.todayScreenSections.map((section, index) => {
                  const isFirst = index === 0;
                  const isLast = index === state.settings.todayScreenSections.length - 1;

                  return (
                    <View key={`today-section-${section.id}`} style={styles.customizeSectionRow}>
                      <Text style={[styles.customizeSectionLabel, { fontFamily }]}>{TODAY_SECTION_LABELS[section.id]}</Text>
                      <View style={styles.customizeRowActions}>
                        <Switch
                          value={section.enabled}
                          onValueChange={(enabled) => toggleTodaySection(section.id, enabled)}
                          trackColor={{ false: colors.borderStrong, true: colors.accent }}
                          thumbColor={colors.surface}
                          ios_backgroundColor={colors.borderStrong}
                        />
                        <View style={styles.customizeMoveButtons}>
                          {isFirst ? (
                            <View style={styles.customizeMovePlaceholder} />
                          ) : (
                            <Pressable
                              onPress={() => moveTodaySection(section.id, -1)}
                              style={styles.customizeMoveButton}
                              accessibilityRole="button"
                              accessibilityLabel={`Move ${TODAY_SECTION_LABELS[section.id]} up`}
                            >
                              <ChevronUpIcon color={colors.textPrimary} size={16} strokeWidth={2.6} />
                            </Pressable>
                          )}
                          {isLast ? (
                            <View style={styles.customizeMovePlaceholder} />
                          ) : (
                            <Pressable
                              onPress={() => moveTodaySection(section.id, 1)}
                              style={styles.customizeMoveButton}
                              accessibilityRole="button"
                              accessibilityLabel={`Move ${TODAY_SECTION_LABELS[section.id]} down`}
                            >
                              <ChevronDownIcon color={colors.textPrimary} size={16} strokeWidth={2.6} />
                            </Pressable>
                          )}
                        </View>
                      </View>
                    </View>
                  );
                })}

                {!isFreeTier ? (
                  <>
                    <View style={styles.apiDivider} />
                    <Text style={[styles.customizeGroupTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                      AI summaries
                    </Text>
                    <View style={styles.customizeSectionRow}>
                      <View style={styles.customizeSectionTextWrap}>
                        <Text style={[styles.customizeSectionLabel, { fontFamily }]}>Summarize this day</Text>
                        <Text style={[styles.customizeSectionMeta, { fontFamily }]}>Today screen</Text>
                      </View>
                      <Switch
                        value={state.settings.showDaySummarySection}
                        onValueChange={setShowDaySummarySection}
                        trackColor={{ false: colors.borderStrong, true: colors.accent }}
                        thumbColor={colors.surface}
                        ios_backgroundColor={colors.borderStrong}
                      />
                    </View>
                    <View style={styles.customizeSectionRow}>
                      <View style={styles.customizeSectionTextWrap}>
                        <Text style={[styles.customizeSectionLabel, { fontFamily }]}>Summarize this week</Text>
                        <Text style={[styles.customizeSectionMeta, { fontFamily }]}>History screen</Text>
                      </View>
                      <Switch
                        value={state.settings.showWeekSummarySection}
                        onValueChange={setShowWeekSummarySection}
                        trackColor={{ false: colors.borderStrong, true: colors.accent }}
                        thumbColor={colors.surface}
                        ios_backgroundColor={colors.borderStrong}
                      />
                    </View>
                  </>
                ) : null}

                <View style={styles.apiDivider} />

                <Text style={[styles.customizeGroupTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  History screen
                </Text>
                {state.settings.historyScreenSections.map((section, index) => {
                  const isFirst = index === 0;
                  const isLast = index === state.settings.historyScreenSections.length - 1;
                  const isCalendar = section.id === HISTORY_CALENDAR_SECTION_ID;

                  return (
                    <View key={`history-section-${section.id}`} style={styles.customizeSectionRow}>
                      <View style={styles.customizeSectionTextWrap}>
                        <Text style={[styles.customizeSectionLabel, { fontFamily }]}>{HISTORY_SECTION_LABELS[section.id]}</Text>
                        {isCalendar ? (
                          <Text style={[styles.customizeSectionMeta, { fontFamily }]}>Always enabled</Text>
                        ) : null}
                      </View>
                      <View style={styles.customizeRowActions}>
                        <Switch
                          value={section.enabled}
                          onValueChange={(enabled) => toggleHistorySection(section.id, enabled)}
                          disabled={isCalendar}
                          trackColor={{ false: colors.borderStrong, true: colors.accent }}
                          thumbColor={colors.surface}
                          ios_backgroundColor={colors.borderStrong}
                        />
                        <View style={styles.customizeMoveButtons}>
                          {isFirst ? (
                            <View style={styles.customizeMovePlaceholder} />
                          ) : (
                            <Pressable
                              onPress={() => moveHistorySection(section.id, -1)}
                              style={styles.customizeMoveButton}
                              accessibilityRole="button"
                              accessibilityLabel={`Move ${HISTORY_SECTION_LABELS[section.id]} up`}
                            >
                              <ChevronUpIcon color={colors.textPrimary} size={16} strokeWidth={2.6} />
                            </Pressable>
                          )}
                          {isLast ? (
                            <View style={styles.customizeMovePlaceholder} />
                          ) : (
                            <Pressable
                              onPress={() => moveHistorySection(section.id, 1)}
                              style={styles.customizeMoveButton}
                              accessibilityRole="button"
                              accessibilityLabel={`Move ${HISTORY_SECTION_LABELS[section.id]} down`}
                            >
                              <ChevronDownIcon color={colors.textPrimary} size={16} strokeWidth={2.6} />
                            </Pressable>
                          )}
                        </View>
                      </View>
                    </View>
                  );
                })}
              </>
            ) : null}
          </View>
        </View>

        <View style={styles.sectionTitleBlock}>
          <Text style={[styles.sectionTitle, styles.sectionTitleOutside, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
            Account
          </Text>
          <View style={[styles.sectionCard, styles.sectionCardBoxed]}>
            <Text style={[styles.toggleLabel, { fontFamily }]}>Signed in as</Text>
            <Text style={[styles.toggleDescription, { fontFamily }]}>{signedInEmail ?? 'Unknown account'}</Text>

            <View style={styles.apiDivider} />

            <Text style={[styles.toggleLabel, { fontFamily }]}>AI access</Text>
            <Text style={[styles.toggleDescription, { fontFamily }]}>
              AI is available inside the app without extra account connections.
            </Text>

            <View style={styles.apiDivider} />

            <Text style={[styles.toggleLabel, { fontFamily }]}>Subscription status</Text>
            <Text style={[styles.toggleDescription, { fontFamily }]}>{subscriptionStatusText}</Text>
            {PLAN_TIER_PREVIEW_OVERRIDE ? (
              <Text style={[styles.toggleDescription, { fontFamily }]}>
                {`Using EXPO_PUBLIC_PLAN_TIER_PREVIEW=${PLAN_TIER_PREVIEW_OVERRIDE}. Remove it and restart to use real billing status.`}
              </Text>
            ) : null}

            <View style={styles.apiDivider} />

            <View style={styles.toggleRow}>
              <View style={styles.toggleLabelWrap}>
                <Text style={[styles.toggleLabel, { fontFamily }]}>Cloud backup</Text>
                <Text style={[styles.toggleDescription, { fontFamily }]}>
                  {state.settings.cloudSyncEnabled
                    ? 'Cloud backup is enabled for this account.'
                    : 'Keep your system backed up across devices.'}
                </Text>
              </View>
              <Switch
                value={state.settings.cloudSyncEnabled}
                onValueChange={handleCloudSyncToggle}
                trackColor={{ false: colors.borderStrong, true: colors.accent }}
                thumbColor={colors.surface}
              />
            </View>

            <View style={styles.apiDivider} />

            <Text style={[styles.toggleLabel, { fontFamily }]}>Legal and support</Text>
            <Text style={[styles.toggleDescription, { fontFamily }]}>
              Review policy pages and support contacts used for store compliance.
            </Text>
            <Pressable
              onPress={() => {
                openLegalDocument('privacy');
              }}
              style={styles.secondaryAction}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>Open privacy policy</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                openLegalDocument('terms');
              }}
              style={styles.secondaryAction}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>Open terms</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                openLegalDocument('support');
              }}
              style={styles.secondaryAction}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>Open support options</Text>
            </Pressable>

            {canChangePassword ? (
              <>
                <Pressable
                  onPress={() => setIsPasswordEditorOpen((current) => !current)}
                  style={styles.secondaryAction}
                  disabled={passwordBusy || authBusy}
                >
                  <Text style={[styles.secondaryActionText, { fontFamily }]}>
                    {isPasswordEditorOpen ? 'Cancel password change' : 'Change password'}
                  </Text>
                </Pressable>

                {isPasswordEditorOpen ? (
                  <View style={styles.passwordFormWrap}>
                    <TextInput
                      value={nextPassword}
                      onChangeText={setNextPassword}
                      secureTextEntry
                      editable={!passwordBusy}
                      autoCapitalize="none"
                      autoCorrect={false}
                      maxLength={AUTH_PASSWORD_MAX_LENGTH}
                      placeholder="New password (min 8 chars)"
                      placeholderTextColor={colors.textSecondary}
                      style={[styles.authInput, { fontFamily }]}
                    />
                    <TextInput
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      secureTextEntry
                      editable={!passwordBusy}
                      autoCapitalize="none"
                      autoCorrect={false}
                      maxLength={AUTH_PASSWORD_MAX_LENGTH}
                      placeholder="Confirm new password"
                      placeholderTextColor={colors.textSecondary}
                      style={[styles.authInput, { fontFamily }]}
                    />
                    <Pressable onPress={() => void handlePasswordUpdate()} style={styles.primaryAction} disabled={passwordBusy}>
                      <Text style={[styles.primaryActionText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                        {passwordBusy ? 'Saving...' : 'Save password'}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </>
            ) : null}

            <Pressable onPress={handleDeleteAccount} style={styles.dangerAction} disabled={authBusy}>
              <Text style={[styles.dangerActionText, { fontFamily }]}>Delete account permanently</Text>
            </Pressable>

            <Pressable onPress={() => void handleSignOut()} style={styles.dangerAction} disabled={authBusy}>
              <Text style={[styles.dangerActionText, { fontFamily }]}>{authBusy ? 'Signing out...' : 'Log out'}</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.sectionTitleBlock}>
          <Text style={[styles.sectionTitle, styles.sectionTitleOutside, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
            Testing
          </Text>
          <View style={[styles.sectionCard, styles.sectionCardBoxed]}>
            <Text style={[styles.toggleLabel, { fontFamily }]}>Developer tier override</Text>
            <Text style={[styles.toggleDescription, { fontFamily }]}>
              {`Current effective tier: ${state.monetization.planTier.toUpperCase()}.`}
            </Text>
            <Text style={[styles.toggleDescription, { fontFamily }]}>
              {developerPlanTierOverride
                ? `Developer override is forcing ${developerPlanTierOverride.toUpperCase()}.`
                : 'No developer override. Tier follows billing status.'}
            </Text>
            {PLAN_TIER_PREVIEW_OVERRIDE ? (
              <Text style={[styles.toggleDescription, { fontFamily }]}>
                {`EXPO_PUBLIC_PLAN_TIER_PREVIEW=${PLAN_TIER_PREVIEW_OVERRIDE} is set. Developer override takes priority.`}
              </Text>
            ) : null}

            <View style={styles.inlineActions}>
              <Pressable onPress={handleSetDeveloperProMode} style={styles.primaryAction}>
                <Text style={[styles.primaryActionText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Set Pro mode</Text>
              </Pressable>
              <Pressable onPress={handleSetDeveloperFreeMode} style={styles.secondaryAction}>
                <Text style={[styles.secondaryActionText, { fontFamily }]}>Set Free mode</Text>
              </Pressable>
            </View>
            <Pressable onPress={handleUseBillingPlanTier} style={styles.secondaryAction}>
              <Text style={[styles.secondaryActionText, { fontFamily }]}>Use billing tier</Text>
            </Pressable>

            <View style={styles.apiDivider} />

            <Text style={[styles.toggleDescription, { fontFamily }]}>Re-run onboarding flow from the beginning.</Text>
            <Pressable
              onPress={() => void handleRestartOnboardingForTesting()}
              style={styles.secondaryAction}
              disabled={onboardingResetBusy}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>
                {onboardingResetBusy ? 'Starting onboarding...' : 'Start onboarding flow'}
              </Text>
            </Pressable>

            <View style={styles.apiDivider} />

            <Text style={[styles.toggleDescription, { fontFamily }]}>
              Restart the post-onboarding tutorial checklist and coach marks.
            </Text>
            <Pressable
              onPress={() => void handleRestartTutorialForTesting()}
              style={styles.secondaryAction}
              disabled={tutorialResetBusy}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>
                {tutorialResetBusy ? 'Starting tutorial...' : 'Start tutorial'}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.sectionTitleBlock}>
          <Text style={[styles.sectionTitle, styles.sectionTitleOutside, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
            Notifications
          </Text>
          <View style={[styles.sectionCard, styles.sectionCardBoxed]}>
            <Text style={[styles.toggleDescription, { fontFamily }]}>
              {state.settings.notificationsEnabled ? 'Notifications are enabled.' : 'Notifications are currently disabled.'}
            </Text>
            <Pressable
              onPress={() => void handleEnableNotifications()}
              style={styles.secondaryAction}
              disabled={notificationPermissionBusy}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>
                {notificationPermissionBusy ? 'Checking permission...' : 'Enable notifications'}
              </Text>
            </Pressable>
            <View style={styles.apiDivider} />
            <Text style={[styles.toggleDescription, { fontFamily }]}>
              Send a test reminder for the first one-time task in your list.
            </Text>
            <Pressable
              onPress={() => void handleSendTaskNotificationTest()}
              style={styles.secondaryAction}
              disabled={notificationPermissionBusy}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>
                {notificationPermissionBusy ? 'Sending test notification...' : 'Send test task notification'}
              </Text>
            </Pressable>
            <View style={styles.compactActionRow}>
              <Pressable onPress={handlePreviewTaskNotificationAction} style={styles.compactActionButton}>
                <Text style={[styles.compactActionButtonText, { fontFamily }]}>Preview quick-complete screen</Text>
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.sectionTitleBlock}>
          <Text style={[styles.sectionTitle, styles.sectionTitleOutside, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
            Daily check-in times
          </Text>
          <TutorialAnchor id="settings-daily-checkin-section">
            <View
              style={[styles.sectionCard, styles.sectionCardBoxed]}
              onLayout={(event) => {
                const nextY = event.nativeEvent.layout.y;
                setDailyCheckinSectionY((previous) => (previous !== null && Math.abs(previous - nextY) < 1 ? previous : nextY));
              }}
            >

          {timeDrafts.map((draft, index) => (
            <View key={`time-${index}`} style={styles.timeRow}>
              <TextInput
                value={draft.hour}
                onChangeText={(value) => updateTimeDraft(index, { hour: value })}
                keyboardType="number-pad"
                maxLength={2}
                style={[styles.timeInput, { fontFamily }]}
                placeholder="HH"
                placeholderTextColor={colors.textSecondary}
              />
              <Text style={[styles.timeSeparator, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>:</Text>
              <TextInput
                value={draft.minute}
                onChangeText={(value) => updateTimeDraft(index, { minute: value })}
                keyboardType="number-pad"
                maxLength={2}
                style={[styles.timeInput, { fontFamily }]}
                placeholder="MM"
                placeholderTextColor={colors.textSecondary}
              />

              <Pressable
                onPress={() => confirmDeleteReminder(index)}
                style={styles.removeTimeButton}
              >
                <Text style={[styles.removeTimeButtonText, { fontFamily }]}>Remove</Text>
              </Pressable>
            </View>
          ))}

          {showSmartReminderLockCard ? (
            <>
              <Pressable
                onPress={() => {
                  trackEvent('locked_surface_tapped', {
                    surface_id: 'settings_smart_reminders_lock_card',
                    feature_key: 'smart_reminders',
                    screen: 'settings_checkin_times',
                  });
                  promptUpgradeForFeature('smart_reminders', 'settings_checkin_times');
                }}
                style={styles.lockedFeatureCard}
                accessibilityRole="button"
                accessibilityLabel="Advanced reminders are locked. Upgrade to Pro."
              >
                <View style={styles.lockedFeaturePill}>
                  <LockClosedIcon color={colors.textSecondary} size={11} strokeWidth={2.6} />
                  <Text style={[styles.lockedFeaturePillText, { fontFamily }]}>Feature locked</Text>
                </View>
                <Text style={[styles.lockedFeatureTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  Advanced reminders are locked.
                </Text>
                <Text style={[styles.lockedFeatureBody, { fontFamily }]}>
                  Run reminder sequences and overdue escalation so tasks do not drift.
                </Text>
                <Text style={[styles.lockedFeatureCta, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  Upgrade to Pro
                </Text>
              </Pressable>
              <Text style={[styles.toggleDescription, { fontFamily }]}>
                Free sends one reminder per check-in time.
              </Text>
            </>
          ) : (
            <>
              <View style={styles.reminderConfigRow}>
                <TutorialAnchor id="settings-reminder-count-input">
                  <View style={styles.reminderConfigField}>
                  <Text style={[styles.toggleDescription, { fontFamily }]}>Reminders per check-in</Text>
                  <TextInput
                    value={dailyReminderCountDraft}
                    onChangeText={(value) => {
                      const normalized = value.replace(/[^0-9]/g, '').slice(0, 2);
                      setDailyReminderCountDraft(normalized);
                      tutorial.recordStepAction('daily_reminders_count', {
                        reminderCount: sanitizeNumber(normalized, MAX_DAILY_CHECKIN_REMINDER_COUNT),
                      });
                    }}
                    keyboardType="number-pad"
                    maxLength={2}
                    style={[styles.timeInput, styles.reminderConfigInput, { fontFamily }]}
                    placeholder="6"
                    placeholderTextColor={colors.textSecondary}
                  />
                  </View>
                </TutorialAnchor>
                <TutorialAnchor id="settings-reminder-interval-input">
                  <View style={styles.reminderConfigField}>
                  <Text style={[styles.toggleDescription, { fontFamily }]}>Frequency (minutes)</Text>
                  <TextInput
                    value={dailyReminderIntervalDraft}
                    onChangeText={(value) => {
                      const normalized = value.replace(/[^0-9]/g, '').slice(0, 3);
                      setDailyReminderIntervalDraft(normalized);
                      tutorial.recordStepAction('daily_reminders_interval', {
                        reminderIntervalMinutes: sanitizeNumber(normalized, MAX_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES),
                      });
                    }}
                    keyboardType="number-pad"
                    maxLength={3}
                    style={[styles.timeInput, styles.reminderConfigInput, { fontFamily }]}
                    placeholder="10"
                    placeholderTextColor={colors.textSecondary}
                  />
                  </View>
                </TutorialAnchor>
              </View>
              <Text style={[styles.toggleDescription, { fontFamily }]}>
                {`Each daily check-in time sends ${sanitizeNumber(dailyReminderCountDraft, MAX_DAILY_CHECKIN_REMINDER_COUNT)} reminders every ${sanitizeNumber(dailyReminderIntervalDraft, MAX_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES)} minutes.`}
              </Text>
            </>
          )}
          {checkinTimesError ? (
            <Text style={[styles.limitErrorText, { fontFamily }]}>{checkinTimesError}</Text>
          ) : null}

          <View style={styles.inlineActions}>
            <Pressable onPress={handleAddCheckinTime} style={styles.secondaryAction}>
              <Text style={[styles.secondaryActionText, { fontFamily }]}>Add time</Text>
            </Pressable>
            <TutorialAnchor id="settings-save-schedule" style={styles.inlineActionAnchor}>
              <Pressable
                onPress={() => {
                  tutorial.recordStepAction('daily_reminders_save');
                  saveCheckinTimes();
                }}
                style={styles.primaryAction}
              >
                <Text style={[styles.primaryActionText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  Save
                </Text>
              </Pressable>
            </TutorialAnchor>
          </View>
            </View>
          </TutorialAnchor>
        </View>

        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Daily tasks</Text>
            <Pressable onPress={() => setModalState({ mode: 'create-daily' })} style={styles.primaryActionInline}>
              <Text style={[styles.primaryActionText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Add daily</Text>
            </Pressable>
          </View>
          {state.dailyTasks.map((task) =>
            renderTaskRow(
              task,
              () => setModalState({ mode: 'edit-daily', taskId: task.id })
            )
          )}
        </View>

      </ScrollView>

      <DeleteConfirmationModal
        visible={pendingReminderDeleteIndex !== null}
        title="Delete reminder time?"
        message={`"${pendingReminderDeleteLabel}" will be removed.`}
        fontFamily={fontFamily}
        onCancel={closeReminderDeleteConfirmation}
        onConfirm={confirmReminderDeleteFromModal}
      />

      <FieldEditorModal
        visible={modalState !== null && !!taskDraft}
        title={
          modalState?.mode === 'create-daily'
            ? 'Add daily task'
            : 'Edit daily task'
        }
        mode="task"
        fontFamily={fontFamily}
        taskValue={taskDraft}
        smartRemindersLocked={isSmartRemindersLocked}
        onPressSmartRemindersUpgrade={() => promptUpgradeForFeature('smart_reminders', 'settings_daily_task_editor')}
        onSaveTask={onSaveTask}
        onClose={() => setModalState(null)}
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
    },
    headerRow: {
      marginTop: spacing.sm,
      marginBottom: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
    },
    backButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerSpacer: {
      width: 36,
      height: 36,
    },
    header: {
      flex: 1,
      fontSize: 40,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    sectionCard: {
      marginBottom: spacing.lg,
    },
    sectionTitleBlock: {
      marginBottom: 0,
    },
    sectionCardBoxed: {
      backgroundColor: colors.surface,
      borderRadius: radii.card,
      borderWidth: 1.2,
      borderColor: colors.border,
      padding: spacing.md,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.sm,
      gap: spacing.sm,
    },
    sectionTitle: {
      fontSize: 18,
      color: colors.textPrimary,
    },
    sectionTitleOutside: {
      marginBottom: spacing.xs,
    },
    toggleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 4,
    },
    toggleRowDisabled: {
      opacity: 0.55,
    },
    customizeToggleButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    customizeGroupTitle: {
      color: colors.textPrimary,
      fontSize: 14,
      marginBottom: spacing.xs,
    },
    customizeSectionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingVertical: 6,
    },
    customizeSectionTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    customizeSectionLabel: {
      color: colors.textPrimary,
      fontSize: 14,
      flexShrink: 1,
    },
    customizeSectionMeta: {
      marginTop: 2,
      color: colors.textSecondary,
      fontSize: 11,
    },
    customizeRowActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    customizeMoveButtons: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    customizeMoveButton: {
      width: 30,
      height: 30,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    customizeMovePlaceholder: {
      width: 30,
      height: 30,
    },
    toggleLabelWrap: {
      flex: 1,
    },
    toggleLabel: {
      color: colors.textPrimary,
      fontSize: 15,
    },
    toggleDescription: {
      marginTop: 2,
      color: colors.textSecondary,
      fontSize: 12,
    },
    apiDivider: {
      marginVertical: spacing.sm,
      height: 1,
      backgroundColor: colors.border,
    },
    authInput: {
      marginTop: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.input,
      backgroundColor: colors.surfaceSoft,
      color: colors.textPrimary,
      fontSize: 14,
      paddingHorizontal: spacing.sm,
      paddingVertical: 10,
    },
    dangerAction: {
      marginTop: spacing.sm,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
      paddingVertical: spacing.sm,
      alignItems: 'center',
    },
    dangerActionText: {
      color: colors.danger,
      fontSize: 14,
    },
    passwordFormWrap: {
      marginTop: spacing.sm,
      gap: spacing.sm,
    },
    timeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'center',
      marginBottom: spacing.sm,
    },
    reminderConfigRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: spacing.sm,
      marginBottom: spacing.xs,
    },
    reminderConfigField: {
      flex: 1,
      gap: 4,
      maxWidth: 150,
    },
    lockedFeatureCard: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.input,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      gap: 4,
      marginBottom: spacing.xs,
    },
    lockedFeaturePill: {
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
    lockedFeaturePillText: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    lockedFeatureTitle: {
      color: colors.textPrimary,
      fontSize: 13,
    },
    lockedFeatureBody: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 16,
    },
    lockedFeatureCta: {
      color: colors.accent,
      fontSize: 12,
      marginTop: 2,
    },
    timeInput: {
      width: 54,
      backgroundColor: colors.surfaceSoft,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      textAlign: 'center',
      color: colors.textPrimary,
      fontSize: 16,
      paddingVertical: 8,
    },
    reminderConfigInput: {
      width: '100%',
      fontSize: 15,
      paddingVertical: 6,
    },
    timeSeparator: {
      marginHorizontal: 8,
      color: colors.textPrimary,
      fontSize: 20,
    },
    removeTimeButton: {
      marginLeft: spacing.md,
      backgroundColor: colors.dangerSoft,
      borderRadius: radii.input,
      paddingHorizontal: spacing.sm,
      paddingVertical: 8,
    },
    removeTimeButtonText: {
      color: colors.danger,
      fontSize: 13,
    },
    taskRow: {
      borderWidth: 1.2,
      borderColor: colors.border,
      borderRadius: radii.input,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      marginTop: spacing.sm,
      backgroundColor: colors.surface,
    },
    taskRowCompactTop: {
      marginTop: 0,
    },
    taskRowTextWrap: {
      marginBottom: spacing.xs,
    },
    taskRowTitle: {
      color: colors.textPrimary,
      fontSize: 15,
    },
    taskRowMeta: {
      color: colors.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    taskRowActions: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    taskActionButton: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.input,
      backgroundColor: colors.surfaceSoft,
    },
    taskActionButtonText: {
      color: colors.textPrimary,
      fontSize: 12,
    },
    inlineActions: {
      marginTop: spacing.sm,
      flexDirection: 'row',
      gap: spacing.sm,
    },
    inlineActionAnchor: {
      flex: 1,
    },
    secondaryAction: {
      flex: 1,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: spacing.sm,
      alignItems: 'center',
    },
    secondaryActionText: {
      color: colors.textPrimary,
      fontSize: 14,
    },
    compactActionRow: {
      marginTop: spacing.sm,
      alignItems: 'flex-start',
    },
    compactActionButton: {
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    compactActionButtonText: {
      color: colors.textSecondary,
      fontSize: 12,
    },
    primaryActionInline: {
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      paddingVertical: 8,
      paddingHorizontal: spacing.sm,
      alignItems: 'center',
    },
    primaryAction: {
      flex: 1,
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      paddingVertical: spacing.sm,
      alignItems: 'center',
    },
    primaryActionText: {
      color: colors.textOnAccent,
      fontSize: 14,
    },
    limitErrorText: {
      marginTop: spacing.xs,
      color: colors.danger,
      fontSize: 12,
      lineHeight: 16,
    },
  });
}
