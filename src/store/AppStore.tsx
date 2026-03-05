import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import {
  REFLECTION_NOTE_MAX_LENGTH,
  sanitizeHighlightInput,
  sanitizeTaskTitleInput,
} from '../constants/inputLimits';
import { isCloudSyncFeatureEnabled, loadCloudAppState, saveCloudAppState } from '../services/cloudSync';
import {
  FREE_MAX_ONE_TIME_TASKS,
  checkCheckinTimesLimit,
  checkDailyTaskLimit,
  checkImportantToggleLimit,
  checkOneTimeTaskLimit,
  checkPerTaskReminderLimit,
  countActiveOneTimeTasks,
} from '../services/freeLimits';
import {
  canShowFullScreenPaywall as canShowFullScreenPaywallInternal,
  canShowInlinePaywall as canShowInlinePaywallInternal,
  canUseFeature as canUseFeatureInternal,
  markFullScreenPaywallShown as markFullScreenPaywallShownInternal,
  markInlinePaywallShown as markInlinePaywallShownInternal,
  markPaywallDismissed as markPaywallDismissedInternal,
  refreshPaywallPromptForDate,
  refreshUsageCountersForDate,
  resetPaywallSessionFlag,
  type FeatureGateResult,
  type PaywallSource,
  type PaywallSurface,
} from '../services/monetization';
import { preloadSoundEffects, setSoundEffectsEnabledFlag } from '../services/soundEffects';
import { clearAppState, loadAppState, normalizeAppState, saveAppState } from '../services/storage';
import {
  buildTaskId,
  createEmptyDayLog,
  DEFAULT_CHALLENGE_ICON_ID,
  DEFAULT_HIGHLIGHT_ICON_ID,
  DEFAULT_APP_STATE,
  normalizeHistoryScreenSections,
  normalizeDailyCheckinReminderSettings,
  normalizeTodayScreenSections,
  normalizeTaskReminderSettings,
  type AppStoreMutationResult,
  type ChallengeIconId,
  type FreeLimitErrorCode,
  type HighlightIconId,
  nextTaskState,
  sanitizeCheckinTime,
  sanitizeWeekdays,
  type AppState,
  type CheckinTime,
  type DailyTask,
  type DailyReminderBurst,
  type DailyTaskOverride,
  type DayLog,
  type ImportantHistoryEntry,
  type ImportantHistoryStatus,
  type OneTimeTask,
  type TaskState,
  type TaskType,
  type AiChatRole,
  type AiTaskChat,
  type PlanTier,
  type ProFeatureKey,
  type ThemePreference,
  type WeekdayIndex,
} from '../types/models';
import { addDays, parseDateISO, toDateISO } from '../utils/date';

type DailyTaskInput = {
  title: string;
  important: boolean;
  dueTime?: CheckinTime;
  remindersEnabled: boolean;
  reminderCount: number;
  reminderIntervalMinutes: number;
  enabledWeekdays: WeekdayIndex[];
};

type OneTimeTaskInput = {
  title: string;
  important: boolean;
  dueTime?: CheckinTime;
  remindersEnabled: boolean;
  reminderCount: number;
  reminderIntervalMinutes: number;
  dateISO: string;
};

type DailyTaskPatch = Partial<Omit<DailyTaskInput, 'dueTime'>> & {
  dueTime?: CheckinTime | null;
};

type DailyTaskDayPatch = Partial<Omit<DailyTaskInput, 'enabledWeekdays' | 'dueTime'>> & {
  dueTime?: CheckinTime | null;
};

type OneTimeTaskPatch = Partial<Omit<OneTimeTaskInput, 'dueTime'>> & {
  dueTime?: CheckinTime | null;
};

type DayReflectionPatch = {
  highlight?: string;
  highlightIconId?: HighlightIconId;
  wentPoorly?: string;
  wentPoorlyIconId?: ChallengeIconId;
};

export type DeletedDailyTaskSnapshot = {
  task: DailyTask;
  index: number;
  dailyTaskOverridesByDate: Record<string, DailyTaskOverride>;
  dailyTaskStatesByDate: Record<string, TaskState>;
};

export type DeletedOneTimeTaskSnapshot = {
  task: OneTimeTask;
  index: number;
  oneTimeTaskStatesByDate: Record<string, TaskState>;
  removedImportantHistoryEntries: ImportantHistoryEntry[];
};

export type PaywallPromptRequest = {
  source: PaywallSource;
  surface: PaywallSurface;
  requestedAtISO: string;
  featureKey?: ProFeatureKey;
  screen?: string;
};

export type InlinePaywallPrompt = {
  source: PaywallSource;
  shownAtISO: string;
  featureKey?: ProFeatureKey;
  screen?: string;
};

type AppStoreContextValue = {
  state: AppState;
  isHydrated: boolean;
  queuedPaywallPrompt: PaywallPromptRequest | null;
  inlinePaywallPrompt: InlinePaywallPrompt | null;
  ensureDayLog: (dateISO: string) => DayLog;
  getResolvedDailyTasksForDate: (dateISO: string) => DailyTask[];
  getOneTimeTasksForDate: (dateISO: string) => OneTimeTask[];
  getTaskState: (dateISO: string, taskType: TaskType, taskId: string) => TaskState;
  cycleTaskState: (dateISO: string, taskType: TaskType, taskId: string) => void;
  setTaskState: (dateISO: string, taskType: TaskType, taskId: string, nextState: TaskState) => void;
  addDailyTask: (input: DailyTaskInput) => AppStoreMutationResult;
  updateDailyTask: (taskId: string, patch: DailyTaskPatch) => AppStoreMutationResult;
  updateDailyTaskForDate: (
    dateISO: string,
    taskId: string,
    patch: DailyTaskDayPatch
  ) => AppStoreMutationResult;
  deleteDailyTaskWithUndo: (taskId: string) => DeletedDailyTaskSnapshot | undefined;
  undoDeleteDailyTask: (snapshot: DeletedDailyTaskSnapshot) => void;
  removeDailyTask: (taskId: string) => void;
  moveDailyTask: (taskId: string, toIndex: number) => void;
  addOneTimeTask: (input: OneTimeTaskInput) => AppStoreMutationResult;
  updateOneTimeTask: (taskId: string, patch: OneTimeTaskPatch) => AppStoreMutationResult;
  deleteOneTimeTaskWithUndo: (taskId: string) => DeletedOneTimeTaskSnapshot | undefined;
  undoDeleteOneTimeTask: (snapshot: DeletedOneTimeTaskSnapshot) => void;
  removeOneTimeTask: (taskId: string) => void;
  moveOneTimeTaskInDate: (taskId: string, dateISO: string, toIndex: number) => void;
  setDayReflection: (dateISO: string, patch: DayReflectionPatch) => void;
  setCheckinTimes: (times: CheckinTime[]) => AppStoreMutationResult;
  setDailyCheckinReminderSettings: (count: number, intervalMinutes: number) => void;
  setDailyReminderBurstsForDate: (dateISO: string, bursts: DailyReminderBurst[]) => void;
  setTodayScreenSections: (sections: AppState['settings']['todayScreenSections']) => void;
  setHistoryScreenSections: (sections: AppState['settings']['historyScreenSections']) => void;
  setShowDaySummarySection: (enabled: boolean) => void;
  setShowWeekSummarySection: (enabled: boolean) => void;
  setTypographyFontFamily: (fontFamily: string) => void;
  setThemePreference: (themePreference: ThemePreference) => void;
  setCloudSyncEnabled: (enabled: boolean) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  setSoundEffectsEnabled: (enabled: boolean) => void;
  setNotificationSound: (payload: { mode: 'default' } | { mode: 'custom'; uri: string; name: string }) => void;
  ensureAiTaskChat: (payload: {
    taskId: string;
    taskTitle: string;
    taskType: TaskType;
    taskDateISO?: string;
  }) => void;
  appendAiTaskChatMessage: (payload: { taskId: string; role: AiChatRole; content: string }) => void;
  setActiveAiTask: (taskId: string | undefined) => void;
  getActiveAiTaskChat: () => AiTaskChat | undefined;
  setPlanTier: (planTier: PlanTier) => void;
  setDeveloperPlanTierOverride: (planTier: PlanTier | undefined) => void;
  syncMonetizationDate: (now?: Date) => void;
  canUseFeature: (featureKey: ProFeatureKey, now?: Date) => FeatureGateResult;
  canShowFullScreenPaywall: (nowISO?: string) => boolean;
  canShowInlinePaywall: (nowISO?: string) => boolean;
  markFullScreenPaywallShown: (nowISO?: string) => void;
  markInlinePaywallShown: (now?: Date) => void;
  markPaywallDismissed: (now?: Date) => void;
  setValueMomentShown: (shown?: boolean) => void;
  setFallbackShown: (shown?: boolean) => void;
  resetPaywallSessionState: () => void;
  queuePaywallPrompt: (request: PaywallPromptRequest) => void;
  clearQueuedPaywallPrompt: () => void;
  showInlinePaywallPrompt: (prompt: InlinePaywallPrompt) => void;
  dismissInlinePaywallPrompt: () => void;
  applyMidnightAutofail: (referenceDateISO?: string) => void;
  resetAllData: () => Promise<void>;
};

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

