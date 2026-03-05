import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  ALL_WEEKDAYS,
  createEmptyDayLog,
  DEFAULT_APP_STATE,
  DEFAULT_CHECKIN_TIMES,
  DEFAULT_MONETIZATION_STATE,
  DEFAULT_PAYWALL_PROMPT_STATE,
  DEFAULT_SETTINGS,
  DEFAULT_USAGE_COUNTERS,
  normalizeHistoryScreenSections,
  normalizeDailyCheckinReminderSettings,
  normalizeTodayScreenSections,
  normalizeTaskReminderSettings,
  sanitizeCheckinTime,
  sanitizeTaskReminderCount,
  sanitizeTaskReminderIntervalMinutes,
  sanitizeWeekdays,
  type AppState,
  type DailyTask,
  type DailyReminderBurst,
  type DailyTaskOverride,
  type DayLog,
  type AiTaskChat,
  type AiChatMessage,
  type ImportantHistoryEntry,
  type ImportantHistoryStatus,
  type MonetizationState,
  type OneTimeTask,
  type PaywallPromptState,
  type PlanTier,
  type TaskState,
  type ThemePreference,
  type UsageCounters,
} from '../types/models';
import { isValidDateISO, toDateISO } from '../utils/date';

const APP_STATE_KEY = 'checkin-app-state-v1';

function sanitizeTaskState(value: unknown): TaskState {
  return value === true || value === 'completed'
    ? 'completed'
    : value === false || value === 'uncompleted'
      ? 'uncompleted'
      : 'default';
}

function sanitizeThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : DEFAULT_SETTINGS.themePreference;
}

function sanitizePlanTier(value: unknown): PlanTier {
  return value === 'free' || value === 'trial' || value === 'pro' ? value : DEFAULT_MONETIZATION_STATE.planTier;
}

function sanitizeUsageCounters(value: unknown): UsageCounters {
  if (!value || typeof value !== 'object') {
    return {
      ...DEFAULT_USAGE_COUNTERS,
      dateKeyLocal: toDateISO(new Date()),
    };
  }

  const raw = value as Partial<UsageCounters>;
  const todayISO = toDateISO(new Date());

  return {
    dateKeyLocal: typeof raw.dateKeyLocal === 'string' && isValidDateISO(raw.dateKeyLocal) ? raw.dateKeyLocal : todayISO,
    aiResponsesUsed:
      typeof raw.aiResponsesUsed === 'number' && Number.isFinite(raw.aiResponsesUsed) && raw.aiResponsesUsed >= 0
        ? Math.floor(raw.aiResponsesUsed)
        : 0,
    voiceCommandsUsed:
      typeof raw.voiceCommandsUsed === 'number' && Number.isFinite(raw.voiceCommandsUsed) && raw.voiceCommandsUsed >= 0
        ? Math.floor(raw.voiceCommandsUsed)
        : 0,
  };
}

function sanitizePaywallPromptState(value: unknown): PaywallPromptState {
  if (!value || typeof value !== 'object') {
    return {
      ...DEFAULT_PAYWALL_PROMPT_STATE,
      lastInlineDateKeyLocal: toDateISO(new Date()),
      fullScreenShownThisSession: false,
    };
  }

  const raw = value as Partial<PaywallPromptState>;
  const todayISO = toDateISO(new Date());

  return {
    lastFullScreenAtISO:
      typeof raw.lastFullScreenAtISO === 'string' && raw.lastFullScreenAtISO.trim().length > 0
        ? raw.lastFullScreenAtISO
        : undefined,
    suppressAllUntilISO:
      typeof raw.suppressAllUntilISO === 'string' && raw.suppressAllUntilISO.trim().length > 0
        ? raw.suppressAllUntilISO
        : undefined,
    lastInlineDateKeyLocal:
      typeof raw.lastInlineDateKeyLocal === 'string' && isValidDateISO(raw.lastInlineDateKeyLocal)
        ? raw.lastInlineDateKeyLocal
        : todayISO,
    inlineShownToday:
      typeof raw.inlineShownToday === 'number' && Number.isFinite(raw.inlineShownToday) && raw.inlineShownToday >= 0
        ? Math.floor(raw.inlineShownToday)
        : 0,
    valueMomentShown: raw.valueMomentShown === true,
    fallbackShown: raw.fallbackShown === true,
    fullScreenShownThisSession: false,
  };
}

