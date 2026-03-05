export type CheckinTime = {
  hour: number;
  minute: number;
};

export type TaskState = 'default' | 'completed' | 'uncompleted';
export type ThemePreference = 'system' | 'light' | 'dark';
export type TaskType = 'daily' | 'one-time';
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type ImportantHistoryStatus = 'completed' | 'missed' | 'done-late';
export type PlanTier = 'free' | 'trial' | 'pro';
export type ProFeatureKey = 'ai_coach' | 'voice_commands' | 'smart_reminders' | 'history_full' | 'cloud_sync';
export type FreeLimitErrorCode =
  | 'ai_pro_required'
  | 'important_task_pro_required'
  | 'daily_task_limit'
  | 'one_time_task_limit'
  | 'daily_checkin_limit'
  | 'per_task_reminder_limit';

export type AppStoreMutationResult<T = string> =
  | {
      ok: true;
      value?: T;
    }
  | {
      ok: false;
      errorCode: FreeLimitErrorCode;
    };

export type UsageCounters = {
  dateKeyLocal: string;
  aiResponsesUsed: number;
  voiceCommandsUsed: number;
};

export type PaywallPromptState = {
  lastFullScreenAtISO?: string;
  suppressAllUntilISO?: string;
  lastInlineDateKeyLocal?: string;
  inlineShownToday: number;
  valueMomentShown: boolean;
  fallbackShown: boolean;
  fullScreenShownThisSession: boolean;
};

export type MonetizationState = {
  planTier: PlanTier;
  developerPlanTierOverride?: PlanTier;
  usageCounters: UsageCounters;
  paywallPromptState: PaywallPromptState;
};

export const HIGHLIGHT_ICON_IDS = [
  'sparkles',
  'star',
  'trophy',
  'heart',
  'sun',
  'lightbulb',
  'rocket',
  'music',
  'gift',
  'fire',
] as const;
export type HighlightIconId = (typeof HIGHLIGHT_ICON_IDS)[number];
export const DEFAULT_HIGHLIGHT_ICON_ID: HighlightIconId = 'sparkles';

export const CHALLENGE_ICON_IDS = [
  'exclamation-triangle',
  'x-circle',
  'bug',
  'shield-exclamation',
  'hand-raised',
  'no-symbol',
  'stop-circle',
  'trash',
  'wrench',
  'bolt-slash',
] as const;
export type ChallengeIconId = (typeof CHALLENGE_ICON_IDS)[number];
export const DEFAULT_CHALLENGE_ICON_ID: ChallengeIconId = 'exclamation-triangle';

type BaseTask = {
  id: string;
  title: string;
  important: boolean;
  dueTime?: CheckinTime;
  remindersEnabled: boolean;
  reminderCount: number;
  reminderIntervalMinutes: number;
  createdAtISO: string;
};

export type DailyTask = BaseTask & {
  type: 'daily';
  enabledWeekdays: WeekdayIndex[];
};

export type OneTimeTask = BaseTask & {
  type: 'one-time';
  dateISO: string;
};

export type DailyTaskOverride = {
  title?: string;
  important?: boolean;
  dueTime?: CheckinTime | null;
  remindersEnabled?: boolean;
  reminderCount?: number;
  reminderIntervalMinutes?: number;
};

export type DayLog = {
  dateISO: string;
  dailyTaskStates: Record<string, TaskState>;
  oneTimeTaskStates: Record<string, TaskState>;
  dayHighlight?: string;
  dayHighlightIconId?: HighlightIconId;
  dayWentPoorly?: string;
  dayWentPoorlyIconId?: ChallengeIconId;
  autoFailedAtMidnight?: boolean;
};

export type ImportantHistoryEntry = {
  id: string;
  taskId: string;
  taskType: TaskType;
  taskTitle: string;
  dateISO: string;
  completedAtISO: string;
  status: ImportantHistoryStatus;
};

export type AiChatRole = 'system' | 'user' | 'assistant';

export type AiChatMessage = {
  id: string;
  role: AiChatRole;
  content: string;
  createdAtISO: string;
};

export type AiTaskChat = {
  taskId: string;
  taskTitle: string;
  taskType: TaskType;
  taskDateISO?: string;
  createdAtISO: string;
  updatedAtISO: string;
  messages: AiChatMessage[];
};

export type DailyReminderBurst = {
  id: string;
  dateISO: string;
  baseTime: CheckinTime;
  completedAt?: string;
};

