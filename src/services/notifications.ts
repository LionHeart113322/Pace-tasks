import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import type { CheckinTime, ReminderBurst } from '../types/models';
import { addMinutes, dateAtTime } from '../utils/date';

export const REMINDER_INTERVAL_MINUTES = 10;
export const MAX_REMINDERS = 6;
const BURST_SCHEMA_VERSION = 'v3';
const REMINDER_CHANNEL_ID = 'checkin-reminders-v2';

type ReminderWindow = 'morning' | 'afternoon' | 'evening';
type ReminderStage = 'first' | 'middle' | 'final';
type ForegroundSoundMode = 'system' | 'custom';

type ReminderCopySet = {
  first: string[];
  middle: string[];
  final: string[];
};

const REMINDER_COPY: Record<ReminderWindow, ReminderCopySet> = {
  morning: {
    first: [
      'Morning check-in - set the tone for a focused day.',
      'Start strong. Log your first work block.',
      'Your day just started - make it count.',
      'Quick check-in = powerful momentum.',
      'Focus begins now. Tap to log progress.',
    ],
    middle: [
      'Still waiting - small action now saves hours later.',
      'Momentum loves early starts.',
      'Do not drift into distraction - check in now.',
      'Future you will thank you for starting.',
      'This is where productive days are built.',
    ],
    final: [
      'Last call - decide if today is a win or a waste.',
      'You are choosing the tone of your entire day right now.',
      'Ignore this and the day runs you.',
      'Discipline beats motivation. Tap.',
    ],
  },
  afternoon: {
    first: [
      'Check-in time - log your deep work blocks.',
      'Focus window open. Track progress now.',
      'This is your money-making zone. Check in.',
      'Momentum check - how is the work going?',
      'Stay locked in. Quick progress update.',
    ],
    middle: [
      'Still have not checked in - do not lose rhythm.',
      'Progress compounds. Log it.',
      'Distraction is stealing your edge right now.',
      'One tap keeps momentum alive.',
      'Winners track. Losers drift.',
    ],
    final: [
      'Last reminder - did you work or did you scroll?',
      'No tracking = no progress.',
      'This is where consistency is decided.',
      'Prove today mattered.',
    ],
  },
  evening: {
    first: [
      'Evening check-in - close the day strong.',
      'Log today\'s progress and lock the win.',
      'Great days end with accountability.',
      'Finish the day like a pro - quick check-in.',
      'What did you build today?',
    ],
    middle: [
      'Still waiting - do not let today slip away.',
      'Progress fades when it is not recorded.',
      'Your streak depends on this.',
      'Small habit. Big results.',
      'Consistency beats talent.',
    ],
    final: [
      'Last chance to claim today\'s progress.',
      'Miss today, reset momentum tomorrow.',
      'This is the difference between builders and wishers.',
      'Close the loop - check in now.',
    ],
  },
};

let foregroundSoundMode: ForegroundSoundMode = 'system';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: foregroundSoundMode === 'system',
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function setForegroundNotificationSoundMode(mode: ForegroundSoundMode): void {
  foregroundSoundMode = mode;
}

function toReminderWindow(baseTime: CheckinTime): ReminderWindow {
  if (baseTime.hour < 13) {
    return 'morning';
  }
  if (baseTime.hour < 19) {
    return 'afternoon';
  }
  return 'evening';
}

function toReminderStage(index: number): ReminderStage {
  if (index === 0) {
    return 'first';
  }
  if (index === MAX_REMINDERS - 1) {
    return 'final';
  }
  return 'middle';
}

function hashSeed(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function getReminderBody(baseTime: CheckinTime, index: number, burstId: string): string {
  const window = toReminderWindow(baseTime);
  const stage = toReminderStage(index);
  const pool = REMINDER_COPY[window][stage];

  if (pool.length === 0) {
    return 'Check in now.';
  }

  const seed = hashSeed(`${burstId}-${index}-${window}-${stage}`);
  return pool[seed % pool.length];
}

export async function configureNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Check-in reminders',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 200, 250],
    lightColor: '#1FA48E',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

export async function requestNotificationPermissions(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || current.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) {
    return true;
  }

  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted || requested.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

export function buildBurstId(dateISO: string, baseTime: CheckinTime): string {
  return `${dateISO}-${`${baseTime.hour}`.padStart(2, '0')}:${`${baseTime.minute}`.padStart(2, '0')}-${BURST_SCHEMA_VERSION}`;
}

export async function scheduleReminderBurst(dateISO: string, baseTime: CheckinTime): Promise<ReminderBurst> {
  const burstId = buildBurstId(dateISO, baseTime);
  const scheduledNotificationIds: string[] = [];
  const baseDate = dateAtTime(dateISO, baseTime);
  const now = new Date();

  for (let index = 0; index < MAX_REMINDERS; index += 1) {
    const triggerDate = addMinutes(baseDate, index * REMINDER_INTERVAL_MINUTES);

    if (triggerDate.getTime() <= now.getTime()) {
      continue;
    }

    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Check-in',
        body: getReminderBody(baseTime, index, burstId),
        sound: 'default',
        data: {
          screen: 'Checkin',
          burstId,
          dateISO,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
        channelId: Platform.OS === 'android' ? REMINDER_CHANNEL_ID : undefined,
      },
    });

    scheduledNotificationIds.push(notificationId);
  }

  return {
    id: burstId,
    dateISO,
    baseTime,
    scheduledNotificationIds,
  };
}

export async function cancelScheduledNotifications(notificationIds: string[]): Promise<void> {
  await Promise.all(
    notificationIds.map(async (notificationId) => {
      try {
        await Notifications.cancelScheduledNotificationAsync(notificationId);
      } catch {
        // Ignored because IDs can already be expired or canceled.
      }
    })
  );
}

export async function cancelBurstReminders(burst: ReminderBurst): Promise<void> {
  await cancelScheduledNotifications(burst.scheduledNotificationIds);
}

export async function cancelAllScheduledReminders(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

export function isBurstActiveNow(burst: ReminderBurst, now: Date = new Date()): boolean {
  if (burst.completedAt) {
    return false;
  }

  const windowStart = dateAtTime(burst.dateISO, burst.baseTime);
  const windowEnd = addMinutes(windowStart, REMINDER_INTERVAL_MINUTES * MAX_REMINDERS);

  return now.getTime() >= windowStart.getTime() && now.getTime() < windowEnd.getTime();
}