function sanitizeMonetizationState(value: unknown): MonetizationState {
  if (!value || typeof value !== 'object') {
    return {
      ...DEFAULT_MONETIZATION_STATE,
      usageCounters: {
        ...DEFAULT_USAGE_COUNTERS,
        dateKeyLocal: toDateISO(new Date()),
      },
      paywallPromptState: {
        ...DEFAULT_PAYWALL_PROMPT_STATE,
        lastInlineDateKeyLocal: toDateISO(new Date()),
        fullScreenShownThisSession: false,
      },
    };
  }

  const raw = value as Partial<MonetizationState>;
  return {
    planTier: sanitizePlanTier(raw.planTier),
    developerPlanTierOverride:
      raw.developerPlanTierOverride === undefined ? undefined : sanitizePlanTier(raw.developerPlanTierOverride),
    usageCounters: sanitizeUsageCounters(raw.usageCounters),
    paywallPromptState: sanitizePaywallPromptState(raw.paywallPromptState),
  };
}

function sanitizeDateISO(value: unknown): string {
  if (typeof value === 'string' && isValidDateISO(value)) {
    return value;
  }
  return toDateISO(new Date());
}

function sanitizeOptionalDayNote(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function sanitizeImportantHistoryStatus(value: unknown): ImportantHistoryStatus {
  return value === 'missed' || value === 'done-late' || value === 'completed' ? value : 'completed';
}

function sanitizeDailyTask(value: unknown, index: number): DailyTask {
  const raw = value as Partial<DailyTask> | undefined;
  const dueTime =
    raw?.dueTime && typeof raw.dueTime === 'object'
      ? sanitizeCheckinTime(raw.dueTime)
      : undefined;
  const reminderSettings = normalizeTaskReminderSettings(
    raw?.reminderCount,
    raw?.reminderIntervalMinutes ?? (raw as { reminderDurationMinutes?: unknown } | undefined)?.reminderDurationMinutes
  );

  return {
    id:
      typeof raw?.id === 'string' && raw.id.trim().length > 0
        ? raw.id
        : `daily-${index + 1}`,
    type: 'daily',
    title:
      typeof raw?.title === 'string' && raw.title.trim().length > 0
        ? raw.title.trim()
        : `Daily task ${index + 1}`,
    important: raw?.important === true,
    dueTime,
    remindersEnabled: raw?.remindersEnabled === true,
    reminderCount: reminderSettings.reminderCount,
    reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
    createdAtISO:
      typeof raw?.createdAtISO === 'string' && raw.createdAtISO.length > 0
        ? raw.createdAtISO
        : new Date().toISOString(),
    enabledWeekdays: sanitizeWeekdays(raw?.enabledWeekdays as number[] | undefined),
  };
}

function sanitizeOneTimeTask(value: unknown, index: number): OneTimeTask {
  const raw = value as Partial<OneTimeTask> | undefined;
  const dueTime =
    raw?.dueTime && typeof raw.dueTime === 'object'
      ? sanitizeCheckinTime(raw.dueTime)
      : undefined;
  const reminderSettings = normalizeTaskReminderSettings(
    raw?.reminderCount,
    raw?.reminderIntervalMinutes ?? (raw as { reminderDurationMinutes?: unknown } | undefined)?.reminderDurationMinutes
  );

  return {
    id:
      typeof raw?.id === 'string' && raw.id.trim().length > 0
        ? raw.id
        : `onetime-${index + 1}`,
    type: 'one-time',
    title:
      typeof raw?.title === 'string' && raw.title.trim().length > 0
        ? raw.title.trim()
        : `One-time task ${index + 1}`,
    important: raw?.important === true,
    dueTime,
    remindersEnabled: raw?.remindersEnabled === true,
    reminderCount: reminderSettings.reminderCount,
    reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
    createdAtISO:
      typeof raw?.createdAtISO === 'string' && raw.createdAtISO.length > 0
        ? raw.createdAtISO
        : new Date().toISOString(),
    dateISO: sanitizeDateISO(raw?.dateISO),
  };
}

function sanitizeDailyTaskOverride(value: unknown): DailyTaskOverride {
  const raw = value as Partial<DailyTaskOverride> | undefined;
  const hasReminderCountValue =
    typeof raw?.reminderCount === 'number' || typeof raw?.reminderCount === 'string';
  const legacyReminderDurationMinutes = (raw as { reminderDurationMinutes?: unknown } | undefined)
    ?.reminderDurationMinutes;
  const hasReminderIntervalValue =
    typeof raw?.reminderIntervalMinutes === 'number' ||
    typeof raw?.reminderIntervalMinutes === 'string' ||
    typeof legacyReminderDurationMinutes === 'number' ||
    typeof legacyReminderDurationMinutes === 'string';
  const reminderCount = hasReminderCountValue ? sanitizeTaskReminderCount(raw?.reminderCount) : undefined;
  const reminderIntervalMinutes = hasReminderIntervalValue
    ? sanitizeTaskReminderIntervalMinutes(raw?.reminderIntervalMinutes ?? legacyReminderDurationMinutes)
    : undefined;

  return {
    title: typeof raw?.title === 'string' ? raw.title.trim() : undefined,
    important: typeof raw?.important === 'boolean' ? raw.important : undefined,
    dueTime:
      raw?.dueTime === null
        ? null
        : raw?.dueTime && typeof raw.dueTime === 'object'
          ? sanitizeCheckinTime(raw.dueTime)
          : undefined,
    remindersEnabled:
      typeof raw?.remindersEnabled === 'boolean' ? raw.remindersEnabled : undefined,
    reminderCount,
    reminderIntervalMinutes,
  };
}

function sanitizeDayLog(dateISO: string, value: unknown): DayLog {
  const raw = value as Partial<DayLog> | undefined;
  const fallback = createEmptyDayLog(dateISO);
  const dailyTaskStates: Record<string, TaskState> = {};
  const oneTimeTaskStates: Record<string, TaskState> = {};

  if (raw?.dailyTaskStates && typeof raw.dailyTaskStates === 'object') {
    Object.entries(raw.dailyTaskStates).forEach(([taskId, taskState]) => {
      dailyTaskStates[taskId] = sanitizeTaskState(taskState);
    });
  }

  if (raw?.oneTimeTaskStates && typeof raw.oneTimeTaskStates === 'object') {
    Object.entries(raw.oneTimeTaskStates).forEach(([taskId, taskState]) => {
      oneTimeTaskStates[taskId] = sanitizeTaskState(taskState);
    });
  }

  return {
    ...fallback,
    dailyTaskStates,
    oneTimeTaskStates,
    dayHighlight: sanitizeOptionalDayNote(raw?.dayHighlight),
    dayWentPoorly: sanitizeOptionalDayNote(raw?.dayWentPoorly),
    autoFailedAtMidnight: raw?.autoFailedAtMidnight === true,
  };
}

function sanitizeImportantHistoryEntry(value: unknown, index: number): ImportantHistoryEntry {
  const raw = value as Partial<ImportantHistoryEntry> | undefined;
  return {
    id:
      typeof raw?.id === 'string' && raw.id.trim().length > 0
        ? raw.id
        : `important-${index + 1}`,
    taskId: typeof raw?.taskId === 'string' ? raw.taskId : '',
    taskType: raw?.taskType === 'one-time' ? 'one-time' : 'daily',
    taskTitle: typeof raw?.taskTitle === 'string' ? raw.taskTitle : 'Important task',
    dateISO: sanitizeDateISO(raw?.dateISO),
    completedAtISO:
      typeof raw?.completedAtISO === 'string' && raw.completedAtISO.length > 0
        ? raw.completedAtISO
        : new Date().toISOString(),
    status: sanitizeImportantHistoryStatus(raw?.status),
  };
}

function sanitizeDailyReminderBurst(value: unknown, index: number, dateISO: string): DailyReminderBurst {
  const raw = value as Partial<DailyReminderBurst> | undefined;
  return {
    id:
      typeof raw?.id === 'string' && raw.id.trim().length > 0
        ? raw.id
        : `${dateISO}-burst-${index + 1}`,
    dateISO,
    baseTime:
      raw?.baseTime && typeof raw.baseTime === 'object'
        ? sanitizeCheckinTime(raw.baseTime)
        : { hour: 0, minute: 0 },
    completedAt:
      typeof raw?.completedAt === 'string' && raw.completedAt.length > 0
        ? raw.completedAt
        : undefined,
  };
}

function sanitizeAiChatMessage(value: unknown, index: number): AiChatMessage {
  const raw = value as Partial<AiChatMessage> | undefined;
  const role = raw?.role === 'system' || raw?.role === 'user' || raw?.role === 'assistant' ? raw.role : 'assistant';
  const content = typeof raw?.content === 'string' ? raw.content.trim() : '';

  return {
    id: typeof raw?.id === 'string' && raw.id.trim().length > 0 ? raw.id : `ai-msg-${index + 1}`,
    role,
    content: content.length > 0 ? content : '...',
    createdAtISO:
      typeof raw?.createdAtISO === 'string' && raw.createdAtISO.length > 0
        ? raw.createdAtISO
        : new Date().toISOString(),
  };
}

function sanitizeAiTaskChat(value: unknown): AiTaskChat | null {
  const raw = value as Partial<AiTaskChat> | undefined;
  if (!raw || typeof raw.taskId !== 'string' || raw.taskId.trim().length === 0) {
    return null;
  }

  const messages = Array.isArray(raw.messages) ? raw.messages.map((message, index) => sanitizeAiChatMessage(message, index)) : [];
  const createdAtISO =
    typeof raw.createdAtISO === 'string' && raw.createdAtISO.length > 0
      ? raw.createdAtISO
      : new Date().toISOString();
  const updatedAtISO =
    typeof raw.updatedAtISO === 'string' && raw.updatedAtISO.length > 0 ? raw.updatedAtISO : createdAtISO;

  return {
    taskId: raw.taskId,
    taskTitle:
      typeof raw.taskTitle === 'string' && raw.taskTitle.trim().length > 0 ? raw.taskTitle.trim() : 'Task',
    taskType: raw.taskType === 'one-time' ? 'one-time' : 'daily',
    taskDateISO: raw.taskDateISO === undefined ? undefined : sanitizeDateISO(raw.taskDateISO),
    createdAtISO,
    updatedAtISO,
    messages,
  };
}

function migrateFromLegacy(raw: Record<string, unknown>): AppState {
  const legacySettings = (raw.settings ?? {}) as Record<string, unknown>;
  const legacyTaskNames = Array.isArray(legacySettings.workTasks)
    ? legacySettings.workTasks
    : [];
  const normalizedLegacyDailyReminderSettings = normalizeDailyCheckinReminderSettings(
    legacySettings.dailyCheckinReminderCount,
    legacySettings.dailyCheckinReminderIntervalMinutes
  );
  const normalizedLegacyTodayScreenSections = normalizeTodayScreenSections(legacySettings.todayScreenSections);
  const normalizedLegacyHistoryScreenSections = normalizeHistoryScreenSections(legacySettings.historyScreenSections);
  const dailyTasks =
    legacyTaskNames.length > 0
      ? legacyTaskNames.map((taskName, index) =>
          sanitizeDailyTask(
            {
              id: `daily-${index + 1}`,
              title: typeof taskName === 'string' ? taskName : `Daily task ${index + 1}`,
              type: 'daily',
              enabledWeekdays: ALL_WEEKDAYS,
            },
            index
          )
        )
      : DEFAULT_APP_STATE.dailyTasks;

  const logsByDate: Record<string, DayLog> = {};
  const legacyLogs = raw.logsByDate;
  if (legacyLogs && typeof legacyLogs === 'object') {
    Object.entries(legacyLogs as Record<string, unknown>).forEach(([dateISO, logValue]) => {
      const migratedLog = createEmptyDayLog(dateISO);
      const legacyLog = logValue as
        | {
            blocksCompleted?: unknown[];
          }
        | undefined;

      const blocks = Array.isArray(legacyLog?.blocksCompleted) ? legacyLog?.blocksCompleted : [];
      dailyTasks.forEach((task, index) => {
        migratedLog.dailyTaskStates[task.id] = sanitizeTaskState(blocks[index]);
      });
      logsByDate[dateISO] = migratedLog;
    });
  }

  return {
    settings: {
      notificationsEnabled:
        typeof legacySettings.notificationsEnabled === 'boolean'
          ? legacySettings.notificationsEnabled
          : DEFAULT_SETTINGS.notificationsEnabled,
      checkinTimes: Array.isArray(legacySettings.checkinTimes)
        ? legacySettings.checkinTimes
            .map((time) => sanitizeCheckinTime(time as { hour: number; minute: number }))
            .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute)
            )
        : DEFAULT_CHECKIN_TIMES,
      dailyCheckinReminderCount: normalizedLegacyDailyReminderSettings.reminderCount,
      dailyCheckinReminderIntervalMinutes: normalizedLegacyDailyReminderSettings.reminderIntervalMinutes,
      typographyFontFamily:
        typeof legacySettings.typographyFontFamily === 'string' &&
        legacySettings.typographyFontFamily.trim().length > 0
          ? legacySettings.typographyFontFamily
          : DEFAULT_SETTINGS.typographyFontFamily,
      themePreference: sanitizeThemePreference(legacySettings.themePreference),
      cloudSyncEnabled:
        typeof legacySettings.cloudSyncEnabled === 'boolean'
          ? legacySettings.cloudSyncEnabled
          : DEFAULT_SETTINGS.cloudSyncEnabled,
      notificationSoundMode:
        legacySettings.notificationSoundMode === 'custom' &&
        typeof legacySettings.customNotificationSoundUri === 'string'
          ? 'custom'
          : 'default',
      customNotificationSoundUri:
        typeof legacySettings.customNotificationSoundUri === 'string'
          ? legacySettings.customNotificationSoundUri
          : undefined,
      customNotificationSoundName:
        typeof legacySettings.customNotificationSoundName === 'string'
          ? legacySettings.customNotificationSoundName
          : undefined,
      todayScreenSections: normalizedLegacyTodayScreenSections,
      historyScreenSections: normalizedLegacyHistoryScreenSections,
      showDaySummarySection:
        typeof legacySettings.showDaySummarySection === 'boolean'
          ? legacySettings.showDaySummarySection
          : DEFAULT_SETTINGS.showDaySummarySection,
      showWeekSummarySection:
        typeof legacySettings.showWeekSummarySection === 'boolean'
          ? legacySettings.showWeekSummarySection
          : DEFAULT_SETTINGS.showWeekSummarySection,
      soundEffectsEnabled: DEFAULT_SETTINGS.soundEffectsEnabled,
    },
    monetization: sanitizeMonetizationState(undefined),
    dailyTasks,
    oneTimeTasks: [],
    dailyTaskOverridesByDate: {},
    logsByDate,
    dailyReminderBurstsByDate: {},
    importantHistory: [],
    aiTaskChats: {},
    activeAiTaskId: undefined,
    lastAutoFailCheckISO: undefined,
  };
}