export const DEFAULT_TASK_REMINDER_COUNT = 6;
export const MIN_TASK_REMINDER_COUNT = 1;
export const MAX_TASK_REMINDER_COUNT = 12;
export const DEFAULT_TASK_REMINDER_INTERVAL_MINUTES = 5;
export const MIN_TASK_REMINDER_INTERVAL_MINUTES = 1;
export const MAX_TASK_REMINDER_INTERVAL_MINUTES = 120;

export const DEFAULT_DAILY_CHECKIN_REMINDER_COUNT = 6;
export const MIN_DAILY_CHECKIN_REMINDER_COUNT = 1;
export const MAX_DAILY_CHECKIN_REMINDER_COUNT = 12;
export const DEFAULT_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES = 10;
export const MIN_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES = 1;
export const MAX_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES = 120;

export const DEFAULT_CHECKIN_TIMES: CheckinTime[] = [
  { hour: 13, minute: 0 },
  { hour: 17, minute: 0 },
  { hour: 21, minute: 30 },
];

export const TODAY_SCREEN_SECTION_IDS = [
  'daily-tasks',
  'daily-reflection',
  'one-time-tasks',
  'tasks-coming-up',
] as const;
export type TodayScreenSectionId = (typeof TODAY_SCREEN_SECTION_IDS)[number];
export const TODAY_DAILY_TASKS_SECTION_ID: TodayScreenSectionId = 'daily-tasks';
export const TODAY_ONE_TIME_TASKS_SECTION_ID: TodayScreenSectionId = 'one-time-tasks';

export const HISTORY_SCREEN_SECTION_IDS = [
  'history-calendar',
  'history-highlights',
  'history-important-completions',
] as const;
export type HistoryScreenSectionId = (typeof HISTORY_SCREEN_SECTION_IDS)[number];
export const HISTORY_CALENDAR_SECTION_ID: HistoryScreenSectionId = 'history-calendar';

export type ScreenSectionPreference<TSectionId extends string> = {
  id: TSectionId;
  enabled: boolean;
};

function createDefaultScreenSections<TSectionId extends string>(
  sectionIds: readonly TSectionId[]
): ScreenSectionPreference<TSectionId>[] {
  return sectionIds.map((id) => ({ id, enabled: true }));
}

export const DEFAULT_TODAY_SCREEN_SECTIONS = createDefaultScreenSections(TODAY_SCREEN_SECTION_IDS);
export const DEFAULT_HISTORY_SCREEN_SECTIONS = createDefaultScreenSections(HISTORY_SCREEN_SECTION_IDS);

function isTodayScreenSectionId(value: unknown): value is TodayScreenSectionId {
  return typeof value === 'string' && (TODAY_SCREEN_SECTION_IDS as readonly string[]).includes(value);
}

function isHistoryScreenSectionId(value: unknown): value is HistoryScreenSectionId {
  return typeof value === 'string' && (HISTORY_SCREEN_SECTION_IDS as readonly string[]).includes(value);
}

function normalizeScreenSections<TSectionId extends string>(payload: {
  value: unknown;
  defaultOrder: readonly TSectionId[];
  isSectionId: (value: unknown) => value is TSectionId;
  forceEnabledIds?: readonly TSectionId[];
}): ScreenSectionPreference<TSectionId>[] {
  const { value, defaultOrder, isSectionId, forceEnabledIds = [] } = payload;
  const orderedIds: TSectionId[] = [];
  const enabledById = new Map<TSectionId, boolean>();

  defaultOrder.forEach((id) => {
    enabledById.set(id, true);
  });

  if (Array.isArray(value)) {
    value.forEach((entry) => {
      if (!entry || typeof entry !== 'object') {
        return;
      }
      const rawEntry = entry as { id?: unknown; enabled?: unknown };
      if (!isSectionId(rawEntry.id)) {
        return;
      }
      if (!orderedIds.includes(rawEntry.id)) {
        orderedIds.push(rawEntry.id);
      }
      enabledById.set(rawEntry.id, typeof rawEntry.enabled === 'boolean' ? rawEntry.enabled : true);
    });
  }

  defaultOrder.forEach((id) => {
    if (!orderedIds.includes(id)) {
      orderedIds.push(id);
    }
  });

  const forceEnabled = new Set(forceEnabledIds);
  return orderedIds.map((id) => ({
    id,
    enabled: forceEnabled.has(id) ? true : enabledById.get(id) ?? true,
  }));
}

