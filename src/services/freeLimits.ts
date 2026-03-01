import type { AppState, CheckinTime, FreeLimitErrorCode, PlanTier, TaskType } from '../types/models';

export const FREE_MAX_DAILY_TASKS = 7;
export const FREE_MAX_ONE_TIME_TASKS = 7;
export const FREE_MAX_CHECKIN_TIMES = 2;
export const FREE_MAX_PER_TASK_REMINDER_COUNT = 1;

function isFreeTier(planTier: PlanTier): boolean {
  return planTier === 'free';
}

function hasDueTime(value: CheckinTime | undefined): boolean {
  return Boolean(value);
}

function isReminderRuleApplicable(input: {
  taskType: TaskType;
  dueTime?: CheckinTime;
  remindersEnabled: boolean;
}): boolean {
  if (!input.remindersEnabled || !hasDueTime(input.dueTime)) {
    return false;
  }
  return input.taskType === 'daily' || input.taskType === 'one-time';
}

export function countActiveOneTimeTasks(state: AppState): number {
  return state.oneTimeTasks.reduce((count, task) => {
    const taskState = state.logsByDate[task.dateISO]?.oneTimeTaskStates[task.id] ?? 'default';
    return taskState === 'completed' ? count : count + 1;
  }, 0);
}

export function checkDailyTaskLimit(state: AppState): FreeLimitErrorCode | undefined {
  if (!isFreeTier(state.monetization.planTier)) {
    return undefined;
  }
  return state.dailyTasks.length >= FREE_MAX_DAILY_TASKS ? 'daily_task_limit' : undefined;
}

export function checkOneTimeTaskLimit(state: AppState): FreeLimitErrorCode | undefined {
  if (!isFreeTier(state.monetization.planTier)) {
    return undefined;
  }
  return countActiveOneTimeTasks(state) >= FREE_MAX_ONE_TIME_TASKS ? 'one_time_task_limit' : undefined;
}

export function checkCheckinTimesLimit(
  state: AppState,
  nextTimes: CheckinTime[],
  previousTimesCount?: number
): FreeLimitErrorCode | undefined {
  if (!isFreeTier(state.monetization.planTier)) {
    return undefined;
  }
  const baselineCount = Math.max(0, previousTimesCount ?? state.settings.checkinTimes.length);
  if (nextTimes.length > FREE_MAX_CHECKIN_TIMES && nextTimes.length > baselineCount) {
    return 'daily_checkin_limit';
  }
  return undefined;
}

export function checkImportantToggleLimit(input: {
  planTier: PlanTier;
  previousImportant: boolean;
  nextImportant: boolean;
}): FreeLimitErrorCode | undefined {
  if (!isFreeTier(input.planTier)) {
    return undefined;
  }
  if (input.previousImportant) {
    return undefined;
  }
  return input.nextImportant ? 'important_task_pro_required' : undefined;
}

export function checkPerTaskReminderLimit(input: {
  planTier: PlanTier;
  taskType: TaskType;
  nextDueTime?: CheckinTime;
  nextRemindersEnabled: boolean;
  nextReminderCount: number;
  previousDueTime?: CheckinTime;
  previousRemindersEnabled?: boolean;
  previousReminderCount?: number;
}): FreeLimitErrorCode | undefined {
  if (!isFreeTier(input.planTier)) {
    return undefined;
  }

  const nextApplies = isReminderRuleApplicable({
    taskType: input.taskType,
    dueTime: input.nextDueTime,
    remindersEnabled: input.nextRemindersEnabled,
  });
  if (!nextApplies) {
    return undefined;
  }

  if (input.nextReminderCount <= FREE_MAX_PER_TASK_REMINDER_COUNT) {
    return undefined;
  }

  const previousApplies = isReminderRuleApplicable({
    taskType: input.taskType,
    dueTime: input.previousDueTime,
    remindersEnabled: input.previousRemindersEnabled === true,
  });

  if (!previousApplies) {
    return 'per_task_reminder_limit';
  }

  const previousCount = Math.max(0, input.previousReminderCount ?? 0);
  if (input.nextReminderCount > previousCount) {
    return 'per_task_reminder_limit';
  }

  return undefined;
}

export function getFreeLimitErrorMessage(errorCode: FreeLimitErrorCode): string {
  if (errorCode === 'ai_pro_required') {
    return 'AI task assistance is a Pro feature.';
  }
  if (errorCode === 'important_task_pro_required') {
    return 'Important task priority is a Pro feature.';
  }
  if (errorCode === 'daily_task_limit') {
    return 'Free plan allows 7 active daily tasks.';
  }
  if (errorCode === 'one_time_task_limit') {
    return 'Free plan allows 7 active one-time tasks.';
  }
  if (errorCode === 'daily_checkin_limit') {
    return 'Free plan allows up to 2 check-in times.';
  }
  return 'Free plan allows 1 reminder for timed daily and one-time tasks.';
}
