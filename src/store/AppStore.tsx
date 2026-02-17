import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { clearAppState, loadAppState, saveAppState } from '../services/storage';
import {
  clampWorkTaskCount,
  createEmptyDailyLog,
  DEFAULT_APP_STATE,
  defaultWorkTaskName,
  nextTaskState,
  type AppState,
  type CheckinTime,
  type DailyLog,
  type ReminderBurst,
  type TaskState,
} from '../types/models';
import { toDateISO } from '../utils/date';

type AppStoreContextValue = {
  state: AppState;
  isHydrated: boolean;
  ensureDailyLog: (dateISO: string) => DailyLog;
  toggleBlock: (dateISO: string, blockIndex: number) => void;
  cycleNoDopamineBreaks: (dateISO: string) => void;
  setWin: (dateISO: string, value: string) => void;
  setFirstTaskTomorrow: (dateISO: string, value: string) => void;
  setCheckinTimes: (times: CheckinTime[]) => void;
  setWorkTasks: (tasks: string[]) => void;
  setTypographyFontFamily: (fontFamily: string) => void;
  setNotificationSound: (payload: { mode: 'default' } | { mode: 'custom'; uri: string; name: string }) => void;
  setReminderBurstsForDate: (dateISO: string, bursts: ReminderBurst[]) => void;
  markReminderBurstCompleted: (dateISO: string, burstId: string, completedAt: string) => void;
  resetAllData: () => Promise<void>;
};

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

function resizeBlocks(blocks: TaskState[], target: number): TaskState[] {
  return Array.from({ length: target }, (_, index) => blocks[index] ?? 'default');
}