export function normalizeTodayScreenSections(value: unknown): ScreenSectionPreference<TodayScreenSectionId>[] {
  const normalized = normalizeScreenSections({
    value,
    defaultOrder: TODAY_SCREEN_SECTION_IDS,
    isSectionId: isTodayScreenSectionId,
  });
  const dailyEnabled = normalized.some((section) => section.id === TODAY_DAILY_TASKS_SECTION_ID && section.enabled);
  const oneTimeEnabled = normalized.some((section) => section.id === TODAY_ONE_TIME_TASKS_SECTION_ID && section.enabled);

  if (dailyEnabled || oneTimeEnabled) {
    return normalized;
  }

  return normalized.map((section) =>
    section.id === TODAY_DAILY_TASKS_SECTION_ID ? { ...section, enabled: true } : section
  );
}

export function normalizeHistoryScreenSections(value: unknown): ScreenSectionPreference<HistoryScreenSectionId>[] {
  return normalizeScreenSections({
    value,
    defaultOrder: HISTORY_SCREEN_SECTION_IDS,
    isSectionId: isHistoryScreenSectionId,
    forceEnabledIds: [HISTORY_CALENDAR_SECTION_ID],
  });
}

export type Settings = {
  notificationsEnabled: boolean;
  checkinTimes: CheckinTime[];
  dailyCheckinReminderCount: number;
  dailyCheckinReminderIntervalMinutes: number;
  typographyFontFamily: string;
  themePreference: ThemePreference;
  cloudSyncEnabled: boolean;
  notificationSoundMode: 'default' | 'custom';
  customNotificationSoundUri?: string;
  customNotificationSoundName?: string;
  todayScreenSections: ScreenSectionPreference<TodayScreenSectionId>[];
  historyScreenSections: ScreenSectionPreference<HistoryScreenSectionId>[];
  showDaySummarySection: boolean;
  showWeekSummarySection: boolean;
  soundEffectsEnabled: boolean;
};

export type AppState = {
  settings: Settings;
  monetization: MonetizationState;
  dailyTasks: DailyTask[];
  oneTimeTasks: OneTimeTask[];
  dailyTaskOverridesByDate: Record<string, Record<string, DailyTaskOverride>>;
  logsByDate: Record<string, DayLog>;
  dailyReminderBurstsByDate: Record<string, DailyReminderBurst[]>;
  importantHistory: ImportantHistoryEntry[];
  aiTaskChats: Record<string, AiTaskChat>;
  activeAiTaskId?: string;
  lastAutoFailCheckISO?: string;
};

export const ALL_WEEKDAYS: WeekdayIndex[] = [0, 1, 2, 3, 4, 5, 6];
const DEFAULT_CREATED_AT_ISO = '2026-01-01T00:00:00.000Z';

export const DEFAULT_DAILY_TASKS: DailyTask[] = [
  {
    id: 'daily-1',
    type: 'daily',
    title: 'Morning planning',
    important: false,
    remindersEnabled: false,
    reminderCount: DEFAULT_TASK_REMINDER_COUNT,
    reminderIntervalMinutes: DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
    createdAtISO: DEFAULT_CREATED_AT_ISO,
    enabledWeekdays: ALL_WEEKDAYS,
  },
  {
    id: 'daily-2',
    type: 'daily',
    title: 'Main work task',
    important: false,
    remindersEnabled: false,
    reminderCount: DEFAULT_TASK_REMINDER_COUNT,
    reminderIntervalMinutes: DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
    createdAtISO: DEFAULT_CREATED_AT_ISO,
    enabledWeekdays: ALL_WEEKDAYS,
  },
];

export const DEFAULT_SETTINGS: Settings = {
  notificationsEnabled: true,
  checkinTimes: DEFAULT_CHECKIN_TIMES,
  dailyCheckinReminderCount: DEFAULT_DAILY_CHECKIN_REMINDER_COUNT,
  dailyCheckinReminderIntervalMinutes: DEFAULT_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES,
  typographyFontFamily: 'Nunito_500Medium',
  themePreference: 'system',
  cloudSyncEnabled: false,
  notificationSoundMode: 'default',
  customNotificationSoundUri: undefined,
  customNotificationSoundName: undefined,
  todayScreenSections: DEFAULT_TODAY_SCREEN_SECTIONS.map((section) => ({ ...section })),
  historyScreenSections: DEFAULT_HISTORY_SCREEN_SECTIONS.map((section) => ({ ...section })),
  showDaySummarySection: true,
  showWeekSummarySection: true,
  soundEffectsEnabled: true,
};

