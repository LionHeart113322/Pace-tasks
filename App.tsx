import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState as NativeAppState,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';
import { useNavigationContainerRef } from '@react-navigation/native';
import type { Session } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
import { Nunito_500Medium, Nunito_600SemiBold, Nunito_700Bold, useFonts } from '@expo-google-fonts/nunito';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BillingProvider, useBilling } from './src/billing';
import { EarlyPaywallModal } from './src/components/EarlyPaywallModal';
import { InlinePaywallBanner } from './src/components/InlinePaywallBanner';
import { AppNavigator } from './src/navigation/AppNavigator';
import type { RootStackParamList } from './src/navigation/types';
import { ActivationOnboardingScreen } from './src/screens/ActivationOnboardingScreen';
import { AuthOnboardingScreen } from './src/screens/AuthOnboardingScreen';
import { trackEvent } from './src/services/analytics';
import { getPaywallCopy, getTotalCompletedTaskCount, refreshPaywallPromptForDate, refreshUsageCountersForDate, type PaywallSource } from './src/services/monetization';
import { playNotificationSoundFromUri } from './src/services/notificationSound';
import {
  addNotificationReceivedListener,
  addNotificationResponseReceivedListener,
  buildDailyBurst,
  buildDailyBurstId,
  cancelAllScheduledReminders,
  clearLastNotificationResponse,
  configureNotificationChannel,
  getLastNotificationResponseData,
  getNotificationResponseData,
  hasNotificationPermission,
  isNotificationsSupported,
  isDailyBurstActiveNow,
  requestNotificationPermissions,
  scheduleDailyReminderBurstNotifications,
  scheduleImportantOverdueReminders,
  scheduleMidnightAutofailWarning,
  scheduleTaskDueReminders,
  setForegroundNotificationSoundMode,
} from './src/services/notifications';
import {
  loadOnboardingState,
  markOnboardingCompleted,
  resetOnboardingForTesting,
  type OnboardingState,
  type PersonalizationAnswers,
} from './src/services/onboardingState';
import {
  completeOAuthSignInFromUrl,
  getSupabaseSession,
  isSupabaseConfigured,
  onSupabaseAuthStateChange,
} from './src/services/supabase';
import {
  AppStoreProvider,
  getOneTimeTasksForDateFromState,
  getResolvedDailyTasksForDateFromState,
  type InlinePaywallPrompt,
  useAppStore,
} from './src/store/AppStore';
import { darkColors, lightColors, useAppTheme } from './src/theme/theme';
import { createDefaultTutorialState, saveTutorialState } from './src/tutorial/postOnboarding/storage';
import type { AppState, DailyReminderBurst, DayLog, PlanTier, ProFeatureKey, TaskType } from './src/types/models';
import { addDays, parseDateISO, sortCheckinTimes, toDateISO } from './src/utils/date';

const TASK_REMINDER_HORIZON_DAYS = 7;
const DAILY_CHECKIN_REMINDER_DAYS = 2;

function buildDateRange(startDateISO: string, days: number): string[] {
  const startDate = parseDateISO(startDateISO);
  return Array.from({ length: days }, (_, index) => toDateISO(addDays(startDate, index)));
}

function areDailyBurstsEqual(left: DailyReminderBurst[], right: DailyReminderBurst[]): boolean {
  return (
    left.length === right.length &&
    left.every((burst, index) => {
      const other = right[index];
      return (
        burst.id === other.id &&
        burst.completedAt === other.completedAt &&
        burst.baseTime.hour === other.baseTime.hour &&
        burst.baseTime.minute === other.baseTime.minute
      );
    })
  );
}

function reconcileDailyBurstsForDate(
  dateISO: string,
  checkinTimes: AppState['settings']['checkinTimes'],
  existing: DailyReminderBurst[]
): DailyReminderBurst[] {
  const existingById = new Map(existing.map((burst) => [burst.id, burst]));
  const sortedTimes = sortCheckinTimes(checkinTimes);

  return sortedTimes.map((time) => {
    const burstId = buildDailyBurstId(dateISO, time);
    const completedAt = existingById.get(burstId)?.completedAt;
    return buildDailyBurst(dateISO, time, completedAt);
  });
}

