import type { AppState, DayLog } from '../types/models';

function countCompletedDailyTasksFromLog(log: DayLog | undefined): number {
  if (!log) {
    return 0;
  }

  return Object.values(log.dailyTaskStates).reduce(
    (count, taskState) => count + (taskState === 'completed' ? 1 : 0),
    0
  );
}

function countCompletedTasksFromLog(log: DayLog | undefined): number {
  if (!log) {
    return 0;
  }

  const completedDaily = countCompletedDailyTasksFromLog(log);
  const completedOneTime = Object.values(log.oneTimeTaskStates).reduce(
    (count, taskState) => count + (taskState === 'completed' ? 1 : 0),
    0
  );

  return completedDaily + completedOneTime;
}

export function getCompletedTaskCountForDate(state: AppState, dateISO: string): number {
  return countCompletedTasksFromLog(state.logsByDate[dateISO]);
}

export function getCompletedDailyTaskCountForDate(state: AppState, dateISO: string): number {
  return countCompletedDailyTasksFromLog(state.logsByDate[dateISO]);
}