function currentLocalDateISO(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const DEFAULT_USAGE_COUNTERS: UsageCounters = {
  dateKeyLocal: currentLocalDateISO(),
  aiResponsesUsed: 0,
  voiceCommandsUsed: 0,
};

export const DEFAULT_PAYWALL_PROMPT_STATE: PaywallPromptState = {
  lastFullScreenAtISO: undefined,
  suppressAllUntilISO: undefined,
  lastInlineDateKeyLocal: currentLocalDateISO(),
  inlineShownToday: 0,
  valueMomentShown: false,
  fallbackShown: false,
  fullScreenShownThisSession: false,
};

export const DEFAULT_MONETIZATION_STATE: MonetizationState = {
  planTier: 'free',
  developerPlanTierOverride: undefined,
  usageCounters: DEFAULT_USAGE_COUNTERS,
  paywallPromptState: DEFAULT_PAYWALL_PROMPT_STATE,
};

export const DEFAULT_APP_STATE: AppState = {
  settings: DEFAULT_SETTINGS,
  monetization: DEFAULT_MONETIZATION_STATE,
  dailyTasks: DEFAULT_DAILY_TASKS,
  oneTimeTasks: [],
  dailyTaskOverridesByDate: {},
  logsByDate: {},
  dailyReminderBurstsByDate: {},
  importantHistory: [],
  aiTaskChats: {},
  activeAiTaskId: undefined,
  lastAutoFailCheckISO: undefined,
};

export function nextTaskState(current: TaskState | undefined): TaskState {
  if (current === 'completed') {
    return 'uncompleted';
  }
  if (current === 'uncompleted') {
    return 'default';
  }
  return 'completed';
}

export function createEmptyDayLog(dateISO: string): DayLog {
  return {
    dateISO,
    dailyTaskStates: {},
    oneTimeTaskStates: {},
  };
}

export function sanitizeCheckinTime(time: CheckinTime): CheckinTime {
  return {
    hour: Math.min(23, Math.max(0, Number(time.hour) || 0)),
    minute: Math.min(59, Math.max(0, Number(time.minute) || 0)),
  };
}

export function sanitizeTaskReminderCount(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_TASK_REMINDER_COUNT;
  }
  const rounded = Math.floor(parsed);
  return Math.min(MAX_TASK_REMINDER_COUNT, Math.max(MIN_TASK_REMINDER_COUNT, rounded));
}

export function sanitizeTaskReminderIntervalMinutes(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_TASK_REMINDER_INTERVAL_MINUTES;
  }
  const rounded = Math.floor(parsed);
  return Math.min(
    MAX_TASK_REMINDER_INTERVAL_MINUTES,
    Math.max(MIN_TASK_REMINDER_INTERVAL_MINUTES, rounded)
  );
}

export function normalizeTaskReminderSettings(
  reminderCountValue: unknown,
  reminderIntervalMinutesValue: unknown
): { reminderCount: number; reminderIntervalMinutes: number } {
  const reminderCount = sanitizeTaskReminderCount(reminderCountValue);
  const reminderIntervalMinutes = sanitizeTaskReminderIntervalMinutes(reminderIntervalMinutesValue);

  return {
    reminderCount,
    reminderIntervalMinutes,
  };
}

export function sanitizeDailyCheckinReminderCount(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_DAILY_CHECKIN_REMINDER_COUNT;
  }
  const rounded = Math.floor(parsed);
  return Math.min(
    MAX_DAILY_CHECKIN_REMINDER_COUNT,
    Math.max(MIN_DAILY_CHECKIN_REMINDER_COUNT, rounded)
  );
}

export function sanitizeDailyCheckinReminderIntervalMinutes(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES;
  }
  const rounded = Math.floor(parsed);
  return Math.min(
    MAX_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES,
    Math.max(MIN_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES, rounded)
  );
}

export function normalizeDailyCheckinReminderSettings(
  reminderCountValue: unknown,
  reminderIntervalMinutesValue: unknown
): { reminderCount: number; reminderIntervalMinutes: number } {
  return {
    reminderCount: sanitizeDailyCheckinReminderCount(reminderCountValue),
    reminderIntervalMinutes: sanitizeDailyCheckinReminderIntervalMinutes(reminderIntervalMinutesValue),
  };
}

export function sanitizeWeekdays(days: number[] | undefined): WeekdayIndex[] {
  if (!Array.isArray(days) || days.length === 0) {
    return [...ALL_WEEKDAYS];
  }

  const unique = new Set<WeekdayIndex>();
  days.forEach((value) => {
    const normalized = Number(value);
    if (normalized >= 0 && normalized <= 6) {
      unique.add(normalized as WeekdayIndex);
    }
  });

  if (unique.size === 0) {
    return [...ALL_WEEKDAYS];
  }

  return Array.from(unique).sort((a, b) => a - b) as WeekdayIndex[];
}

export function buildTaskId(prefix: 'daily' | 'onetime'): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${random}`;
}