function isDayFullyCheckedIn(currentState: AppState, dateISO: string): boolean {
  const dailyTasks = getResolvedDailyTasksForDateFromState(currentState, dateISO);
  const oneTimeTasks = getOneTimeTasksForDateFromState(currentState, dateISO);

  if (dailyTasks.length === 0 && oneTimeTasks.length === 0) {
    return false;
  }

  const log = currentState.logsByDate[dateISO];
  const allDailyDone = dailyTasks.every((task) => (log?.dailyTaskStates[task.id] ?? 'default') !== 'default');
  const allOneTimeDone = oneTimeTasks.every((task) => (log?.oneTimeTaskStates[task.id] ?? 'default') !== 'default');

  return allDailyDone && allOneTimeDone;
}

function hasMeaningfulLogSignal(log: DayLog | undefined): boolean {
  return Boolean(
    log &&
      (Object.values(log.dailyTaskStates).some((stateValue) => stateValue !== 'default') ||
        Object.values(log.oneTimeTaskStates).some((stateValue) => stateValue !== 'default') ||
        log.dayHighlight ||
        log.dayWentPoorly)
  );
}

function didLogMeaningfullyChange(previous: DayLog | undefined, next: DayLog | undefined): boolean {
  if (!next) {
    return false;
  }

  if (!previous) {
    return hasMeaningfulLogSignal(next);
  }

  const allDailyTaskIds = new Set<string>([
    ...Object.keys(previous.dailyTaskStates),
    ...Object.keys(next.dailyTaskStates),
  ]);
  for (const taskId of allDailyTaskIds) {
    const before = previous.dailyTaskStates[taskId] ?? 'default';
    const after = next.dailyTaskStates[taskId] ?? 'default';
    if (before !== after) {
      return true;
    }
  }

  const allOneTimeTaskIds = new Set<string>([
    ...Object.keys(previous.oneTimeTaskStates),
    ...Object.keys(next.oneTimeTaskStates),
  ]);
  for (const taskId of allOneTimeTaskIds) {
    const before = previous.oneTimeTaskStates[taskId] ?? 'default';
    const after = next.oneTimeTaskStates[taskId] ?? 'default';
    if (before !== after) {
      return true;
    }
  }

  if ((previous.dayHighlight ?? '') !== (next.dayHighlight ?? '')) {
    return true;
  }
  if ((previous.dayWentPoorly ?? '') !== (next.dayWentPoorly ?? '')) {
    return true;
  }

  return false;
}

function resolvePlanTierFromBillingStatus(status: 'inactive' | 'trial' | 'paid'): PlanTier {
  return status === 'paid' ? 'pro' : status === 'trial' ? 'trial' : 'free';
}

function toOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toOptionalTaskType(value: unknown): TaskType | undefined {
  return value === 'daily' || value === 'one-time' ? value : undefined;
}

function parseNotificationTaskActionParams(
  data: Record<string, unknown>
): RootStackParamList['NotificationTaskAction'] | undefined {
  const type = toOptionalString(data.type);
  if (type !== 'due-reminder' && type !== 'overdue-important' && type !== 'due-reminder-test') {
    return undefined;
  }

  const taskId = toOptionalString(data.taskId);
  const dateISO = toOptionalString(data.dateISO);
  if (!taskId || !dateISO) {
    return undefined;
  }

  return {
    taskId,
    dateISO,
    taskType: toOptionalTaskType(data.taskType),
    taskTitle: toOptionalString(data.taskTitle),
  };
}

