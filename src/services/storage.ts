import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  buildDefaultWorkTasks,
  clampWorkTaskCount,
  createEmptyDailyLog,
  DEFAULT_APP_STATE,
  DEFAULT_SETTINGS,
  defaultWorkTaskName,
  type AppState,
  type DailyLog,
  type ReminderBurst,
  type TaskState,
} from '../types/models';

const APP_STATE_KEY = 'checkin-app-state-v1';

function normalizeTaskStateFromBlock(value: unknown): TaskState {
  if (value === true || value === 'completed') {
    return 'completed';
  }
  if (value === 'uncompleted') {
    return 'uncompleted';
  }
  return 'default';
}

function normalizeNoDopamineState(value: unknown): TaskState | undefined {
  if (value === true || value === 'completed') {
    return 'completed';
  }
  if (value === false || value === 'uncompleted') {
    return 'uncompleted';
  }
  if (value === 'default') {
    return 'default';
  }
  return undefined;
}

function sanitizeDailyLog(log: DailyLog): DailyLog {
  const target = clampWorkTaskCount(
    Number(log.blocksTarget) || (Array.isArray(log.blocksCompleted) ? log.blocksCompleted.length : 0) || DEFAULT_SETTINGS.blocksTarget
  );
  const normalized = Array.from({ length: target }, (_, index) =>
    normalizeTaskStateFromBlock(log.blocksCompleted?.[index])
  );

  return {
    dateISO: log.dateISO,
    blocksTarget: target,
    blocksCompleted: normalized,
    noDopamineBreaks: normalizeNoDopamineState(log.noDopamineBreaks),
    win: typeof log.win === 'string' ? log.win : undefined,
    firstTaskTomorrow: typeof log.firstTaskTomorrow === 'string' ? log.firstTaskTomorrow : undefined,
  };
}

function sanitizeTaskName(value: unknown, index: number): string {
  if (typeof value !== 'string') {
    return defaultWorkTaskName(index);
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : defaultWorkTaskName(index);
}

function sanitizeReminderBurst(burst: ReminderBurst): ReminderBurst {
  return {
    id: burst.id,
    dateISO: burst.dateISO,
    baseTime: {
      hour: Number(burst.baseTime?.hour) || 0,
      minute: Number(burst.baseTime?.minute) || 0,
    },
    scheduledNotificationIds: Array.isArray(burst.scheduledNotificationIds)
      ? burst.scheduledNotificationIds.filter((id) => typeof id === 'string')
      : [],
    completedAt: typeof burst.completedAt === 'string' ? burst.completedAt : undefined,
  };
}

export function normalizeAppState(input: unknown): AppState {
  if (!input || typeof input !== 'object') {
    return DEFAULT_APP_STATE;
  }

  const raw = input as Partial<AppState>;
  const settings = raw.settings || DEFAULT_SETTINGS;

  const fallbackTarget = clampWorkTaskCount(
    Math.max(Number(settings.blocksTarget) || 0, Array.isArray(settings.workTasks) ? settings.workTasks.length : 0)
      || DEFAULT_SETTINGS.blocksTarget
  );
  const rawWorkTasks = Array.isArray(settings.workTasks) ? settings.workTasks : undefined;
  const normalizedWorkTasks =
    rawWorkTasks && rawWorkTasks.length > 0
      ? rawWorkTasks.slice(0, fallbackTarget).map((taskName, index) => sanitizeTaskName(taskName, index))
      : buildDefaultWorkTasks(fallbackTarget);
  const blocksTarget = clampWorkTaskCount(normalizedWorkTasks.length);
  const customNotificationSoundUri =
    typeof settings.customNotificationSoundUri === 'string' && settings.customNotificationSoundUri.trim().length > 0
      ? settings.customNotificationSoundUri
      : undefined;
  const customNotificationSoundName =
    typeof settings.customNotificationSoundName === 'string' && settings.customNotificationSoundName.trim().length > 0
      ? settings.customNotificationSoundName
      : undefined;
  const notificationSoundMode: 'default' | 'custom' =
    settings.notificationSoundMode === 'custom' && customNotificationSoundUri ? 'custom' : 'default';

  const normalizedSettings = {
    checkinTimes: Array.isArray(settings.checkinTimes)
      ? settings.checkinTimes
          .map((time) => ({
            hour: Math.min(23, Math.max(0, Number(time.hour) || 0)),
            minute: Math.min(59, Math.max(0, Number(time.minute) || 0)),
          }))
          .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute))
      : DEFAULT_SETTINGS.checkinTimes,
    blocksTarget,
    workTasks: normalizedWorkTasks,
    typographyFontFamily:
      typeof settings.typographyFontFamily === 'string' && settings.typographyFontFamily.trim().length > 0
        ? settings.typographyFontFamily
        : DEFAULT_SETTINGS.typographyFontFamily,
    notificationSoundMode,
    customNotificationSoundUri: notificationSoundMode === 'custom' ? customNotificationSoundUri : undefined,
    customNotificationSoundName: notificationSoundMode === 'custom' ? customNotificationSoundName : undefined,
  };

  const logsByDate: Record<string, DailyLog> = {};
  if (raw.logsByDate && typeof raw.logsByDate === 'object') {
    Object.entries(raw.logsByDate).forEach(([dateISO, log]) => {
      if (!log || typeof log !== 'object') {
        return;
      }
      logsByDate[dateISO] = sanitizeDailyLog(log as DailyLog);
    });
  }

  const reminderBurstsByDate: Record<string, ReminderBurst[]> = {};
  if (raw.reminderBurstsByDate && typeof raw.reminderBurstsByDate === 'object') {
    Object.entries(raw.reminderBurstsByDate).forEach(([dateISO, bursts]) => {
      if (!Array.isArray(bursts)) {
        reminderBurstsByDate[dateISO] = [];
        return;
      }
      reminderBurstsByDate[dateISO] = bursts
        .filter((item) => item && typeof item === 'object')
        .map((item) => sanitizeReminderBurst(item as ReminderBurst));
    });
  }

  return {
    settings: normalizedSettings,
    logsByDate,
    reminderBurstsByDate,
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

export function buildLogForDate(dateISO: string, blocksTarget: number): DailyLog {
  return createEmptyDailyLog(dateISO, blocksTarget);
}
