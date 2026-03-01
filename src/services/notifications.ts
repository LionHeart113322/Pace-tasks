import { Platform } from 'react-native';

import {
  DEFAULT_DAILY_CHECKIN_REMINDER_COUNT,
  DEFAULT_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES,
  DEFAULT_TASK_REMINDER_COUNT,
  DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
  normalizeDailyCheckinReminderSettings,
  normalizeTaskReminderSettings,
  type CheckinTime,
  type DailyReminderBurst,
  type TaskType,
} from '../types/models';
import { addMinutes, dateAtTime } from '../utils/date';

export const IMPORTANT_OVERDUE_REMINDER_COUNT = 2;
export const IMPORTANT_OVERDUE_INTERVAL_MINUTES = 30;
export const MIDNIGHT_WARNING_LEAD_MINUTES = 15;

const REMINDER_CHANNEL_ID = 'task-reminders-v1';
const DAILY_BURST_SCHEMA_VERSION = 'v4';
const TEST_NOTIFICATION_DELAY_MS = 1200;
const notificationsSupported = Platform.OS !== 'web';
type NotificationsModule = typeof import('expo-notifications');
type NotificationSubscription = { remove: () => void };
type NotificationResponse = Parameters<NonNullable<NotificationsModule>['addNotificationResponseReceivedListener']>[0] extends (
  response: infer T
) => void
  ? T
  : never;

type ForegroundSoundMode = 'system' | 'custom';
type ReminderStage = 'first' | 'middle' | 'final';

let foregroundSoundMode: ForegroundSoundMode = 'system';
let cachedNotificationsModule: NotificationsModule | null | undefined;

const noopNotificationSubscription: NotificationSubscription = {
  remove: () => {},
};

function getNotificationsModule(): NotificationsModule | null {
  if (!notificationsSupported) {
    return null;
  }

  if (cachedNotificationsModule !== undefined) {
    return cachedNotificationsModule;
  }

  try {
    cachedNotificationsModule = require('expo-notifications') as NotificationsModule;
  } catch {
    cachedNotificationsModule = null;
  }

  return cachedNotificationsModule;
}

const DAILY_COPY = {
  first: [
    'Daily check-in time. Lock in your focus.',
    'Quick check-in now to protect momentum.',
    'Show up now and keep the day on track.',
  ],
  middle: [
    'Still waiting. Check in now before momentum slips.',
    'Stay consistent. A quick check-in keeps you honest.',
    'Do not drift. Log your progress now.',
  ],
  final: [
    'Last reminder for this check-in window.',
    'Final nudge. Make this check-in count.',
    'Close this loop now and keep control of the day.',
  ],
};

if (notificationsSupported) {
  const Notifications = getNotificationsModule();
  Notifications?.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: foregroundSoundMode === 'system',
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export function isNotificationsSupported(): boolean {
  return notificationsSupported;
}

export function setForegroundNotificationSoundMode(mode: ForegroundSoundMode): void {
  foregroundSoundMode = mode;
}

export function addNotificationReceivedListener(
  listener: Parameters<NonNullable<NotificationsModule>['addNotificationReceivedListener']>[0]
): NotificationSubscription {
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return noopNotificationSubscription;
  }
  return Notifications.addNotificationReceivedListener(listener);
}

export function addNotificationResponseReceivedListener(
  listener: Parameters<NonNullable<NotificationsModule>['addNotificationResponseReceivedListener']>[0]
): NotificationSubscription {
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return noopNotificationSubscription;
  }
  return Notifications.addNotificationResponseReceivedListener(listener);
}

export function getNotificationResponseData(response: NotificationResponse): Record<string, unknown> {
  const raw = response.notification.request.content.data;
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

export async function getLastNotificationResponseData(): Promise<Record<string, unknown>> {
  if (!notificationsSupported) {
    return {};
  }
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return {};
  }

  const response = await Notifications.getLastNotificationResponseAsync();
  if (!response) {
    return {};
  }

  const raw = response.notification.request.content.data;
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

export async function clearLastNotificationResponse(): Promise<void> {
  if (!notificationsSupported) {
    return;
  }
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return;
  }

  await Notifications.clearLastNotificationResponseAsync();
}