function sanitizeWorkTasks(tasks: string[]): string[] {
  const normalized = tasks
    .map((task, index) => {
      const trimmed = task.trim();
      return trimmed.length > 0 ? trimmed : defaultWorkTaskName(index);
    })
    .slice(0, clampWorkTaskCount(tasks.length));

  if (normalized.length === 0) {
    return [defaultWorkTaskName(0)];
  }

  return normalized;
}

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(DEFAULT_APP_STATE);
  const [isHydrated, setIsHydrated] = useState(false);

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

    const persist = async () => {
      await saveAppState(state);
    };

    void persist();
  }, [isHydrated, state]);

  const ensureDailyLog = useCallback(
    (dateISO: string): DailyLog => {
      const existing = state.logsByDate[dateISO];
      if (existing) {
        return existing;
      }

      const nextLog = createEmptyDailyLog(dateISO, state.settings.workTasks.length);
      setState((previous) => ({
        ...previous,
        logsByDate: {
          ...previous.logsByDate,
          [dateISO]: nextLog,
        },
      }));
      return nextLog;
    },
    [state.logsByDate, state.settings.workTasks.length]
  );

  const updateLog = useCallback(
    (dateISO: string, updater: (input: DailyLog) => DailyLog) => {
      setState((previous) => {
        const current = previous.logsByDate[dateISO] ?? createEmptyDailyLog(dateISO, previous.settings.workTasks.length);
        const updated = updater(current);

        return {
          ...previous,
          logsByDate: {
            ...previous.logsByDate,
            [dateISO]: updated,
          },
        };
      });
    },
    []
  );

  const toggleBlock = useCallback(
    (dateISO: string, blockIndex: number) => {
      updateLog(dateISO, (current) => {
        const target = Math.max(current.blocksTarget, blockIndex + 1);
        const nextBlocks = resizeBlocks(current.blocksCompleted, target);
        nextBlocks[blockIndex] = nextTaskState(nextBlocks[blockIndex]);
        return {
          ...current,
          blocksTarget: target,
          blocksCompleted: nextBlocks,
        };
      });
    },
    [updateLog]
  );

  const cycleNoDopamineBreaks = useCallback(
    (dateISO: string) => {
      updateLog(dateISO, (current) => ({
        ...current,
        noDopamineBreaks: nextTaskState(current.noDopamineBreaks),
      }));
    },
    [updateLog]
  );

  const setWin = useCallback(
    (dateISO: string, value: string) => {
      updateLog(dateISO, (current) => ({
        ...current,
        win: value,
      }));
    },
    [updateLog]
  );

  const setFirstTaskTomorrow = useCallback(
    (dateISO: string, value: string) => {
      updateLog(dateISO, (current) => ({
        ...current,
        firstTaskTomorrow: value,
      }));
    },
    [updateLog]
  );

  const setCheckinTimes = useCallback((times: CheckinTime[]) => {
    const sanitized = [...times]
      .map((time) => ({
        hour: Math.min(23, Math.max(0, Number(time.hour) || 0)),
        minute: Math.min(59, Math.max(0, Number(time.minute) || 0)),
      }))
      .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));

    setState((previous) => ({
      ...previous,
      settings: {
        ...previous.settings,
        checkinTimes: sanitized,
      },
    }));
  }, []);

  const setWorkTasks = useCallback((tasks: string[]) => {
    const nextWorkTasks = sanitizeWorkTasks(tasks);
    const nextTarget = clampWorkTaskCount(nextWorkTasks.length);

    setState((previous) => {
      const dateISO = toDateISO(new Date());
      const existingTodayLog = previous.logsByDate[dateISO];

      return {
        ...previous,
        settings: {
          ...previous.settings,
          blocksTarget: nextTarget,
          workTasks: nextWorkTasks,
        },
        logsByDate: existingTodayLog
          ? {
              ...previous.logsByDate,
              [dateISO]: {
                ...existingTodayLog,
                blocksTarget: nextTarget,
                blocksCompleted: resizeBlocks(existingTodayLog.blocksCompleted, nextTarget),
              },
            }
          : previous.logsByDate,
      };
    });
  }, []);

  const setTypographyFontFamily = useCallback((fontFamily: string) => {
    setState((previous) => ({
      ...previous,
      settings: {
        ...previous.settings,
        typographyFontFamily: fontFamily,
      },
    }));
  }, []);

  const setNotificationSound = useCallback(
    (payload: { mode: 'default' } | { mode: 'custom'; uri: string; name: string }) => {
      setState((previous) => ({
        ...previous,
        settings: {
          ...previous.settings,
          notificationSoundMode: payload.mode,
          customNotificationSoundUri: payload.mode === 'custom' ? payload.uri : undefined,
          customNotificationSoundName: payload.mode === 'custom' ? payload.name : undefined,
        },
      }));
    },
    []
  );

  const setReminderBurstsForDate = useCallback((dateISO: string, bursts: ReminderBurst[]) => {
    setState((previous) => ({
      ...previous,
      reminderBurstsByDate: {
        ...previous.reminderBurstsByDate,
        [dateISO]: bursts,
      },
    }));
  }, []);

  const markReminderBurstCompleted = useCallback((dateISO: string, burstId: string, completedAt: string) => {
    setState((previous) => {
      const currentBursts = previous.reminderBurstsByDate[dateISO] ?? [];
      const nextBursts = currentBursts.map((burst) =>
        burst.id === burstId
          ? {
              ...burst,
              completedAt,
            }
          : burst
      );

      return {
        ...previous,
        reminderBurstsByDate: {
          ...previous.reminderBurstsByDate,
          [dateISO]: nextBursts,
        },
      };
    });
  }, []);

  const resetAllData = useCallback(async () => {
    await clearAppState();
    setState(DEFAULT_APP_STATE);
  }, []);

  const value = useMemo<AppStoreContextValue>(
    () => ({
      state,
      isHydrated,
      ensureDailyLog,
      toggleBlock,
      cycleNoDopamineBreaks,
      setWin,
      setFirstTaskTomorrow,
      setCheckinTimes,
      setWorkTasks,
      setTypographyFontFamily,
      setNotificationSound,
      setReminderBurstsForDate,
      markReminderBurstCompleted,
      resetAllData,
    }),
    [
      state,
      isHydrated,
      ensureDailyLog,
      toggleBlock,
      cycleNoDopamineBreaks,
      setWin,
      setFirstTaskTomorrow,
      setCheckinTimes,
      setWorkTasks,
      setTypographyFontFamily,
      setNotificationSound,
      setReminderBurstsForDate,
      markReminderBurstCompleted,
      resetAllData,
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