function AppShell() {
  const {
    state,
    isHydrated,
    queuedPaywallPrompt,
    inlinePaywallPrompt,
    applyMidnightAutofail,
    setDailyReminderBurstsForDate,
    setNotificationsEnabled,
    setPlanTier,
    syncMonetizationDate,
    canShowFullScreenPaywall,
    canShowInlinePaywall,
    markFullScreenPaywallShown,
    markInlinePaywallShown,
    markPaywallDismissed,
    setValueMomentShown,
    setFallbackShown,
    resetPaywallSessionState,
    clearQueuedPaywallPrompt,
    showInlinePaywallPrompt,
    dismissInlinePaywallPrompt,
  } = useAppStore();
  const { syncBillingIdentity, purchasePlan, snapshot } = useBilling();
  const { colors, themeMode } = useAppTheme();
  const notificationsSupported = isNotificationsSupported();
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const stateRef = useRef(state);
  const isSyncingRef = useRef(false);
  const syncQueuedRef = useRef(false);
  const hasNotificationPermissionRef = useRef(false);
  const customSoundUriRef = useRef<string | undefined>(undefined);
  const pendingNotificationTaskActionRef = useRef<RootStackParamList['NotificationTaskAction'] | null>(null);
  const previousLogsByDateRef = useRef(state.logsByDate);
  const previousPlanTierRef = useRef<PlanTier>(state.monetization.planTier);
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [isAuthHydrated, setIsAuthHydrated] = useState(false);
  const [onboardingState, setOnboardingState] = useState<OnboardingState | null>(null);
  const [isOnboardingHydrated, setIsOnboardingHydrated] = useState(false);
  const [activePaywallSource, setActivePaywallSource] = useState<PaywallSource | null>(null);
  const [activePaywallFeatureKey, setActivePaywallFeatureKey] = useState<ProFeatureKey | undefined>(undefined);
  const [isTrialPurchaseBusy, setIsTrialPurchaseBusy] = useState(false);
  const [tutorialResetToken, setTutorialResetToken] = useState(0);
  const accountServiceConfigured = isSupabaseConfigured();
  const isOnboardingComplete = Boolean(onboardingState?.completedAtISO);
  const isPaywallVisible = activePaywallSource !== null;
  const authUserId = authSession?.user.id ?? null;
  const authUserEmail = authSession?.user.email ?? null;

  useEffect(() => {
    let isMounted = true;

    void (async () => {
      const loaded = await loadOnboardingState();
      if (!isMounted) {
        return;
      }
      setOnboardingState(loaded);
      setIsOnboardingHydrated(true);
      trackEvent('onboarding_state_loaded', {
        variant: loaded.onboardingVariant,
        has_completed_onboarding: Boolean(loaded.completedAtISO),
      });
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  const completeOnboarding = useCallback(async (answers?: PersonalizationAnswers) => {
    const next = await markOnboardingCompleted(answers);
    setOnboardingState(next);
    trackEvent('onboarding_marked_complete', {
      variant: next.onboardingVariant,
      has_personalization: Boolean(answers),
    });
  }, []);

  const openNotificationTaskAction = useCallback(
    (params: RootStackParamList['NotificationTaskAction']): boolean => {
      if (!authSession || !navigationRef.isReady()) {
        return false;
      }
      navigationRef.navigate('NotificationTaskAction', params);
      return true;
    },
    [authSession, navigationRef]
  );

  const flushPendingNotificationTaskAction = useCallback(() => {
    const pending = pendingNotificationTaskActionRef.current;
    if (!pending) {
      return;
    }

    if (openNotificationTaskAction(pending)) {
      pendingNotificationTaskActionRef.current = null;
    }
  }, [openNotificationTaskAction]);

  const showFullScreenPaywall = useCallback(
    (source: PaywallSource, featureKey?: ProFeatureKey) => {
      const nowISO = new Date().toISOString();
      setActivePaywallSource(source);
      setActivePaywallFeatureKey(featureKey);
      markFullScreenPaywallShown(nowISO);
      trackEvent('paywall_viewed', {
        source,
        surface: 'fullscreen',
        feature_key: featureKey,
      });
    },
    [markFullScreenPaywallShown]
  );

  const closePaywall = useCallback(
    (action: 'start_trial' | 'keep_free' | 'close') => {
      const source = activePaywallSource ?? 'limit';
      trackEvent('paywall_action', {
        source,
        surface: 'fullscreen',
        action,
        feature_key: activePaywallFeatureKey,
      });
      if (action !== 'start_trial') {
        markPaywallDismissed();
      }
      setActivePaywallSource(null);
      setActivePaywallFeatureKey(undefined);
    },
    [activePaywallFeatureKey, activePaywallSource, markPaywallDismissed]
  );

  const startTrialFromPaywall = useCallback(async () => {
    if (isTrialPurchaseBusy) {
      return;
    }

    setIsTrialPurchaseBusy(true);
    try {
      await purchasePlan('monthly');
      closePaywall('start_trial');
    } catch (error) {
      const message = error instanceof Error && error.message.trim().length > 0 ? error.message : 'Purchase failed.';
      Alert.alert('Could not start trial', message);
    } finally {
      setIsTrialPurchaseBusy(false);
    }
  }, [closePaywall, isTrialPurchaseBusy, purchasePlan]);

  const restartOnboardingFromSettings = useCallback(async () => {
    const next = await resetOnboardingForTesting();
    setOnboardingState(next);
    setActivePaywallSource(null);
    setActivePaywallFeatureKey(undefined);
    dismissInlinePaywallPrompt();
    trackEvent('onboarding_reset_for_testing', {
      source: 'settings',
    });
  }, [dismissInlinePaywallPrompt]);

  const restartTutorialFromSettings = useCallback(async () => {
    const completedAtISO = onboardingState?.completedAtISO ?? new Date().toISOString();
    const nextTutorialState = createDefaultTutorialState(completedAtISO);
    await saveTutorialState(nextTutorialState);
    setTutorialResetToken((previous) => previous + 1);
    trackEvent('tutorial_reset_for_testing', {
      source: 'settings',
    });
  }, [onboardingState?.completedAtISO]);

  useEffect(() => {
    if (!accountServiceConfigured) {
      setAuthSession(null);
      setIsAuthHydrated(true);
      return;
    }

    let isMounted = true;

    void (async () => {
      try {
        const session = await getSupabaseSession();
        if (isMounted) {
          setAuthSession(session);
          setIsAuthHydrated(true);
        }
      } catch {
        if (isMounted) {
          setAuthSession(null);
          setIsAuthHydrated(true);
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
  }, [accountServiceConfigured]);

  useEffect(() => {
    if (!accountServiceConfigured) {
      return;
    }

    let isMounted = true;

    const hydrateFromOAuthRedirect = async (url: string | null) => {
      if (!isMounted || !url) {
        return;
      }

      try {
        const handled = await completeOAuthSignInFromUrl(url);
        if (!handled || !isMounted) {
          return;
        }

        const session = await getSupabaseSession();
        if (isMounted) {
          setAuthSession(session);
        }
      } catch {
        if (isMounted) {
          setAuthSession(null);
        }
      }
    };

    void (async () => {
      const initialUrl =
        Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : await Linking.getInitialURL();
      await hydrateFromOAuthRedirect(initialUrl);
    })();

    const linkingSubscription =
      Platform.OS === 'web'
        ? null
        : Linking.addEventListener('url', ({ url }) => {
            void hydrateFromOAuthRedirect(url);
          });

    return () => {
      isMounted = false;
      linkingSubscription?.remove();
    };
  }, [accountServiceConfigured]);

  useEffect(() => {
    if (!isAuthHydrated) {
      return;
    }
    void syncBillingIdentity(authUserId, authUserEmail);
  }, [authUserEmail, authUserId, isAuthHydrated, syncBillingIdentity]);

  useEffect(() => {
    const nextPlanTier = resolvePlanTierFromBillingStatus(snapshot.status);
    const previousPlanTier = previousPlanTierRef.current;
    if (previousPlanTier !== nextPlanTier) {
      trackEvent('pro_unlock_state_changed', {
        from_tier: previousPlanTier,
        to_tier: nextPlanTier,
      });
      previousPlanTierRef.current = nextPlanTier;
    }

    setPlanTier(nextPlanTier);

    if (nextPlanTier !== 'free') {
      dismissInlinePaywallPrompt();
      setActivePaywallSource(null);
      setActivePaywallFeatureKey(undefined);
    }

  }, [
    dismissInlinePaywallPrompt,
    setPlanTier,
    snapshot.status,
  ]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }
    syncMonetizationDate();
    resetPaywallSessionState();
  }, [isHydrated, resetPaywallSessionState, syncMonetizationDate]);

  useEffect(() => {
    if (!isHydrated || !notificationsSupported) {
      return;
    }

    let isMounted = true;

    void (async () => {
      const granted = await requestNotificationPermissions();
      if (!isMounted) {
        return;
      }

      hasNotificationPermissionRef.current = granted;
      setNotificationsEnabled(granted);
    })();

    return () => {
      isMounted = false;
    };
  }, [isHydrated, notificationsSupported, setNotificationsEnabled]);

  useEffect(() => {
    const hasCustomSound =
      state.settings.notificationSoundMode === 'custom' &&
      typeof state.settings.customNotificationSoundUri === 'string' &&
      state.settings.customNotificationSoundUri.length > 0;
    customSoundUriRef.current = hasCustomSound ? state.settings.customNotificationSoundUri : undefined;
    setForegroundNotificationSoundMode(hasCustomSound ? 'custom' : 'system');
  }, [state.settings.customNotificationSoundUri, state.settings.notificationSoundMode]);

  const completeActiveDailyBurstsForDate = useCallback(
    (dateISO: string, now: Date = new Date()): boolean => {
      const currentState = stateRef.current;
      const isFreeTier = currentState.monetization.planTier === 'free';
      const existing = currentState.dailyReminderBurstsByDate[dateISO] ?? [];
      const activeBursts = existing.filter((burst) =>
        isDailyBurstActiveNow(burst, now, {
          reminderCount: isFreeTier ? 1 : currentState.settings.dailyCheckinReminderCount,
          reminderIntervalMinutes: currentState.settings.dailyCheckinReminderIntervalMinutes,
        })
      );
      if (activeBursts.length === 0) {
        return false;
      }

      const activeIds = new Set(activeBursts.map((burst) => burst.id));
      const completedAtISO = now.toISOString();
      const nextBursts = existing.map((burst) =>
        activeIds.has(burst.id)
          ? {
              ...burst,
              completedAt: burst.completedAt ?? completedAtISO,
            }
          : burst
      );

      if (!areDailyBurstsEqual(existing, nextBursts)) {
        setDailyReminderBurstsForDate(dateISO, nextBursts);
      }
      return true;
    },
    [setDailyReminderBurstsForDate]
  );

  const syncAllReminders = useCallback(async () => {
    if (!isHydrated || !isOnboardingComplete) {
      return;
    }

    if (isSyncingRef.current) {
      syncQueuedRef.current = true;
      return;
    }

    isSyncingRef.current = true;

    try {
      do {
        syncQueuedRef.current = false;
        const currentState = stateRef.current;

        if (!currentState.settings.notificationsEnabled || !hasNotificationPermissionRef.current) {
          await cancelAllScheduledReminders();
          continue;
        }

        await cancelAllScheduledReminders();
        const now = new Date();
        const nowISO = now.toISOString();
        const todayISO = toDateISO(now);
        const isFreeTier = currentState.monetization.planTier === 'free';
        const effectiveCheckinTimes = isFreeTier
          ? currentState.settings.checkinTimes.slice(0, 2)
          : currentState.settings.checkinTimes;
        const effectiveDailyCheckinReminderCount = isFreeTier ? 1 : currentState.settings.dailyCheckinReminderCount;

        const dailyBurstDates = buildDateRange(todayISO, DAILY_CHECKIN_REMINDER_DAYS);
        for (const dateISO of dailyBurstDates) {
          const existingBursts = currentState.dailyReminderBurstsByDate[dateISO] ?? [];
          const reconciledBursts = reconcileDailyBurstsForDate(
            dateISO,
            effectiveCheckinTimes,
            existingBursts
          );

          const burstList = isDayFullyCheckedIn(currentState, dateISO)
            ? reconciledBursts.map((burst) => ({
                ...burst,
                completedAt: burst.completedAt ?? nowISO,
              }))
            : reconciledBursts;

          if (!areDailyBurstsEqual(existingBursts, burstList)) {
            setDailyReminderBurstsForDate(dateISO, burstList);
          }

          for (const burst of burstList) {
            if (burst.completedAt) {
              continue;
            }
            await scheduleDailyReminderBurstNotifications(burst, {
              reminderCount: effectiveDailyCheckinReminderCount,
              reminderIntervalMinutes: currentState.settings.dailyCheckinReminderIntervalMinutes,
            });
          }
        }

        const taskReminderDates = buildDateRange(todayISO, TASK_REMINDER_HORIZON_DAYS);
        for (const dateISO of taskReminderDates) {
          const log = currentState.logsByDate[dateISO];

          const dailyTasks = getResolvedDailyTasksForDateFromState(currentState, dateISO);
          for (const task of dailyTasks) {
            const taskState = log?.dailyTaskStates[task.id] ?? 'default';
            if (taskState !== 'default' || !task.dueTime || !task.remindersEnabled) {
              continue;
            }

            await scheduleTaskDueReminders({
              taskId: task.id,
              taskTitle: task.title,
              taskType: 'daily',
              dateISO,
              dueTime: task.dueTime,
              reminderCount: isFreeTier ? 1 : task.reminderCount,
              reminderIntervalMinutes: task.reminderIntervalMinutes,
            });

            if (task.important && !isFreeTier) {
              await scheduleImportantOverdueReminders({
                taskId: task.id,
                taskTitle: task.title,
                taskType: 'daily',
                dateISO,
                dueTime: task.dueTime,
              });
            }
          }

          const oneTimeTasks = getOneTimeTasksForDateFromState(currentState, dateISO);
          for (const task of oneTimeTasks) {
            const taskState = log?.oneTimeTaskStates[task.id] ?? 'default';
            if (taskState !== 'default' || !task.dueTime || !task.remindersEnabled) {
              continue;
            }

            await scheduleTaskDueReminders({
              taskId: task.id,
              taskTitle: task.title,
              taskType: 'one-time',
              dateISO,
              dueTime: task.dueTime,
              reminderCount: isFreeTier ? 1 : task.reminderCount,
              reminderIntervalMinutes: task.reminderIntervalMinutes,
            });
          }
        }

        const todayLog = currentState.logsByDate[todayISO];
        const todayDailyTasks = getResolvedDailyTasksForDateFromState(currentState, todayISO);
        const todayOneTimeTasks = getOneTimeTasksForDateFromState(currentState, todayISO);
        const pendingDailyCount = todayDailyTasks.reduce(
          (count, task) => count + ((todayLog?.dailyTaskStates[task.id] ?? 'default') === 'default' ? 1 : 0),
          0
        );
        const pendingOneTimeCount = todayOneTimeTasks.reduce(
          (count, task) => count + ((todayLog?.oneTimeTaskStates[task.id] ?? 'default') === 'default' ? 1 : 0),
          0
        );
        await scheduleMidnightAutofailWarning({
          dateISO: todayISO,
          pendingCount: pendingDailyCount + pendingOneTimeCount,
        });
      } while (syncQueuedRef.current);
    } finally {
      isSyncingRef.current = false;
    }
  }, [isHydrated, isOnboardingComplete, setDailyReminderBurstsForDate]);

  useEffect(() => {
    if (!isHydrated || !isOnboardingComplete) {
      return;
    }
    applyMidnightAutofail(toDateISO(new Date()));
  }, [applyMidnightAutofail, isHydrated, isOnboardingComplete]);

  useEffect(() => {
    if (!queuedPaywallPrompt) {
      return;
    }
    const now = new Date();
    const nowISO = now.toISOString();

    if (queuedPaywallPrompt.surface === 'fullscreen') {
      if (canShowFullScreenPaywall(nowISO) && !isPaywallVisible) {
        showFullScreenPaywall(queuedPaywallPrompt.source, queuedPaywallPrompt.featureKey);
      }
      clearQueuedPaywallPrompt();
      return;
    }

    if (canShowInlinePaywall(nowISO)) {
      markInlinePaywallShown(now);
      const nextInlinePrompt: InlinePaywallPrompt = {
        source: queuedPaywallPrompt.source,
        featureKey: queuedPaywallPrompt.featureKey,
        screen: queuedPaywallPrompt.screen,
        shownAtISO: nowISO,
      };
      showInlinePaywallPrompt(nextInlinePrompt);
      trackEvent('paywall_viewed', {
        source: nextInlinePrompt.source,
        surface: 'inline',
        feature_key: nextInlinePrompt.featureKey,
      });
    }

    clearQueuedPaywallPrompt();
  }, [
    canShowFullScreenPaywall,
    canShowInlinePaywall,
    clearQueuedPaywallPrompt,
    isPaywallVisible,
    markInlinePaywallShown,
    queuedPaywallPrompt,
    showFullScreenPaywall,
    showInlinePaywallPrompt,
  ]);

  useEffect(() => {
    if (!onboardingState || !isOnboardingComplete || isPaywallVisible) {
      return;
    }
    if (state.monetization.planTier !== 'free') {
      return;
    }

    const now = new Date();
    const nowISO = now.toISOString();
    const usageCounters = refreshUsageCountersForDate(state.monetization.usageCounters, now);
    const promptState = refreshPaywallPromptForDate(state.monetization.paywallPromptState, now);
    const totalCompletedTaskCount = getTotalCompletedTaskCount(state);
    const hasMeaningfulSuccess = totalCompletedTaskCount >= 1 || usageCounters.aiResponsesUsed >= 1;

    syncMonetizationDate(now);

    if (!promptState.valueMomentShown && hasMeaningfulSuccess && canShowFullScreenPaywall(nowISO)) {
      setValueMomentShown(true);
      showFullScreenPaywall('value_moment');
      return;
    }

    if (promptState.fallbackShown) {
      return;
    }

    const installedAt = new Date(onboardingState.installedAtISO).getTime();
    if (Number.isNaN(installedAt) || now.getTime() - installedAt < 24 * 60 * 60 * 1000) {
      return;
    }

    const isActiveForFallback = totalCompletedTaskCount >= 3 || usageCounters.aiResponsesUsed >= 2;
    if (!isActiveForFallback) {
      return;
    }

    if (!canShowFullScreenPaywall(nowISO)) {
      return;
    }

    setFallbackShown(true);
    showFullScreenPaywall('fallback');
  }, [
    canShowFullScreenPaywall,
    isOnboardingComplete,
    isPaywallVisible,
    onboardingState,
    setFallbackShown,
    setValueMomentShown,
    showFullScreenPaywall,
    state,
    syncMonetizationDate,
  ]);

  useEffect(() => {
    if (!isHydrated || !isOnboardingComplete) {
      return;
    }

    const setup = async () => {
      await configureNotificationChannel();

      if (state.settings.notificationsEnabled) {
        hasNotificationPermissionRef.current = await hasNotificationPermission();
      } else {
        hasNotificationPermissionRef.current = false;
      }

      applyMidnightAutofail(toDateISO(new Date()));
      await syncAllReminders();

      const initialResponseData = await getLastNotificationResponseData();
      const initialActionParams = parseNotificationTaskActionParams(initialResponseData);
      if (initialActionParams) {
        pendingNotificationTaskActionRef.current = initialActionParams;
        await clearLastNotificationResponse();
        flushPendingNotificationTaskAction();
      }
    };

    void setup();

    if (!notificationsSupported) {
      return;
    }

    const receivedListener = addNotificationReceivedListener(() => {
      const customSoundUri = customSoundUriRef.current;
      if (!customSoundUri) {
        return;
      }

      void (async () => {
        const didPlay = await playNotificationSoundFromUri(customSoundUri);
        if (!didPlay) {
          setForegroundNotificationSoundMode('system');
        }
      })();
    });

    const responseListener = addNotificationResponseReceivedListener((response) => {
      const data = getNotificationResponseData(response);
      const actionParams = parseNotificationTaskActionParams(data);
      if (actionParams) {
        pendingNotificationTaskActionRef.current = actionParams;
        void clearLastNotificationResponse();
        flushPendingNotificationTaskAction();
      }
      void syncAllReminders();
    });

    const appStateListener = NativeAppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void (async () => {
          syncMonetizationDate();
          if (state.settings.notificationsEnabled) {
            hasNotificationPermissionRef.current = await hasNotificationPermission();
          } else {
            hasNotificationPermissionRef.current = false;
          }
          applyMidnightAutofail(toDateISO(new Date()));
          await syncAllReminders();
        })();
      }
    });

    return () => {
      receivedListener.remove();
      responseListener.remove();
      appStateListener.remove();
    };
  }, [
    applyMidnightAutofail,
    isHydrated,
    isOnboardingComplete,
    notificationsSupported,
    flushPendingNotificationTaskAction,
    syncMonetizationDate,
    state.settings.notificationsEnabled,
    syncAllReminders,
  ]);

  useEffect(() => {
    if (!isHydrated || !isOnboardingComplete || !authSession) {
      return;
    }
    flushPendingNotificationTaskAction();
  }, [authSession, flushPendingNotificationTaskAction, isHydrated, isOnboardingComplete]);

  useEffect(() => {
    const previousLogsByDate = previousLogsByDateRef.current;
    previousLogsByDateRef.current = state.logsByDate;

    if (!isHydrated || !isOnboardingComplete) {
      return;
    }

    const now = new Date();
    const todayISO = toDateISO(now);
    const previousTodayLog = previousLogsByDate[todayISO];
    const currentTodayLog = state.logsByDate[todayISO];

    if (didLogMeaningfullyChange(previousTodayLog, currentTodayLog)) {
      completeActiveDailyBurstsForDate(todayISO, now);
    }
  }, [completeActiveDailyBurstsForDate, isHydrated, isOnboardingComplete, state.logsByDate]);

  useEffect(() => {
    if (!isHydrated || !isOnboardingComplete) {
      return;
    }
    void syncAllReminders();
  }, [isHydrated, isOnboardingComplete, state, syncAllReminders]);

  const dismissInlinePrompt = useCallback(() => {
    if (!inlinePaywallPrompt) {
      return;
    }
    trackEvent('paywall_action', {
      source: inlinePaywallPrompt.source,
      surface: 'inline',
      action: 'close',
      feature_key: inlinePaywallPrompt.featureKey,
    });
    markPaywallDismissed();
    dismissInlinePaywallPrompt();
  }, [dismissInlinePaywallPrompt, inlinePaywallPrompt, markPaywallDismissed]);

  const startTrialFromInline = useCallback(async () => {
    if (!inlinePaywallPrompt || isTrialPurchaseBusy) {
      return;
    }

    trackEvent('paywall_action', {
      source: inlinePaywallPrompt.source,
      surface: 'inline',
      action: 'start_trial',
      feature_key: inlinePaywallPrompt.featureKey,
    });

    setIsTrialPurchaseBusy(true);
    try {
      await purchasePlan('monthly');
      dismissInlinePaywallPrompt();
    } catch (error) {
      const message = error instanceof Error && error.message.trim().length > 0 ? error.message : 'Purchase failed.';
      Alert.alert('Could not start trial', message);
    } finally {
      setIsTrialPurchaseBusy(false);
    }
  }, [dismissInlinePaywallPrompt, inlinePaywallPrompt, isTrialPurchaseBusy, purchasePlan]);

  const paywallCopy = getPaywallCopy(activePaywallSource ?? 'fallback', activePaywallFeatureKey);
  const inlineCopy = inlinePaywallPrompt
    ? getPaywallCopy(inlinePaywallPrompt.source, inlinePaywallPrompt.featureKey)
    : undefined;

  if (!isHydrated || !isAuthHydrated || !isOnboardingHydrated) {
    return (
      <View style={[styles.loadingWrap, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  if (!accountServiceConfigured) {
    return (
      <View style={[styles.loadingWrap, { backgroundColor: colors.background }]}>
        <Text style={[styles.blockedTitle, { color: colors.textPrimary }]}>Account setup required</Text>
        <Text style={[styles.blockedCopy, { color: colors.textSecondary }]}>
          Configure EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY for this build environment.
        </Text>
      </View>
    );
  }

  if (!isOnboardingComplete && onboardingState) {
    return (
      <>
        <StatusBar style={themeMode === 'dark' ? 'light' : 'dark'} />
        <ActivationOnboardingScreen onboardingState={onboardingState} onComplete={completeOnboarding} />
      </>
    );
  }

  const appContent = !authSession ? (
    <AuthOnboardingScreen />
  ) : (
    <AppNavigator
      onReady={flushPendingNotificationTaskAction}
      navigationRef={navigationRef}
      onRestartOnboardingForTesting={restartOnboardingFromSettings}
      onRestartTutorialForTesting={restartTutorialFromSettings}
      onboardingCompletedAtISO={onboardingState?.completedAtISO}
      tutorialResetToken={tutorialResetToken}
    />
  );

  return (
    <>
      <StatusBar style={themeMode === 'dark' ? 'light' : 'dark'} />
      {appContent}
      <InlinePaywallBanner
        visible={Boolean(authSession && inlinePaywallPrompt && inlineCopy)}
        fontFamily={state.settings.typographyFontFamily}
        title={inlineCopy?.title ?? ''}
        body={inlineCopy?.body ?? ''}
        ctaLabel={inlineCopy?.primaryCta ?? 'Start 7-day Pro trial'}
        onPressUpgrade={() => {
          void startTrialFromInline();
        }}
        onClose={dismissInlinePrompt}
      />
      <EarlyPaywallModal
        visible={isPaywallVisible}
        fontFamily={state.settings.typographyFontFamily}
        eyebrow={paywallCopy.eyebrow}
        title={paywallCopy.title}
        copy={paywallCopy.body}
        primaryCtaLabel={paywallCopy.primaryCta}
        secondaryCtaLabel={paywallCopy.secondaryCta}
        onStartTrial={() => {
          void startTrialFromPaywall();
        }}
        onNotNow={() => {
          closePaywall('keep_free');
        }}
      />
    </>
  );
}

export default function App() {
  const systemScheme = useColorScheme();
  const startupColors = systemScheme === 'dark' ? darkColors : lightColors;
  const [fontsLoaded] = useFonts({
    Nunito_500Medium,
    Nunito_600SemiBold,
    Nunito_700Bold,
  });

  if (!fontsLoaded) {
    return (
      <View style={[styles.loadingWrap, { backgroundColor: startupColors.background }]}>
        <ActivityIndicator color={startupColors.accent} size="large" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <AppStoreProvider>
        <BillingProvider>
          <AppShell />
        </BillingProvider>
      </AppStoreProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    backgroundColor: lightColors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  blockedTitle: {
    fontSize: 24,
    fontFamily: 'Nunito_700Bold',
    textAlign: 'center',
  },
  blockedCopy: {
    marginTop: 10,
    fontSize: 14,
    fontFamily: 'Nunito_500Medium',
    textAlign: 'center',
  },
});