function hashSeed(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function getReminderStage(index: number, max: number): ReminderStage {
  if (index === 0) {
    return 'first';
  }
  if (index === max - 1) {
    return 'final';
  }
  return 'middle';
}

function getDailyReminderBody(burstId: string, index: number, reminderCount: number): string {
  const stage = getReminderStage(index, reminderCount);
  const pool = DAILY_COPY[stage];
  const seed = hashSeed(`${burstId}-${index}-${stage}`);
  return pool[seed % pool.length];
}

export async function configureNotificationChannel(): Promise<void> {
  if (!notificationsSupported || Platform.OS !== 'android') {
    return;
  }
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return;
  }

  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Task reminders',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 220, 180, 220],
    lightColor: '#3B8F75',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

export async function hasNotificationPermission(): Promise<boolean> {
  if (!notificationsSupported) {
    return false;
  }
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return false;
  }

  const current = await Notifications.getPermissionsAsync();
  return current.granted || current.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (!notificationsSupported) {
    return false;
  }
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return false;
  }

  if (await hasNotificationPermission()) {
    return true;
  }

  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted || requested.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

async function scheduleAtDate(input: {
  title: string;
  body: string;
  triggerDate: Date;
  data: Record<string, string | number | boolean>;
}): Promise<string | null> {
  if (!notificationsSupported) {
    return null;
  }
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return null;
  }

  if (input.triggerDate.getTime() <= Date.now()) {
    return null;
  }

  const notificationId = await Notifications.scheduleNotificationAsync({
    content: {
      title: input.title,
      body: input.body,
      sound: 'default',
      data: input.data,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: input.triggerDate,
      channelId: Platform.OS === 'android' ? REMINDER_CHANNEL_ID : undefined,
    },
  });

  return notificationId;
}

export function buildDailyBurstId(dateISO: string, baseTime: CheckinTime): string {
  return `${dateISO}-${`${baseTime.hour}`.padStart(2, '0')}:${`${baseTime.minute}`.padStart(2, '0')}-${DAILY_BURST_SCHEMA_VERSION}`;
}

export function buildDailyBurst(dateISO: string, baseTime: CheckinTime, completedAt?: string): DailyReminderBurst {
  return {
    id: buildDailyBurstId(dateISO, baseTime),
    dateISO,
    baseTime,
    completedAt,
  };
}

export function isDailyBurstActiveNow(
  burst: DailyReminderBurst,
  now: Date = new Date(),
  options?: { reminderCount: number; reminderIntervalMinutes: number }
): boolean {
  if (burst.completedAt) {
    return false;
  }

  const reminderSettings = normalizeDailyCheckinReminderSettings(
    options?.reminderCount ?? DEFAULT_DAILY_CHECKIN_REMINDER_COUNT,
    options?.reminderIntervalMinutes ?? DEFAULT_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES
  );
  const windowStart = dateAtTime(burst.dateISO, burst.baseTime);
  const windowEnd = addMinutes(
    windowStart,
    reminderSettings.reminderIntervalMinutes * reminderSettings.reminderCount
  );
  return now.getTime() >= windowStart.getTime() && now.getTime() < windowEnd.getTime();
}

export async function scheduleDailyReminderBurstNotifications(
  burst: DailyReminderBurst,
  options?: { reminderCount: number; reminderIntervalMinutes: number }
): Promise<string[]> {
  const reminderSettings = normalizeDailyCheckinReminderSettings(
    options?.reminderCount ?? DEFAULT_DAILY_CHECKIN_REMINDER_COUNT,
    options?.reminderIntervalMinutes ?? DEFAULT_DAILY_CHECKIN_REMINDER_INTERVAL_MINUTES
  );
  const baseDate = dateAtTime(burst.dateISO, burst.baseTime);
  const notificationIds: string[] = [];

  for (let index = 0; index < reminderSettings.reminderCount; index += 1) {
    const triggerDate = addMinutes(baseDate, index * reminderSettings.reminderIntervalMinutes);
    const scheduledId = await scheduleAtDate({
      title: 'Daily check-in',
      body: getDailyReminderBody(burst.id, index, reminderSettings.reminderCount),
      triggerDate,
      data: {
        type: 'daily-checkin',
        burstId: burst.id,
        dateISO: burst.dateISO,
      },
    });
    if (scheduledId) {
      notificationIds.push(scheduledId);
    }
  }

  return notificationIds;
}

