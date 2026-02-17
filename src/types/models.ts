export type CheckinTime = {
  hour: number;
  minute: number;
};

export type TaskState = 'default' | 'completed' | 'uncompleted';

export type DailyLog = {
  dateISO: string;
  blocksTarget: number;
  blocksCompleted: TaskState[];
  noDopamineBreaks?: TaskState;
  win?: string;
  firstTaskTomorrow?: string;
};

export type ReminderBurst = {
  id: string;
  dateISO: string;
  baseTime: CheckinTime;
  scheduledNotificationIds: string[];
  completedAt?: string;
};

export type Settings = {
  checkinTimes: CheckinTime[];
  blocksTarget: number;
  workTasks: string[];
  typographyFontFamily: string;
  notificationSoundMode: 'default' | 'custom';
  customNotificationSoundUri?: string;
  customNotificationSoundName?: string;
};

export type AppState = {
  settings: Settings;
  logsByDate: Record<string, DailyLog>;
  reminderBurstsByDate: Record<string, ReminderBurst[]>;
};

export const DEFAULT_CHECKIN_TIMES: CheckinTime[] = [
  { hour: 13, minute: 0 },
  { hour: 17, minute: 0 },
  { hour: 21, minute: 30 },
];

export const MIN_WORK_TASKS = 1;
export const MAX_WORK_TASKS = 24;

export function clampWorkTaskCount(value: number): number {
  return Math.min(MAX_WORK_TASKS, Math.max(MIN_WORK_TASKS, value));
}

export function defaultWorkTaskName(index: number): string {
  return `Task ${index + 1}`;
}

export function buildDefaultWorkTasks(count: number): string[] {
  const normalizedCount = clampWorkTaskCount(count);
  return Array.from({ length: normalizedCount }, (_, index) => defaultWorkTaskName(index));
}

const DEFAULT_WORK_TASKS = buildDefaultWorkTasks(4);

export const DEFAULT_SETTINGS: Settings = {
  checkinTimes: DEFAULT_CHECKIN_TIMES,
  blocksTarget: DEFAULT_WORK_TASKS.length,
  workTasks: DEFAULT_WORK_TASKS,
  typographyFontFamily: 'Nunito_500Medium',
  notificationSoundMode: 'default',
  customNotificationSoundUri: undefined,
  customNotificationSoundName: undefined,
};

export const DEFAULT_APP_STATE: AppState = {
  settings: DEFAULT_SETTINGS,
  logsByDate: {},
  reminderBurstsByDate: {},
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

export function createEmptyDailyLog(dateISO: string, blocksTarget: number): DailyLog {
  return {
    dateISO,
    blocksTarget,
    blocksCompleted: Array.from({ length: blocksTarget }, () => 'default'),
  };
}