export function normalizeAppState(input: unknown): AppState {
  if (!input || typeof input !== 'object') {
    return DEFAULT_APP_STATE;
  }

  const raw = input as Record<string, unknown>;
  const hasNewShape = Array.isArray(raw.dailyTasks) || Array.isArray(raw.oneTimeTasks);
  if (!hasNewShape) {
    return migrateFromLegacy(raw);
  }

  const settings = (raw.settings ?? {}) as Record<string, unknown>;
  const notificationSoundMode: 'default' | 'custom' =
    settings.notificationSoundMode === 'custom' &&
    typeof settings.customNotificationSoundUri === 'string' &&
    settings.customNotificationSoundUri.trim().length > 0
      ? 'custom'
      : 'default';

  const normalizedCheckinTimes = Array.isArray(settings.checkinTimes)
    ? settings.checkinTimes
        .map((time) => sanitizeCheckinTime(time as { hour: number; minute: number }))
        .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute))
    : DEFAULT_CHECKIN_TIMES;
  const normalizedDailyReminderSettings = normalizeDailyCheckinReminderSettings(
    settings.dailyCheckinReminderCount,
    settings.dailyCheckinReminderIntervalMinutes
  );
  const normalizedTodayScreenSections = normalizeTodayScreenSections(settings.todayScreenSections);
  const normalizedHistoryScreenSections = normalizeHistoryScreenSections(settings.historyScreenSections);

  const dailyTasks = Array.isArray(raw.dailyTasks)
    ? raw.dailyTasks.map((task, index) => sanitizeDailyTask(task, index))
    : DEFAULT_APP_STATE.dailyTasks;
  const oneTimeTasks = Array.isArray(raw.oneTimeTasks)
    ? raw.oneTimeTasks.map((task, index) => sanitizeOneTimeTask(task, index))
    : [];

  const dailyTaskOverridesByDate: Record<string, Record<string, DailyTaskOverride>> = {};
  if (raw.dailyTaskOverridesByDate && typeof raw.dailyTaskOverridesByDate === 'object') {
    Object.entries(raw.dailyTaskOverridesByDate as Record<string, unknown>).forEach(
      ([dateISO, taskOverrides]) => {
        const byTask: Record<string, DailyTaskOverride> = {};
        if (taskOverrides && typeof taskOverrides === 'object') {
          Object.entries(taskOverrides as Record<string, unknown>).forEach(([taskId, overrideValue]) => {
            byTask[taskId] = sanitizeDailyTaskOverride(overrideValue);
          });
        }
        dailyTaskOverridesByDate[dateISO] = byTask;
      }
    );
  }

  const logsByDate: Record<string, DayLog> = {};
  if (raw.logsByDate && typeof raw.logsByDate === 'object') {
    Object.entries(raw.logsByDate as Record<string, unknown>).forEach(([dateISO, dayLog]) => {
      logsByDate[dateISO] = sanitizeDayLog(dateISO, dayLog);
    });
  }

  const importantHistory = Array.isArray(raw.importantHistory)
    ? raw.importantHistory.map((entry, index) => sanitizeImportantHistoryEntry(entry, index))
    : [];

  const dailyReminderBurstsByDate: Record<string, DailyReminderBurst[]> = {};
  if (raw.dailyReminderBurstsByDate && typeof raw.dailyReminderBurstsByDate === 'object') {
    Object.entries(raw.dailyReminderBurstsByDate as Record<string, unknown>).forEach(([dateISO, bursts]) => {
      if (!Array.isArray(bursts)) {
        dailyReminderBurstsByDate[dateISO] = [];
        return;
      }
      dailyReminderBurstsByDate[dateISO] = bursts.map((burst, index) =>
        sanitizeDailyReminderBurst(burst, index, dateISO)
      );
    });
  }

  const aiTaskChats: Record<string, AiTaskChat> = {};
  if (raw.aiTaskChats && typeof raw.aiTaskChats === 'object') {
    Object.entries(raw.aiTaskChats as Record<string, unknown>).forEach(([taskId, chat]) => {
      const sanitized = sanitizeAiTaskChat(chat);
      if (!sanitized) {
        return;
      }
      aiTaskChats[taskId] = sanitized;
    });
  }

  const activeAiTaskId =
    typeof raw.activeAiTaskId === 'string' && aiTaskChats[raw.activeAiTaskId] ? raw.activeAiTaskId : undefined;

  return {
    settings: {
      notificationsEnabled:
        typeof settings.notificationsEnabled === 'boolean'
          ? settings.notificationsEnabled
          : DEFAULT_SETTINGS.notificationsEnabled,
      checkinTimes: normalizedCheckinTimes,
      dailyCheckinReminderCount: normalizedDailyReminderSettings.reminderCount,
      dailyCheckinReminderIntervalMinutes: normalizedDailyReminderSettings.reminderIntervalMinutes,
      typographyFontFamily:
        typeof settings.typographyFontFamily === 'string' &&
        settings.typographyFontFamily.trim().length > 0
          ? settings.typographyFontFamily
          : DEFAULT_SETTINGS.typographyFontFamily,
      themePreference: sanitizeThemePreference(settings.themePreference),
      cloudSyncEnabled:
        typeof settings.cloudSyncEnabled === 'boolean'
          ? settings.cloudSyncEnabled
          : DEFAULT_SETTINGS.cloudSyncEnabled,
      notificationSoundMode,
      customNotificationSoundUri:
        notificationSoundMode === 'custom' && typeof settings.customNotificationSoundUri === 'string'
          ? settings.customNotificationSoundUri
          : undefined,
      customNotificationSoundName:
        notificationSoundMode === 'custom' && typeof settings.customNotificationSoundName === 'string'
          ? settings.customNotificationSoundName
          : undefined,
      todayScreenSections: normalizedTodayScreenSections,
      historyScreenSections: normalizedHistoryScreenSections,
      showDaySummarySection:
        typeof settings.showDaySummarySection === 'boolean'
          ? settings.showDaySummarySection
          : DEFAULT_SETTINGS.showDaySummarySection,
      showWeekSummarySection:
        typeof settings.showWeekSummarySection === 'boolean'
          ? settings.showWeekSummarySection
          : DEFAULT_SETTINGS.showWeekSummarySection,
      soundEffectsEnabled:
        typeof settings.soundEffectsEnabled === 'boolean'
          ? settings.soundEffectsEnabled
          : DEFAULT_SETTINGS.soundEffectsEnabled,
    },
    monetization: sanitizeMonetizationState(raw.monetization),
    dailyTasks,
    oneTimeTasks,
    dailyTaskOverridesByDate,
    logsByDate,
    dailyReminderBurstsByDate,
    importantHistory,
    aiTaskChats,
    activeAiTaskId,
    lastAutoFailCheckISO:
      typeof raw.lastAutoFailCheckISO === 'string' ? sanitizeDateISO(raw.lastAutoFailCheckISO) : undefined,
  };
}

export async function loadAppState(): Promise<AppState> {
  const rawValue = await AsyncStorage.getItem(APP_STATE_KEY);
  if (!rawValue) {
    return DEFAULT_APP_STATE;
  }

  try {
    return normalizeAppState(JSON.parse(rawValue));
  } catch {
    return DEFAULT_APP_STATE;
  }
}

export async function saveAppState(state: AppState): Promise<void> {
  await AsyncStorage.setItem(APP_STATE_KEY, JSON.stringify(state));
}

export async function clearAppState(): Promise<void> {
  await AsyncStorage.removeItem(APP_STATE_KEY);
}