export async function scheduleTaskDueReminders(input: {
  taskId: string;
  taskTitle: string;
  taskType?: TaskType;
  dateISO: string;
  dueTime: CheckinTime;
  reminderCount: number;
  reminderIntervalMinutes: number;
}): Promise<string[]> {
  const dueDate = dateAtTime(input.dateISO, input.dueTime);
  const reminderSettings = normalizeTaskReminderSettings(
    input.reminderCount ?? DEFAULT_TASK_REMINDER_COUNT,
    input.reminderIntervalMinutes ?? DEFAULT_TASK_REMINDER_INTERVAL_MINUTES
  );
  const startDate = addMinutes(
    dueDate,
    -(reminderSettings.reminderCount * reminderSettings.reminderIntervalMinutes)
  );
  const notificationIds: string[] = [];

  for (let index = 0; index < reminderSettings.reminderCount; index += 1) {
    const triggerDate = addMinutes(startDate, index * reminderSettings.reminderIntervalMinutes);
    const scheduledId = await scheduleAtDate({
      title: 'Task due soon',
      body: `${input.taskTitle} is due soon. Unchecked tasks fail at midnight.`,
      triggerDate,
      data: {
        type: 'due-reminder',
        taskId: input.taskId,
        dateISO: input.dateISO,
        taskType: input.taskType ?? 'daily',
        taskTitle: input.taskTitle,
      },
    });
    if (scheduledId) {
      notificationIds.push(scheduledId);
    }
  }

  return notificationIds;
}

export async function scheduleImportantOverdueReminders(input: {
  taskId: string;
  taskTitle: string;
  taskType?: TaskType;
  dateISO: string;
  dueTime: CheckinTime;
}): Promise<string[]> {
  const dueDate = dateAtTime(input.dateISO, input.dueTime);
  const notificationIds: string[] = [];

  for (let index = 0; index < IMPORTANT_OVERDUE_REMINDER_COUNT; index += 1) {
    const triggerDate = addMinutes(dueDate, IMPORTANT_OVERDUE_INTERVAL_MINUTES * (index + 1));
    const scheduledId = await scheduleAtDate({
      title: 'Important task overdue',
      body: `${input.taskTitle} is overdue. Mark it now or update this task.`,
      triggerDate,
      data: {
        type: 'overdue-important',
        taskId: input.taskId,
        dateISO: input.dateISO,
        taskType: input.taskType ?? 'daily',
        taskTitle: input.taskTitle,
      },
    });
    if (scheduledId) {
      notificationIds.push(scheduledId);
    }
  }

  return notificationIds;
}

export async function scheduleOneTimeTaskTestNotification(input: {
  taskId: string;
  taskTitle: string;
  dateISO: string;
}): Promise<string | null> {
  const trimmedTitle = input.taskTitle.trim() || 'Task';
  return scheduleAtDate({
    title: 'Test task notification',
    body: `Tap to complete "${trimmedTitle}".`,
    triggerDate: new Date(Date.now() + TEST_NOTIFICATION_DELAY_MS),
    data: {
      type: 'due-reminder-test',
      taskId: input.taskId,
      dateISO: input.dateISO,
      taskType: 'one-time',
      taskTitle: trimmedTitle,
    },
  });
}

export async function scheduleMidnightAutofailWarning(input: {
  dateISO: string;
  pendingCount: number;
}): Promise<string | null> {
  if (input.pendingCount <= 0) {
    return null;
  }

  const warningDate = addMinutes(
    dateAtTime(input.dateISO, { hour: 23, minute: 59 }),
    -MIDNIGHT_WARNING_LEAD_MINUTES
  );

  return scheduleAtDate({
    title: 'Tasks will fail at midnight',
    body:
      input.pendingCount === 1
        ? 'You still have 1 task unchecked. It will auto-fail at midnight.'
        : `You still have ${input.pendingCount} tasks unchecked. They will auto-fail at midnight.`,
    triggerDate: warningDate,
    data: {
      type: 'midnight-autofail-warning',
      dateISO: input.dateISO,
      pendingCount: input.pendingCount,
    },
  });
}

export async function cancelAllScheduledReminders(): Promise<void> {
  if (!notificationsSupported) {
    return;
  }
  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return;
  }

  await Notifications.cancelAllScheduledNotificationsAsync();
}