function ensureTitle(value: string, fallback: string): string {
  const normalized = sanitizeTaskTitleInput(value);
  if (normalized.length > 0) {
    return normalized;
  }
  return sanitizeTaskTitleInput(fallback);
}

function sanitizeOptionalReflection(value: string | undefined): string | undefined {
  const trimmed = value?.trim().slice(0, REFLECTION_NOTE_MAX_LENGTH);
  return trimmed ? trimmed : undefined;
}

function sanitizeOptionalHighlight(value: string | undefined): string | undefined {
  const trimmed = value ? sanitizeHighlightInput(value) : '';
  return trimmed ? trimmed : undefined;
}

function resolveDailyTask(task: DailyTask, override: DailyTaskOverride | undefined): DailyTask {
  if (!override) {
    return task;
  }

  const resolvedDueTime = resolveDueTime(override.dueTime, task.dueTime);
  const reminderSettings = normalizeTaskReminderSettings(
    override.reminderCount ?? task.reminderCount,
    override.reminderIntervalMinutes ?? task.reminderIntervalMinutes
  );

  return {
    ...task,
    title: override.title !== undefined ? ensureTitle(override.title, task.title) : task.title,
    important: override.important ?? task.important,
    dueTime: resolvedDueTime,
    remindersEnabled: override.remindersEnabled ?? task.remindersEnabled,
    reminderCount: reminderSettings.reminderCount,
    reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
  };
}

function hasOverrideValues(override: DailyTaskOverride): boolean {
  return (
    override.title !== undefined ||
    override.important !== undefined ||
    override.dueTime !== undefined ||
    override.remindersEnabled !== undefined ||
    override.reminderCount !== undefined ||
    override.reminderIntervalMinutes !== undefined
  );
}

function isDateISOBefore(left: string, right: string): boolean {
  return left < right;
}

function buildAiMessageId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `ai-msg-${Date.now()}-${random}`;
}

function resolveDueTime(value: CheckinTime | null | undefined, fallback?: CheckinTime): CheckinTime | undefined {
  if (value === undefined) {
    return fallback;
  }
  return value === null ? undefined : sanitizeCheckinTime(value);
}

function mutationSuccess(value?: string): AppStoreMutationResult {
  if (value) {
    return {
      ok: true,
      value,
    };
  }
  return {
    ok: true,
  };
}

function mutationError(errorCode: FreeLimitErrorCode): AppStoreMutationResult {
  return {
    ok: false,
    errorCode,
  };
}

function reorderArray<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex) {
    return items;
  }
  if (fromIndex < 0 || fromIndex >= items.length || toIndex < 0 || toIndex >= items.length) {
    return items;
  }

  const nextItems = [...items];
  const [movedItem] = nextItems.splice(fromIndex, 1);
  nextItems.splice(toIndex, 0, movedItem);
  return nextItems;
}

function computeOneTimeTaskActiveCountWithCandidate(
  state: AppState,
  previousTask: OneTimeTask,
  nextTask: OneTimeTask
): { previousActiveCount: number; nextActiveCount: number } {
  const previousActiveCount = countActiveOneTimeTasks(state);
  const previousTaskState = state.logsByDate[previousTask.dateISO]?.oneTimeTaskStates[previousTask.id] ?? 'default';
  const previousWasActive = previousTaskState !== 'completed';
  const nextTaskState = state.logsByDate[nextTask.dateISO]?.oneTimeTaskStates[nextTask.id] ?? 'default';
  const nextIsActive = nextTaskState !== 'completed';
  const nextActiveCount =
    previousActiveCount - (previousWasActive ? 1 : 0) + (nextIsActive ? 1 : 0);

  return {
    previousActiveCount,
    nextActiveCount,
  };
}

function upsertDailyImportantCompletionHistory(
  entries: ImportantHistoryEntry[],
  payload: { taskId: string; taskTitle: string; dateISO: string; completedAtISO?: string }
): ImportantHistoryEntry[] {
  const id = `daily-${payload.taskId}-${payload.dateISO}`;
  const nextEntry: ImportantHistoryEntry = {
    id,
    taskId: payload.taskId,
    taskType: 'daily',
    taskTitle: payload.taskTitle,
    dateISO: payload.dateISO,
    completedAtISO: payload.completedAtISO ?? new Date().toISOString(),
    status: 'completed',
  };

  const nextEntries = entries.filter((entry) => entry.id !== id);
  return [nextEntry, ...nextEntries];
}

function upsertOneTimeImportantHistory(
  entries: ImportantHistoryEntry[],
  payload: {
    taskId: string;
    taskTitle: string;
    dateISO: string;
    status: ImportantHistoryStatus;
    completedAtISO?: string;
  }
): ImportantHistoryEntry[] {
  const existing = entries.find((entry) => entry.taskType === 'one-time' && entry.taskId === payload.taskId);
  const nextEntry: ImportantHistoryEntry = {
    id: existing?.id ?? `one-time-${payload.taskId}`,
    taskId: payload.taskId,
    taskType: 'one-time',
    taskTitle: payload.taskTitle,
    dateISO: payload.dateISO,
    completedAtISO: payload.completedAtISO ?? new Date().toISOString(),
    status: payload.status,
  };

  const nextEntries = entries.filter((entry) => !(entry.taskType === 'one-time' && entry.taskId === payload.taskId));
  return [nextEntry, ...nextEntries];
}

function removeMissedOneTimeImportantHistory(entries: ImportantHistoryEntry[], taskId: string): ImportantHistoryEntry[] {
  return entries.filter((entry) => !(entry.taskType === 'one-time' && entry.taskId === taskId && entry.status === 'missed'));
}

function removeOneTimeTaskStateFromLogs(logsByDate: Record<string, DayLog>, taskId: string): Record<string, DayLog> {
  const nextLogs: Record<string, DayLog> = {};

  Object.entries(logsByDate).forEach(([dateISO, log]) => {
    const nextOneTimeStates = { ...log.oneTimeTaskStates };
    delete nextOneTimeStates[taskId];
    nextLogs[dateISO] = {
      ...log,
      oneTimeTaskStates: nextOneTimeStates,
    };
  });

  return nextLogs;
}

export function getResolvedDailyTasksForDateFromState(state: AppState, dateISO: string): DailyTask[] {
  const weekday = parseDateISO(dateISO).getDay();
  const overridesForDate = state.dailyTaskOverridesByDate[dateISO] ?? {};

  return state.dailyTasks
    .filter((task) => task.enabledWeekdays.includes(weekday as WeekdayIndex))
    .map((task) => resolveDailyTask(task, overridesForDate[task.id]));
}

export function getOneTimeTasksForDateFromState(state: AppState, dateISO: string): OneTimeTask[] {
  return state.oneTimeTasks.filter((task) => task.dateISO === dateISO);
}

function getTaskStateFromLog(log: DayLog | undefined, taskType: TaskType, taskId: string): TaskState {
  return taskType === 'daily'
    ? log?.dailyTaskStates[taskId] ?? 'default'
    : log?.oneTimeTaskStates[taskId] ?? 'default';
}

function withTaskState(log: DayLog, taskType: TaskType, taskId: string, nextState: TaskState): DayLog {
  if (taskType === 'daily') {
    return {
      ...log,
      dailyTaskStates: {
        ...log.dailyTaskStates,
        [taskId]: nextState,
      },
    };
  }

  return {
    ...log,
    oneTimeTaskStates: {
      ...log.oneTimeTaskStates,
      [taskId]: nextState,
    },
  };
}

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(DEFAULT_APP_STATE);
  const [isHydrated, setIsHydrated] = useState(false);
  const [queuedPaywallPrompt, setQueuedPaywallPrompt] = useState<PaywallPromptRequest | null>(null);
  const [inlinePaywallPrompt, setInlinePaywallPrompt] = useState<InlinePaywallPrompt | null>(null);
  const cloudBootstrapAttemptedRef = useRef(false);
  const cloudBootstrapInFlightRef = useRef(false);
  const skipNextCloudSaveRef = useRef(false);

  useEffect(() => {
    let isMounted = true;

    (async () => {
      const loadedState = await loadAppState();
      if (!isMounted) {
        return;
      }
      setState(loadedState);
      setIsHydrated(true);
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    void saveAppState(state);
  }, [isHydrated, state]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    setState((previous) => {
      const refreshedUsageCounters = refreshUsageCountersForDate(previous.monetization.usageCounters);
      const refreshedPromptState = resetPaywallSessionFlag(
        refreshPaywallPromptForDate(previous.monetization.paywallPromptState)
      );

      if (
        refreshedUsageCounters === previous.monetization.usageCounters &&
        refreshedPromptState === previous.monetization.paywallPromptState
      ) {
        return previous;
      }

      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          usageCounters: refreshedUsageCounters,
          paywallPromptState: refreshedPromptState,
        },
      };
    });
  }, [isHydrated]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }
    preloadSoundEffects();
    setSoundEffectsEnabledFlag(state.settings.soundEffectsEnabled);
  }, [isHydrated]);

  useEffect(() => {
    setSoundEffectsEnabledFlag(state.settings.soundEffectsEnabled);
  }, [state.settings.soundEffectsEnabled]);

  useEffect(() => {
    if (!isHydrated || !isCloudSyncFeatureEnabled()) {
      return;
    }

    if (!state.settings.cloudSyncEnabled) {
      cloudBootstrapAttemptedRef.current = false;
      return;
    }

    if (cloudBootstrapAttemptedRef.current || cloudBootstrapInFlightRef.current) {
      return;
    }

    cloudBootstrapAttemptedRef.current = true;
    cloudBootstrapInFlightRef.current = true;

    void (async () => {
      try {
        const remote = await loadCloudAppState();
        if (remote.state && typeof remote.state === 'object') {
          const normalizedRemoteState = normalizeAppState(remote.state);
          skipNextCloudSaveRef.current = true;
          setState(normalizedRemoteState);
        }
      } catch {
        // Keep local-only behavior when cloud sync is unavailable.
      } finally {
        cloudBootstrapInFlightRef.current = false;
      }
    })();
  }, [isHydrated, state.settings.cloudSyncEnabled]);

  useEffect(() => {
    if (!isHydrated || !isCloudSyncFeatureEnabled() || !state.settings.cloudSyncEnabled) {
      return;
    }

    if (cloudBootstrapInFlightRef.current) {
      return;
    }

    if (skipNextCloudSaveRef.current) {
      skipNextCloudSaveRef.current = false;
      return;
    }

    const timeout = setTimeout(() => {
      void saveCloudAppState(state).catch(() => {
        // Preserve offline-first behavior when network/storage is unavailable.
      });
    }, 1200);

    return () => {
      clearTimeout(timeout);
    };
  }, [isHydrated, state]);

  const ensureDayLog = useCallback(
    (dateISO: string): DayLog => {
      const existing = state.logsByDate[dateISO];
      if (existing) {
        return existing;
      }

      const nextLog = createEmptyDayLog(dateISO);
      setState((previous) => ({
        ...previous,
        logsByDate: {
          ...previous.logsByDate,
          [dateISO]: nextLog,
        },
      }));
      return nextLog;
    },
    [state.logsByDate]
  );

  const getResolvedDailyTasksForDate = useCallback(
    (dateISO: string) => getResolvedDailyTasksForDateFromState(state, dateISO),
    [state]
  );

  const getOneTimeTasksForDate = useCallback(
    (dateISO: string) => getOneTimeTasksForDateFromState(state, dateISO),
    [state]
  );

  const getTaskState = useCallback(
    (dateISO: string, taskType: TaskType, taskId: string): TaskState =>
      getTaskStateFromLog(state.logsByDate[dateISO], taskType, taskId),
    [state.logsByDate]
  );

  const setTaskState = useCallback(
    (dateISO: string, taskType: TaskType, taskId: string, nextState: TaskState) => {
      setState((previous) => {
        const previousLog = previous.logsByDate[dateISO] ?? createEmptyDayLog(dateISO);
        const previousStateValue = getTaskStateFromLog(previousLog, taskType, taskId);
        if (previousStateValue === nextState) {
          return previous;
        }

        let nextStateSnapshot: AppState = {
          ...previous,
          logsByDate: {
            ...previous.logsByDate,
            [dateISO]: withTaskState(previousLog, taskType, taskId, nextState),
          },
        };

        if (taskType === 'daily') {
          const resolvedTask = getResolvedDailyTasksForDateFromState(nextStateSnapshot, dateISO).find((task) => task.id === taskId);
          if (resolvedTask?.important && nextState === 'completed') {
            nextStateSnapshot = {
              ...nextStateSnapshot,
              importantHistory: upsertDailyImportantCompletionHistory(nextStateSnapshot.importantHistory, {
                taskId,
                taskTitle: resolvedTask.title,
                dateISO,
              }),
            };
          }
          return nextStateSnapshot;
        }

        const matchingOneTimeTask = previous.oneTimeTasks.find((task) => task.id === taskId);
        if (!matchingOneTimeTask) {
          return nextStateSnapshot;
        }

        if (matchingOneTimeTask.important) {
          if (nextState === 'completed') {
            const nowISO = new Date().toISOString();
            const hadMissedState = previous.importantHistory.some(
              (entry) => entry.taskType === 'one-time' && entry.taskId === taskId && entry.status === 'missed'
            );
            nextStateSnapshot = {
              ...nextStateSnapshot,
              importantHistory: upsertOneTimeImportantHistory(nextStateSnapshot.importantHistory, {
                taskId,
                taskTitle: matchingOneTimeTask.title,
                dateISO: toDateISO(new Date(nowISO)),
                status: hadMissedState ? 'done-late' : 'completed',
                completedAtISO: nowISO,
              }),
            };
          } else if (nextState === 'uncompleted') {
            nextStateSnapshot = {
              ...nextStateSnapshot,
              importantHistory: upsertOneTimeImportantHistory(nextStateSnapshot.importantHistory, {
                taskId,
                taskTitle: matchingOneTimeTask.title,
                dateISO,
                status: 'missed',
              }),
            };
          }
        }
        return nextStateSnapshot;
      });
    },
    []
  );

  const cycleTaskState = useCallback(
    (dateISO: string, taskType: TaskType, taskId: string) => {
      const currentState = getTaskState(dateISO, taskType, taskId);
      if (taskType === 'one-time') {
        setTaskState(dateISO, taskType, taskId, currentState === 'completed' ? 'default' : 'completed');
        return;
      }
      setTaskState(dateISO, taskType, taskId, nextTaskState(currentState));
    },
    [getTaskState, setTaskState]
  );

  const addDailyTask = useCallback((input: DailyTaskInput): AppStoreMutationResult => {
    const title = ensureTitle(input.title, 'Daily task');
    const dueTime = input.dueTime ? sanitizeCheckinTime(input.dueTime) : undefined;
    const reminderSettings = normalizeTaskReminderSettings(input.reminderCount, input.reminderIntervalMinutes);
    const remindersEnabled = input.remindersEnabled && !!dueTime;
    const createdTaskId = buildTaskId('daily');
    let result: AppStoreMutationResult = mutationSuccess(createdTaskId);

    setState((previous) => {
      const dailyTaskLimitError = checkDailyTaskLimit(previous);
      if (dailyTaskLimitError) {
        result = mutationError(dailyTaskLimitError);
        return previous;
      }

      const importantToggleError = checkImportantToggleLimit({
        planTier: previous.monetization.planTier,
        previousImportant: false,
        nextImportant: input.important,
      });
      if (importantToggleError) {
        result = mutationError(importantToggleError);
        return previous;
      }

      const perTaskReminderError = checkPerTaskReminderLimit({
        planTier: previous.monetization.planTier,
        taskType: 'daily',
        nextDueTime: dueTime,
        nextRemindersEnabled: remindersEnabled,
        nextReminderCount: reminderSettings.reminderCount,
      });
      if (perTaskReminderError) {
        result = mutationError(perTaskReminderError);
        return previous;
      }

      return {
        ...previous,
        dailyTasks: [
          ...previous.dailyTasks,
          {
            id: createdTaskId,
            type: 'daily',
            title,
            important: input.important,
            dueTime,
            remindersEnabled,
            reminderCount: reminderSettings.reminderCount,
            reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
            enabledWeekdays: sanitizeWeekdays(input.enabledWeekdays),
            createdAtISO: new Date().toISOString(),
          },
        ],
      };
    });

    return result;
  }, []);

  const updateDailyTask = useCallback((taskId: string, patch: DailyTaskPatch): AppStoreMutationResult => {
    let result: AppStoreMutationResult = mutationSuccess();

    setState((previous) => {
      const existingTask = previous.dailyTasks.find((task) => task.id === taskId);
      if (!existingTask) {
        return previous;
      }

      const dueTime = resolveDueTime(patch.dueTime, existingTask.dueTime);
      const reminderSettings = normalizeTaskReminderSettings(
        patch.reminderCount ?? existingTask.reminderCount,
        patch.reminderIntervalMinutes ?? existingTask.reminderIntervalMinutes
      );
      const remindersEnabled = (patch.remindersEnabled ?? existingTask.remindersEnabled) && !!dueTime;
      const nextImportant = patch.important ?? existingTask.important;
      const importantToggleError = checkImportantToggleLimit({
        planTier: previous.monetization.planTier,
        previousImportant: existingTask.important,
        nextImportant,
      });
      if (importantToggleError) {
        result = mutationError(importantToggleError);
        return previous;
      }

      const perTaskReminderError = checkPerTaskReminderLimit({
        planTier: previous.monetization.planTier,
        taskType: 'daily',
        nextDueTime: dueTime,
        nextRemindersEnabled: remindersEnabled,
        nextReminderCount: reminderSettings.reminderCount,
        previousDueTime: existingTask.dueTime,
        previousRemindersEnabled: existingTask.remindersEnabled,
        previousReminderCount: existingTask.reminderCount,
      });
      if (perTaskReminderError) {
        result = mutationError(perTaskReminderError);
        return previous;
      }

      return {
        ...previous,
        dailyTasks: previous.dailyTasks.map((task) => {
          if (task.id !== taskId) {
            return task;
          }

          return {
            ...task,
            title: patch.title !== undefined ? ensureTitle(patch.title, task.title) : task.title,
            important: nextImportant,
            dueTime,
            remindersEnabled,
            reminderCount: reminderSettings.reminderCount,
            reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
            enabledWeekdays:
              patch.enabledWeekdays === undefined ? task.enabledWeekdays : sanitizeWeekdays(patch.enabledWeekdays),
          };
        }),
      };
    });

    return result;
  }, []);

  const updateDailyTaskForDate = useCallback(
    (
      dateISO: string,
      taskId: string,
      patch: DailyTaskDayPatch
    ): AppStoreMutationResult => {
      let result: AppStoreMutationResult = mutationSuccess();

      setState((previous) => {
        const existingByDate = previous.dailyTaskOverridesByDate[dateISO] ?? {};
        const existingOverride = existingByDate[taskId] ?? {};
        const baseTask = previous.dailyTasks.find((task) => task.id === taskId);
        if (!baseTask) {
          return previous;
        }

        const previousResolvedTask = resolveDailyTask(baseTask, existingOverride);
        const reminderSettings = normalizeTaskReminderSettings(
          patch.reminderCount ?? existingOverride.reminderCount ?? baseTask.reminderCount,
          patch.reminderIntervalMinutes ??
            existingOverride.reminderIntervalMinutes ??
            baseTask.reminderIntervalMinutes
        );
        const nextOverride: DailyTaskOverride = {
          ...existingOverride,
          ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
          ...(patch.important !== undefined ? { important: patch.important } : {}),
          ...(patch.remindersEnabled !== undefined ? { remindersEnabled: patch.remindersEnabled } : {}),
          ...(patch.reminderCount !== undefined ? { reminderCount: reminderSettings.reminderCount } : {}),
          ...(patch.reminderIntervalMinutes !== undefined
            ? { reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes }
            : {}),
          ...(patch.dueTime !== undefined
            ? { dueTime: patch.dueTime === null ? null : sanitizeCheckinTime(patch.dueTime) }
            : {}),
        };

        const hasValues = hasOverrideValues(nextOverride);
        const nextResolvedTask = resolveDailyTask(baseTask, hasValues ? nextOverride : undefined);
        const importantToggleError = checkImportantToggleLimit({
          planTier: previous.monetization.planTier,
          previousImportant: previousResolvedTask.important,
          nextImportant: nextResolvedTask.important,
        });
        if (importantToggleError) {
          result = mutationError(importantToggleError);
          return previous;
        }

        const perTaskReminderError = checkPerTaskReminderLimit({
          planTier: previous.monetization.planTier,
          taskType: 'daily',
          nextDueTime: nextResolvedTask.dueTime,
          nextRemindersEnabled: nextResolvedTask.remindersEnabled,
          nextReminderCount: nextResolvedTask.reminderCount,
          previousDueTime: previousResolvedTask.dueTime,
          previousRemindersEnabled: previousResolvedTask.remindersEnabled,
          previousReminderCount: previousResolvedTask.reminderCount,
        });
        if (perTaskReminderError) {
          result = mutationError(perTaskReminderError);
          return previous;
        }

        const nextByDate = { ...existingByDate };
        if (hasValues) {
          nextByDate[taskId] = nextOverride;
        } else {
          delete nextByDate[taskId];
        }

        return {
          ...previous,
          dailyTaskOverridesByDate: {
            ...previous.dailyTaskOverridesByDate,
            [dateISO]: nextByDate,
          },
        };
      });

      return result;
    },
    []
  );

  const deleteDailyTaskWithUndo = useCallback(
    (taskId: string): DeletedDailyTaskSnapshot | undefined => {
      const taskIndex = state.dailyTasks.findIndex((task) => task.id === taskId);
      if (taskIndex < 0) {
        return undefined;
      }

      const task = state.dailyTasks[taskIndex];
      const dailyTaskOverridesByDate: Record<string, DailyTaskOverride> = {};
      Object.entries(state.dailyTaskOverridesByDate).forEach(([dateISO, byTask]) => {
        const override = byTask[taskId];
        if (override) {
          dailyTaskOverridesByDate[dateISO] = override;
        }
      });

      const dailyTaskStatesByDate: Record<string, TaskState> = {};
      Object.entries(state.logsByDate).forEach(([dateISO, log]) => {
        const taskState = log.dailyTaskStates[taskId];
        if (taskState !== undefined) {
          dailyTaskStatesByDate[dateISO] = taskState;
        }
      });

      const snapshot: DeletedDailyTaskSnapshot = {
        task,
        index: taskIndex,
        dailyTaskOverridesByDate,
        dailyTaskStatesByDate,
      };

      const nextOverrides: Record<string, Record<string, DailyTaskOverride>> = {};
      Object.entries(state.dailyTaskOverridesByDate).forEach(([dateISO, byTask]) => {
        const nextByTask = { ...byTask };
        delete nextByTask[taskId];
        nextOverrides[dateISO] = nextByTask;
      });

      const nextLogs: Record<string, DayLog> = {};
      Object.entries(state.logsByDate).forEach(([dateISO, log]) => {
        const nextDailyStates = { ...log.dailyTaskStates };
        delete nextDailyStates[taskId];
        nextLogs[dateISO] = {
          ...log,
          dailyTaskStates: nextDailyStates,
        };
      });

      setState({
        ...state,
        dailyTasks: state.dailyTasks.filter((existingTask) => existingTask.id !== taskId),
        dailyTaskOverridesByDate: nextOverrides,
        logsByDate: nextLogs,
      });

      return snapshot;
    },
    [state]
  );

  const undoDeleteDailyTask = useCallback((snapshot: DeletedDailyTaskSnapshot) => {
    setState((previous) => {
      if (previous.dailyTasks.some((task) => task.id === snapshot.task.id)) {
        return previous;
      }

      const nextDailyTasks = [...previous.dailyTasks];
      const insertIndex = Math.min(snapshot.index, nextDailyTasks.length);
      nextDailyTasks.splice(insertIndex, 0, snapshot.task);

      const nextOverrides: Record<string, Record<string, DailyTaskOverride>> = {
        ...previous.dailyTaskOverridesByDate,
      };
      Object.entries(snapshot.dailyTaskOverridesByDate).forEach(([dateISO, override]) => {
        nextOverrides[dateISO] = {
          ...(nextOverrides[dateISO] ?? {}),
          [snapshot.task.id]: override,
        };
      });

      const nextLogs: Record<string, DayLog> = {
        ...previous.logsByDate,
      };
      Object.entries(snapshot.dailyTaskStatesByDate).forEach(([dateISO, taskState]) => {
        const existingLog = nextLogs[dateISO] ?? createEmptyDayLog(dateISO);
        nextLogs[dateISO] = {
          ...existingLog,
          dailyTaskStates: {
            ...existingLog.dailyTaskStates,
            [snapshot.task.id]: taskState,
          },
        };
      });

      return {
        ...previous,
        dailyTasks: nextDailyTasks,
        dailyTaskOverridesByDate: nextOverrides,
        logsByDate: nextLogs,
      };
    });
  }, []);

  const removeDailyTask = useCallback((taskId: string) => void deleteDailyTaskWithUndo(taskId), [deleteDailyTaskWithUndo]);

  const moveDailyTask = useCallback((taskId: string, toIndex: number) => {
    setState((previous) => {
      const fromIndex = previous.dailyTasks.findIndex((task) => task.id === taskId);
      if (fromIndex < 0) {
        return previous;
      }

      const clampedToIndex = Math.max(0, Math.min(previous.dailyTasks.length - 1, Math.floor(toIndex)));
      if (fromIndex === clampedToIndex) {
        return previous;
      }

      return {
        ...previous,
        dailyTasks: reorderArray(previous.dailyTasks, fromIndex, clampedToIndex),
      };
    });
  }, []);

  const addOneTimeTask = useCallback((input: OneTimeTaskInput): AppStoreMutationResult => {
    const title = ensureTitle(input.title, 'One-time task');
    const dueTime = input.dueTime ? sanitizeCheckinTime(input.dueTime) : undefined;
    const reminderSettings = normalizeTaskReminderSettings(input.reminderCount, input.reminderIntervalMinutes);
    const remindersEnabled = input.remindersEnabled && !!dueTime;
    const createdTaskId = buildTaskId('onetime');
    let result: AppStoreMutationResult = mutationSuccess(createdTaskId);

    setState((previous) => {
      const oneTimeTaskLimitError = checkOneTimeTaskLimit(previous);
      if (oneTimeTaskLimitError) {
        result = mutationError(oneTimeTaskLimitError);
        return previous;
      }

      const importantToggleError = checkImportantToggleLimit({
        planTier: previous.monetization.planTier,
        previousImportant: false,
        nextImportant: input.important,
      });
      if (importantToggleError) {
        result = mutationError(importantToggleError);
        return previous;
      }

      const perTaskReminderError = checkPerTaskReminderLimit({
        planTier: previous.monetization.planTier,
        taskType: 'one-time',
        nextDueTime: dueTime,
        nextRemindersEnabled: remindersEnabled,
        nextReminderCount: reminderSettings.reminderCount,
      });
      if (perTaskReminderError) {
        result = mutationError(perTaskReminderError);
        return previous;
      }

      return {
        ...previous,
        oneTimeTasks: [
          ...previous.oneTimeTasks,
          {
            id: createdTaskId,
            type: 'one-time',
            title,
            important: input.important,
            dueTime,
            remindersEnabled,
            reminderCount: reminderSettings.reminderCount,
            reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
            createdAtISO: new Date().toISOString(),
            dateISO: input.dateISO,
          },
        ],
      };
    });

    return result;
  }, []);

  const updateOneTimeTask = useCallback((taskId: string, patch: OneTimeTaskPatch): AppStoreMutationResult => {
    let result: AppStoreMutationResult = mutationSuccess();

    setState((previous) => {
      const existingTask = previous.oneTimeTasks.find((task) => task.id === taskId);
      if (!existingTask) {
        return previous;
      }

      const dueTime = resolveDueTime(patch.dueTime, existingTask.dueTime);
      const reminderSettings = normalizeTaskReminderSettings(
        patch.reminderCount ?? existingTask.reminderCount,
        patch.reminderIntervalMinutes ?? existingTask.reminderIntervalMinutes
      );
      const remindersEnabled = (patch.remindersEnabled ?? existingTask.remindersEnabled) && !!dueTime;
      const nextImportant = patch.important ?? existingTask.important;
      const nextTask: OneTimeTask = {
        ...existingTask,
        title: patch.title !== undefined ? ensureTitle(patch.title, existingTask.title) : existingTask.title,
        important: nextImportant,
        dueTime,
        remindersEnabled,
        reminderCount: reminderSettings.reminderCount,
        reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
        dateISO: patch.dateISO ?? existingTask.dateISO,
      };
      const { previousActiveCount, nextActiveCount } = computeOneTimeTaskActiveCountWithCandidate(
        previous,
        existingTask,
        nextTask
      );
      if (
        previous.monetization.planTier === 'free' &&
        nextActiveCount > FREE_MAX_ONE_TIME_TASKS &&
        nextActiveCount > previousActiveCount
      ) {
        result = mutationError('one_time_task_limit');
        return previous;
      }

      const importantToggleError = checkImportantToggleLimit({
        planTier: previous.monetization.planTier,
        previousImportant: existingTask.important,
        nextImportant,
      });
      if (importantToggleError) {
        result = mutationError(importantToggleError);
        return previous;
      }

      const perTaskReminderError = checkPerTaskReminderLimit({
        planTier: previous.monetization.planTier,
        taskType: 'one-time',
        nextDueTime: nextTask.dueTime,
        nextRemindersEnabled: nextTask.remindersEnabled,
        nextReminderCount: nextTask.reminderCount,
        previousDueTime: existingTask.dueTime,
        previousRemindersEnabled: existingTask.remindersEnabled,
        previousReminderCount: existingTask.reminderCount,
      });
      if (perTaskReminderError) {
        result = mutationError(perTaskReminderError);
        return previous;
      }

      return {
        ...previous,
        oneTimeTasks: previous.oneTimeTasks.map((task) => (task.id === taskId ? nextTask : task)),
      };
    });

    return result;
  }, []);

  const deleteOneTimeTaskWithUndo = useCallback(
    (taskId: string): DeletedOneTimeTaskSnapshot | undefined => {
      const taskIndex = state.oneTimeTasks.findIndex((task) => task.id === taskId);
      if (taskIndex < 0) {
        return undefined;
      }

      const task = state.oneTimeTasks[taskIndex];
      const oneTimeTaskStatesByDate: Record<string, TaskState> = {};
      Object.entries(state.logsByDate).forEach(([dateISO, log]) => {
        const taskState = log.oneTimeTaskStates[taskId];
        if (taskState !== undefined) {
          oneTimeTaskStatesByDate[dateISO] = taskState;
        }
      });

      const removedImportantHistoryEntries = state.importantHistory.filter(
        (entry) => entry.taskType === 'one-time' && entry.taskId === taskId && entry.status === 'missed'
      );
      const nextImportantHistory = removeMissedOneTimeImportantHistory(state.importantHistory, taskId);

      const snapshot: DeletedOneTimeTaskSnapshot = {
        task,
        index: taskIndex,
        oneTimeTaskStatesByDate,
        removedImportantHistoryEntries,
      };

      setState({
        ...state,
        oneTimeTasks: state.oneTimeTasks.filter((existingTask) => existingTask.id !== taskId),
        logsByDate: removeOneTimeTaskStateFromLogs(state.logsByDate, taskId),
        importantHistory: nextImportantHistory,
      });

      return snapshot;
    },
    [state]
  );

  const undoDeleteOneTimeTask = useCallback((snapshot: DeletedOneTimeTaskSnapshot) => {
    setState((previous) => {
      if (previous.oneTimeTasks.some((task) => task.id === snapshot.task.id)) {
        return previous;
      }

      const nextOneTimeTasks = [...previous.oneTimeTasks];
      const insertIndex = Math.min(snapshot.index, nextOneTimeTasks.length);
      nextOneTimeTasks.splice(insertIndex, 0, snapshot.task);

      const nextLogs: Record<string, DayLog> = {
        ...previous.logsByDate,
      };
      Object.entries(snapshot.oneTimeTaskStatesByDate).forEach(([dateISO, taskState]) => {
        const existingLog = nextLogs[dateISO] ?? createEmptyDayLog(dateISO);
        nextLogs[dateISO] = {
          ...existingLog,
          oneTimeTaskStates: {
            ...existingLog.oneTimeTaskStates,
            [snapshot.task.id]: taskState,
          },
        };
      });

      const existingImportantEntryIds = new Set(previous.importantHistory.map((entry) => entry.id));
      const restoredImportantEntries = snapshot.removedImportantHistoryEntries.filter(
        (entry) => !existingImportantEntryIds.has(entry.id)
      );

      return {
        ...previous,
        oneTimeTasks: nextOneTimeTasks,
        logsByDate: nextLogs,
        importantHistory: [...restoredImportantEntries, ...previous.importantHistory],
      };
    });
  }, []);

  const removeOneTimeTask = useCallback((taskId: string) => void deleteOneTimeTaskWithUndo(taskId), [deleteOneTimeTaskWithUndo]);

  const moveOneTimeTaskInDate = useCallback((taskId: string, dateISO: string, toIndex: number) => {
    setState((previous) => {
      const dateTaskIndexes = previous.oneTimeTasks.reduce<number[]>((indexes, task, index) => {
        if (task.dateISO === dateISO) {
          indexes.push(index);
        }
        return indexes;
      }, []);

      if (dateTaskIndexes.length <= 1) {
        return previous;
      }

      const fromGlobalIndex = previous.oneTimeTasks.findIndex((task) => task.id === taskId && task.dateISO === dateISO);
      if (fromGlobalIndex < 0) {
        return previous;
      }

      const fromDateIndex = dateTaskIndexes.indexOf(fromGlobalIndex);
      if (fromDateIndex < 0) {
        return previous;
      }

      const clampedToIndex = Math.max(0, Math.min(dateTaskIndexes.length - 1, Math.floor(toIndex)));
      if (fromDateIndex === clampedToIndex) {
        return previous;
      }

      const dateTasks = dateTaskIndexes.map((index) => previous.oneTimeTasks[index]);
      const reorderedDateTasks = reorderArray(dateTasks, fromDateIndex, clampedToIndex);
      const nextOneTimeTasks = [...previous.oneTimeTasks];
      dateTaskIndexes.forEach((globalIndex, dateIndex) => {
        nextOneTimeTasks[globalIndex] = reorderedDateTasks[dateIndex];
      });

      return {
        ...previous,
        oneTimeTasks: nextOneTimeTasks,
      };
    });
  }, []);

  const setDayReflection = useCallback((dateISO: string, patch: DayReflectionPatch) => {
    setState((previous) => {
      const previousLog = previous.logsByDate[dateISO] ?? createEmptyDayLog(dateISO);
      const nextHighlight =
        patch.highlight === undefined ? previousLog.dayHighlight : sanitizeOptionalHighlight(patch.highlight);
      const nextWentPoorly =
        patch.wentPoorly === undefined ? previousLog.dayWentPoorly : sanitizeOptionalReflection(patch.wentPoorly);

      const nextHighlightIconId =
        nextHighlight === undefined
          ? undefined
          : patch.highlightIconId === undefined
            ? previousLog.dayHighlightIconId ?? DEFAULT_HIGHLIGHT_ICON_ID
            : patch.highlightIconId;

      const nextWentPoorlyIconId =
        nextWentPoorly === undefined
          ? undefined
          : patch.wentPoorlyIconId === undefined
            ? previousLog.dayWentPoorlyIconId ?? DEFAULT_CHALLENGE_ICON_ID
            : patch.wentPoorlyIconId;

      if (
        previousLog.dayHighlight === nextHighlight &&
        previousLog.dayWentPoorly === nextWentPoorly &&
        previousLog.dayHighlightIconId === nextHighlightIconId &&
        previousLog.dayWentPoorlyIconId === nextWentPoorlyIconId
      ) {
        return previous;
      }

      return {
        ...previous,
        logsByDate: {
          ...previous.logsByDate,
          [dateISO]: {
            ...previousLog,
            dayHighlight: nextHighlight,
            dayHighlightIconId: nextHighlightIconId,
            dayWentPoorly: nextWentPoorly,
            dayWentPoorlyIconId: nextWentPoorlyIconId,
          },
        },
      };
    });
  }, []);

  const setCheckinTimes = useCallback((times: CheckinTime[]): AppStoreMutationResult => {
    const sanitized = [...times]
      .map((time) => sanitizeCheckinTime(time))
      .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
    let result: AppStoreMutationResult = mutationSuccess();

    setState((previous) => {
      const checkinTimeLimitError = checkCheckinTimesLimit(
        previous,
        sanitized,
        previous.settings.checkinTimes.length
      );
      if (checkinTimeLimitError) {
        result = mutationError(checkinTimeLimitError);
        return previous;
      }

      return {
        ...previous,
        settings: {
          ...previous.settings,
          checkinTimes: sanitized,
        },
      };
    });

    return result;
  }, []);

  const setDailyCheckinReminderSettings = useCallback((count: number, intervalMinutes: number) => {
    const normalized = normalizeDailyCheckinReminderSettings(count, intervalMinutes);
    setState((previous) => ({
      ...previous,
      settings: {
        ...previous.settings,
        dailyCheckinReminderCount: normalized.reminderCount,
        dailyCheckinReminderIntervalMinutes: normalized.reminderIntervalMinutes,
      },
    }));
  }, []);

  const setDailyReminderBurstsForDate = useCallback((dateISO: string, bursts: DailyReminderBurst[]) => {
    setState((previous) => ({
      ...previous,
      dailyReminderBurstsByDate: {
        ...previous.dailyReminderBurstsByDate,
        [dateISO]: bursts,
      },
    }));
  }, []);

  const updateSettings = useCallback((patch: Partial<AppState['settings']>) => {
    setState((previous) => ({
      ...previous,
      settings: {
        ...previous.settings,
        ...patch,
      },
    }));
  }, []);

  const setTodayScreenSections = useCallback(
    (sections: AppState['settings']['todayScreenSections']) =>
      updateSettings({ todayScreenSections: normalizeTodayScreenSections(sections) }),
    [updateSettings]
  );

  const setHistoryScreenSections = useCallback(
    (sections: AppState['settings']['historyScreenSections']) =>
      updateSettings({ historyScreenSections: normalizeHistoryScreenSections(sections) }),
    [updateSettings]
  );

  const setShowDaySummarySection = useCallback(
    (enabled: boolean) => updateSettings({ showDaySummarySection: enabled }),
    [updateSettings]
  );

  const setShowWeekSummarySection = useCallback(
    (enabled: boolean) => updateSettings({ showWeekSummarySection: enabled }),
    [updateSettings]
  );

  const setTypographyFontFamily = useCallback((fontFamily: string) => updateSettings({ typographyFontFamily: fontFamily }), [updateSettings]);
  const setThemePreference = useCallback((themePreference: ThemePreference) => updateSettings({ themePreference }), [updateSettings]);
  const setCloudSyncEnabled = useCallback((enabled: boolean) => updateSettings({ cloudSyncEnabled: enabled }), [updateSettings]);
  const setNotificationsEnabled = useCallback((enabled: boolean) => updateSettings({ notificationsEnabled: enabled }), [updateSettings]);
  const setSoundEffectsEnabled = useCallback((enabled: boolean) => updateSettings({ soundEffectsEnabled: enabled }), [updateSettings]);

  const setNotificationSound = useCallback(
    (payload: { mode: 'default' } | { mode: 'custom'; uri: string; name: string }) => {
      updateSettings({
        notificationSoundMode: payload.mode,
        customNotificationSoundUri: payload.mode === 'custom' ? payload.uri : undefined,
        customNotificationSoundName: payload.mode === 'custom' ? payload.name : undefined,
      });
    },
    [updateSettings]
  );

  const ensureAiTaskChat = useCallback(
    (payload: { taskId: string; taskTitle: string; taskType: TaskType; taskDateISO?: string }) => {
      setState((previous) => {
        const existing = previous.aiTaskChats[payload.taskId];
        const nowISO = new Date().toISOString();

        if (existing) {
          return {
            ...previous,
            aiTaskChats: {
              ...previous.aiTaskChats,
              [payload.taskId]: {
                ...existing,
                taskTitle: payload.taskTitle.trim().length > 0 ? payload.taskTitle.trim() : existing.taskTitle,
                taskType: payload.taskType,
                taskDateISO: payload.taskDateISO,
                updatedAtISO: nowISO,
              },
            },
          };
        }

        return {
          ...previous,
          aiTaskChats: {
            ...previous.aiTaskChats,
            [payload.taskId]: {
              taskId: payload.taskId,
              taskTitle: payload.taskTitle.trim().length > 0 ? payload.taskTitle.trim() : 'Task',
              taskType: payload.taskType,
              taskDateISO: payload.taskDateISO,
              createdAtISO: nowISO,
              updatedAtISO: nowISO,
              messages: [],
            },
          },
        };
      });
    },
    []
  );

  const appendAiTaskChatMessage = useCallback(
    (payload: { taskId: string; role: AiChatRole; content: string }) => {
      const content = payload.content.trim();
      if (content.length === 0) {
        return;
      }

      setState((previous) => {
        const nowISO = new Date().toISOString();
        const existing = previous.aiTaskChats[payload.taskId];
        const nextMessage = {
          id: buildAiMessageId(),
          role: payload.role,
          content,
          createdAtISO: nowISO,
        };

        if (!existing) {
          return {
            ...previous,
            aiTaskChats: {
              ...previous.aiTaskChats,
              [payload.taskId]: {
                taskId: payload.taskId,
                taskTitle: 'Task',
                taskType: 'daily',
                createdAtISO: nowISO,
                updatedAtISO: nowISO,
                messages: [nextMessage],
              },
            },
            activeAiTaskId: payload.taskId,
          };
        }

        return {
          ...previous,
          aiTaskChats: {
            ...previous.aiTaskChats,
            [payload.taskId]: {
              ...existing,
              updatedAtISO: nowISO,
              messages: [...existing.messages, nextMessage],
            },
          },
          activeAiTaskId: payload.taskId,
        };
      });
    },
    []
  );

  const setActiveAiTask = useCallback((taskId: string | undefined) => {
    setState((previous) => ({
      ...previous,
      activeAiTaskId: taskId && previous.aiTaskChats[taskId] ? taskId : undefined,
    }));
  }, []);

  const getActiveAiTaskChat = useCallback(
    () => (state.activeAiTaskId ? state.aiTaskChats[state.activeAiTaskId] : undefined),
    [state.activeAiTaskId, state.aiTaskChats]
  );

  const setPlanTier = useCallback((planTier: PlanTier) => {
    setState((previous) => {
      if (previous.monetization.planTier === planTier) {
        return previous;
      }

      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          planTier,
        },
      };
    });
  }, []);

  const setDeveloperPlanTierOverride = useCallback((planTier: PlanTier | undefined) => {
    setState((previous) => {
      if (previous.monetization.developerPlanTierOverride === planTier) {
        return previous;
      }

      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          developerPlanTierOverride: planTier,
        },
      };
    });
  }, []);

  const syncMonetizationDate = useCallback((now: Date = new Date()) => {
    setState((previous) => {
      const refreshedUsageCounters = refreshUsageCountersForDate(previous.monetization.usageCounters, now);
      const refreshedPromptState = refreshPaywallPromptForDate(previous.monetization.paywallPromptState, now);

      if (
        refreshedUsageCounters === previous.monetization.usageCounters &&
        refreshedPromptState === previous.monetization.paywallPromptState
      ) {
        return previous;
      }

      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          usageCounters: refreshedUsageCounters,
          paywallPromptState: refreshedPromptState,
        },
      };
    });
  }, []);

  const canUseFeature = useCallback(
    (featureKey: ProFeatureKey, now: Date = new Date()): FeatureGateResult => {
      const refreshedUsageCounters = refreshUsageCountersForDate(state.monetization.usageCounters, now);
      return canUseFeatureInternal(state.monetization.planTier, refreshedUsageCounters, featureKey);
    },
    [state.monetization.planTier, state.monetization.usageCounters]
  );

  const canShowFullScreenPaywall = useCallback(
    (nowISO: string = new Date().toISOString()): boolean => {
      const now = new Date(nowISO);
      const refreshedPromptState = refreshPaywallPromptForDate(state.monetization.paywallPromptState, now);
      return canShowFullScreenPaywallInternal(refreshedPromptState, nowISO);
    },
    [state.monetization.paywallPromptState]
  );

  const canShowInlinePaywall = useCallback(
    (nowISO: string = new Date().toISOString()): boolean => {
      const now = new Date(nowISO);
      const refreshedPromptState = refreshPaywallPromptForDate(state.monetization.paywallPromptState, now);
      return canShowInlinePaywallInternal(refreshedPromptState, nowISO);
    },
    [state.monetization.paywallPromptState]
  );

  const markFullScreenPaywallShown = useCallback((nowISO: string = new Date().toISOString()) => {
    const now = new Date(nowISO);
    setState((previous) => {
      const refreshedPromptState = refreshPaywallPromptForDate(previous.monetization.paywallPromptState, now);
      const nextPromptState = markFullScreenPaywallShownInternal(refreshedPromptState, nowISO);
      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          paywallPromptState: nextPromptState,
        },
      };
    });
  }, []);

  const markInlinePaywallShown = useCallback((now: Date = new Date()) => {
    setState((previous) => {
      const nextPromptState = markInlinePaywallShownInternal(previous.monetization.paywallPromptState, now);
      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          paywallPromptState: nextPromptState,
        },
      };
    });
  }, []);

  const markPaywallDismissed = useCallback((now: Date = new Date()) => {
    setState((previous) => {
      const nextPromptState = markPaywallDismissedInternal(previous.monetization.paywallPromptState, now);
      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          paywallPromptState: nextPromptState,
        },
      };
    });
  }, []);

  const setValueMomentShown = useCallback((shown = true) => {
    setState((previous) => {
      if (previous.monetization.paywallPromptState.valueMomentShown === shown) {
        return previous;
      }
      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          paywallPromptState: {
            ...previous.monetization.paywallPromptState,
            valueMomentShown: shown,
          },
        },
      };
    });
  }, []);

  const setFallbackShown = useCallback((shown = true) => {
    setState((previous) => {
      if (previous.monetization.paywallPromptState.fallbackShown === shown) {
        return previous;
      }
      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          paywallPromptState: {
            ...previous.monetization.paywallPromptState,
            fallbackShown: shown,
          },
        },
      };
    });
  }, []);

  const resetPaywallSessionState = useCallback(() => {
    setState((previous) => {
      const nextPromptState = resetPaywallSessionFlag(previous.monetization.paywallPromptState);
      if (nextPromptState === previous.monetization.paywallPromptState) {
        return previous;
      }
      return {
        ...previous,
        monetization: {
          ...previous.monetization,
          paywallPromptState: nextPromptState,
        },
      };
    });
  }, []);

  const queuePaywallPrompt = useCallback((request: PaywallPromptRequest) => setQueuedPaywallPrompt(request), []);
  const clearQueuedPaywallPrompt = useCallback(() => setQueuedPaywallPrompt(null), []);
  const showInlinePaywallPrompt = useCallback((prompt: InlinePaywallPrompt) => setInlinePaywallPrompt(prompt), []);
  const dismissInlinePaywallPrompt = useCallback(() => setInlinePaywallPrompt(null), []);

  const applyMidnightAutofail = useCallback((referenceDateISO?: string) => {
    setState((previous) => {
      const todayISO = referenceDateISO ?? toDateISO(new Date());
      const yesterdayISO = toDateISO(addDays(parseDateISO(todayISO), -1));
      const lastProcessedISO =
        previous.lastAutoFailCheckISO ?? toDateISO(addDays(parseDateISO(todayISO), -2));

      if (!isDateISOBefore(lastProcessedISO, todayISO)) {
        return previous;
      }

      let nextLogs = { ...previous.logsByDate };
      let nextImportantHistory = previous.importantHistory;
      let cursorISO = toDateISO(addDays(parseDateISO(lastProcessedISO), 1));
      let hadChange = false;

      while (isDateISOBefore(cursorISO, todayISO)) {
        const dailyTasks = getResolvedDailyTasksForDateFromState(previous, cursorISO);
        const oneTimeTasks = getOneTimeTasksForDateFromState(previous, cursorISO);
        if (dailyTasks.length > 0 || oneTimeTasks.length > 0) {
          const dayLog = nextLogs[cursorISO] ?? createEmptyDayLog(cursorISO);
          let nextDayLog = dayLog;
          let dayChanged = false;

          dailyTasks.forEach((task) => {
            const current = nextDayLog.dailyTaskStates[task.id] ?? 'default';
            if (current === 'default') {
              nextDayLog = {
                ...nextDayLog,
                dailyTaskStates: {
                  ...nextDayLog.dailyTaskStates,
                  [task.id]: 'uncompleted',
                },
              };
              dayChanged = true;
            }
          });

          oneTimeTasks.forEach((task) => {
            const current = nextDayLog.oneTimeTaskStates[task.id] ?? 'default';
            if (current === 'default') {
              nextDayLog = {
                ...nextDayLog,
                oneTimeTaskStates: {
                  ...nextDayLog.oneTimeTaskStates,
                  [task.id]: 'uncompleted',
                },
              };
              dayChanged = true;

              if (task.important) {
                nextImportantHistory = upsertOneTimeImportantHistory(nextImportantHistory, {
                  taskId: task.id,
                  taskTitle: task.title,
                  dateISO: task.dateISO,
                  status: 'missed',
                });
                hadChange = true;
              }
            }
          });

          if (dayChanged || !nextDayLog.autoFailedAtMidnight) {
            nextDayLog = {
              ...nextDayLog,
              autoFailedAtMidnight: true,
            };
            hadChange = true;
          }

          nextLogs[cursorISO] = nextDayLog;
        }

        cursorISO = toDateISO(addDays(parseDateISO(cursorISO), 1));
      }

      const completedPastOneTimeTaskIds = previous.oneTimeTasks
        .filter((task) => {
          if (!isDateISOBefore(task.dateISO, todayISO)) {
            return false;
          }
          const taskState = getTaskStateFromLog(nextLogs[task.dateISO], 'one-time', task.id);
          return taskState === 'completed';
        })
        .map((task) => task.id);

      let nextOneTimeTasks = previous.oneTimeTasks;
      if (completedPastOneTimeTaskIds.length > 0) {
        const completedPastTaskIdSet = new Set(completedPastOneTimeTaskIds);
        nextOneTimeTasks = previous.oneTimeTasks.filter((task) => !completedPastTaskIdSet.has(task.id));
        completedPastOneTimeTaskIds.forEach((taskId) => {
          nextLogs = removeOneTimeTaskStateFromLogs(nextLogs, taskId);
        });
        hadChange = true;
      }

      if (!hadChange && previous.lastAutoFailCheckISO === yesterdayISO) {
        return previous;
      }

      return {
        ...previous,
        oneTimeTasks: nextOneTimeTasks,
        logsByDate: nextLogs,
        importantHistory: nextImportantHistory,
        lastAutoFailCheckISO: yesterdayISO,
      };
    });
  }, []);

  const resetAllData = useCallback(async () => {
    await clearAppState();
    setQueuedPaywallPrompt(null);
    setInlinePaywallPrompt(null);
    setState(DEFAULT_APP_STATE);
  }, []);

  const value = useMemo<AppStoreContextValue>(
    () => ({
      state,
      isHydrated,
      queuedPaywallPrompt,
      inlinePaywallPrompt,
      ensureDayLog,
      getResolvedDailyTasksForDate,
      getOneTimeTasksForDate,
      getTaskState,
      cycleTaskState,
      setTaskState,
      addDailyTask,
      updateDailyTask,
      updateDailyTaskForDate,
      deleteDailyTaskWithUndo,
      undoDeleteDailyTask,
      removeDailyTask,
      moveDailyTask,
      addOneTimeTask,
      updateOneTimeTask,
      deleteOneTimeTaskWithUndo,
      undoDeleteOneTimeTask,
      removeOneTimeTask,
      moveOneTimeTaskInDate,
      setDayReflection,
      setCheckinTimes,
      setDailyCheckinReminderSettings,
      setDailyReminderBurstsForDate,
      setTodayScreenSections,
      setHistoryScreenSections,
      setShowDaySummarySection,
      setShowWeekSummarySection,
      setTypographyFontFamily,
      setThemePreference,
      setCloudSyncEnabled,
      setNotificationsEnabled,
      setSoundEffectsEnabled,
      setNotificationSound,
      ensureAiTaskChat,
      appendAiTaskChatMessage,
      setActiveAiTask,
      getActiveAiTaskChat,
      setPlanTier,
      setDeveloperPlanTierOverride,
      syncMonetizationDate,
      canUseFeature,
      canShowFullScreenPaywall,
      canShowInlinePaywall,
      markFullScreenPaywallShown,
      markInlinePaywallShown,
      markPaywallDismissed,
      setValueMomentShown,
      setFallbackShown,
      resetPaywallSessionState,
      queuePaywallPrompt,
      clearQueuedPaywallPrompt,
      showInlinePaywallPrompt,
      dismissInlinePaywallPrompt,
      applyMidnightAutofail,
      resetAllData,
    }),
    [
      addDailyTask,
      addOneTimeTask,
      applyMidnightAutofail,
      cycleTaskState,
      deleteDailyTaskWithUndo,
      deleteOneTimeTaskWithUndo,
      ensureDayLog,
      getOneTimeTasksForDate,
      getResolvedDailyTasksForDate,
      getTaskState,
      inlinePaywallPrompt,
      isHydrated,
      queuedPaywallPrompt,
      removeDailyTask,
      moveDailyTask,
      removeOneTimeTask,
      moveOneTimeTaskInDate,
      resetAllData,
      resetPaywallSessionState,
      clearQueuedPaywallPrompt,
      queuePaywallPrompt,
      setDayReflection,
      setFallbackShown,
      setCheckinTimes,
      setPlanTier,
      setValueMomentShown,
      setDailyCheckinReminderSettings,
      setDailyReminderBurstsForDate,
      setTodayScreenSections,
      setHistoryScreenSections,
      setShowDaySummarySection,
      setShowWeekSummarySection,
      syncMonetizationDate,
      canUseFeature,
      canShowFullScreenPaywall,
      canShowInlinePaywall,
      markFullScreenPaywallShown,
      markInlinePaywallShown,
      markPaywallDismissed,
      setNotificationSound,
      setNotificationsEnabled,
      setSoundEffectsEnabled,
      setTaskState,
      setThemePreference,
      setCloudSyncEnabled,
      setTypographyFontFamily,
      ensureAiTaskChat,
      appendAiTaskChatMessage,
      setActiveAiTask,
      getActiveAiTaskChat,
      setDeveloperPlanTierOverride,
      showInlinePaywallPrompt,
      dismissInlinePaywallPrompt,
      state,
      undoDeleteDailyTask,
      undoDeleteOneTimeTask,
      updateDailyTask,
      updateDailyTaskForDate,
      updateOneTimeTask,
    ]
  );

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore(): AppStoreContextValue {
  const context = useContext(AppStoreContext);
  if (!context) {
    throw new Error('useAppStore must be used inside AppStoreProvider');
  }

  return context;
}
