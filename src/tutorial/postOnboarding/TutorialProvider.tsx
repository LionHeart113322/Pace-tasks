import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { View } from 'react-native';

import {
  DEFAULT_TASK_REMINDER_COUNT,
  DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
  type WeekdayIndex,
} from '../../types/models';
import { toDateISO } from '../../utils/date';
import { useAppStore } from '../../store/AppStore';
import { getNextStepId, getStepById, POST_ONBOARDING_TUTORIAL_RELEASE_ISO, POST_ONBOARDING_TUTORIAL_STEPS } from './flow';
import { createDefaultTutorialState, loadTutorialState, saveTutorialState } from './storage';
import type {
  AnchorRect,
  PostOnboardingTutorialContextValue,
  PostOnboardingTutorialState,
  TutorialAnchorId,
  TutorialActiveSurface,
  TutorialChecklistItem,
  TutorialFieldSource,
  TutorialNavigationIntent,
  TutorialStepDefinition,
  TutorialStepId,
  TutorialStepStatus,
  TutorialTaskDraftState,
  TutorialTaskDraftValues,
} from './types';

type TutorialProviderProps = {
  children: React.ReactNode;
  onboardingCompletedAtISO?: string;
  activeSurface?: TutorialActiveSurface;
  resetToken?: number;
};

const DAILY_PLACEHOLDER_TITLE = 'Placeholder daily task';
const DAILY_PLACEHOLDER_DUE_TIME = { hour: 9, minute: 0 } as const;
const DAILY_PLACEHOLDER_REMINDER_COUNT = 3;
const DAILY_PLACEHOLDER_REMINDER_INTERVAL = 15;
const DAILY_PLACEHOLDER_WEEKDAYS: WeekdayIndex[] = [1, 2, 3, 4, 5];

const ONE_TIME_PLACEHOLDER_TITLE = 'Placeholder one-time task';

function nextIntentId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `tutorial-nav-${Date.now()}-${random}`;
}

function withTimestampPatch(
  state: PostOnboardingTutorialState,
  patch: Partial<PostOnboardingTutorialState>
): PostOnboardingTutorialState {
  return {
    ...state,
    ...patch,
    updatedAtISO: new Date().toISOString(),
  };
}

function completeTutorialState(state: PostOnboardingTutorialState): PostOnboardingTutorialState {
  const nowISO = new Date().toISOString();
  return {
    ...state,
    status: 'completed',
    currentStepId: 'finish',
    completedAtISO: nowISO,
    updatedAtISO: nowISO,
  };
}

function isRectEqual(left: AnchorRect | undefined, right: AnchorRect): boolean {
  return Boolean(
    left &&
      Math.abs(left.x - right.x) < 1 &&
      Math.abs(left.y - right.y) < 1 &&
      Math.abs(left.width - right.width) < 1 &&
      Math.abs(left.height - right.height) < 1
  );
}

function withDraftField(
  draft: TutorialTaskDraftState,
  key: keyof TutorialTaskDraftValues,
  value: TutorialTaskDraftValues[keyof TutorialTaskDraftValues],
  source: TutorialFieldSource
): TutorialTaskDraftState {
  return {
    ...draft,
    values: {
      ...draft.values,
      [key]: value,
    },
    sources: {
      ...draft.sources,
      [key]: source,
    },
  };
}

function hasPlaceholderField(draft: TutorialTaskDraftState): boolean {
  return Object.values(draft.sources).some((sourceValue) => sourceValue === 'placeholder');
}

function normalizeStepStatus(
  stepStatusById: Record<TutorialStepId, TutorialStepStatus>,
  stepId: TutorialStepId,
  stepStatus: TutorialStepStatus
): Record<TutorialStepId, TutorialStepStatus> {
  return {
    ...stepStatusById,
    [stepId]: stepStatus,
  };
}

function buildChecklistItems(state: PostOnboardingTutorialState): TutorialChecklistItem[] {
  return POST_ONBOARDING_TUTORIAL_STEPS.map((step) => ({
    id: step.id,
    label: step.checklistLabel,
    required: step.required,
    completed: state.stepStatusById[step.id] === 'completed' || state.stepStatusById[step.id] === 'skipped-with-placeholder',
  }));
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asWeekdayArray(value: unknown): WeekdayIndex[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const sanitized = value
    .filter((entry): entry is number => typeof entry === 'number')
    .filter((entry) => entry >= 0 && entry <= 6) as WeekdayIndex[];
  sanitized.sort((left, right) => left - right);
  return sanitized.length > 0 ? sanitized : undefined;
}

function asCheckinTime(value: unknown): { hour: number; minute: number } | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const hour = asNumber((value as { hour?: unknown }).hour);
  const minute = asNumber((value as { minute?: unknown }).minute);
  if (hour === undefined || minute === undefined) {
    return undefined;
  }
  return {
    hour: Math.min(23, Math.max(0, Math.floor(hour))),
    minute: Math.min(59, Math.max(0, Math.floor(minute))),
  };
}

export const PostOnboardingTutorialContext = React.createContext<PostOnboardingTutorialContextValue | null>(null);

export function TutorialProvider({ children, onboardingCompletedAtISO, activeSurface, resetToken }: TutorialProviderProps) {
  const {
    state: appState,
    addDailyTask,
    addOneTimeTask,
    removeDailyTask,
    removeOneTimeTask,
  } = useAppStore();

  const [tutorialState, setTutorialState] = useState<PostOnboardingTutorialState>(() =>
    createDefaultTutorialState(onboardingCompletedAtISO)
  );
  const [isHydrated, setIsHydrated] = useState(false);
  const [anchorRects, setAnchorRects] = useState<Partial<Record<TutorialAnchorId, AnchorRect>>>({});
  const [frozenStepAnchor, setFrozenStepAnchor] = useState<{
    stepId: TutorialStepId;
    anchorId: TutorialAnchorId;
    rect: AnchorRect;
  } | null>(null);
  const [isCoachReady, setIsCoachReady] = useState(false);
  const [navigationIntent, setNavigationIntent] = useState<TutorialNavigationIntent | null>(null);
  const anchorNodesRef = useRef<Map<TutorialAnchorId, View>>(new Map());
  const lastReadySurfaceRef = useRef<TutorialActiveSurface | null>(null);

  const isEligible = Boolean(
    onboardingCompletedAtISO && onboardingCompletedAtISO >= POST_ONBOARDING_TUTORIAL_RELEASE_ISO
  );

  useEffect(() => {
    let isMounted = true;

    void (async () => {
      const loaded = await loadTutorialState(onboardingCompletedAtISO);
      if (!isMounted) {
        return;
      }
      setTutorialState(loaded);
      setIsHydrated(true);
    })();

    return () => {
      isMounted = false;
    };
  }, [onboardingCompletedAtISO, resetToken]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    void saveTutorialState(tutorialState);
  }, [isHydrated, tutorialState]);

  useEffect(() => {
    if (!isHydrated || !isEligible || !onboardingCompletedAtISO) {
      return;
    }

    setTutorialState((previous) => {
      if (previous.onboardingCompletedAtISO === onboardingCompletedAtISO && previous.status !== 'not-started') {
        return previous;
      }

      if (previous.status === 'not-started') {
        return withTimestampPatch(previous, {
          status: 'in-progress',
          currentStepId: 'daily_add_task',
          startedAtISO: previous.startedAtISO ?? new Date().toISOString(),
          onboardingCompletedAtISO,
        });
      }

      return withTimestampPatch(previous, {
        onboardingCompletedAtISO,
      });
    });
  }, [isEligible, isHydrated, onboardingCompletedAtISO]);

  const currentStep = useMemo<TutorialStepDefinition>(
    () => getStepById(tutorialState.currentStepId),
    [tutorialState.currentStepId]
  );

  const overlayAllowed =
    isHydrated &&
    isEligible &&
    tutorialState.status === 'in-progress' &&
    activeSurface === currentStep.surface;

  useEffect(() => {
    if (!overlayAllowed) {
      setIsCoachReady(false);
      setFrozenStepAnchor((previous) => (previous ? null : previous));
      lastReadySurfaceRef.current = null;
      return;
    }

    // If the overlay was already showing on this same surface, skip the delay
    // so step transitions are instant (no flash/disappear between steps).
    if (lastReadySurfaceRef.current === activeSurface) {
      setIsCoachReady(true);
      return;
    }

    const timeout = setTimeout(() => {
      setIsCoachReady(true);
      lastReadySurfaceRef.current = activeSurface ?? null;
    }, 420);

    return () => {
      clearTimeout(timeout);
    };
  }, [overlayAllowed, tutorialState.currentStepId, activeSurface]);

  useEffect(() => {
    if (!isHydrated || !isEligible || tutorialState.status !== 'in-progress') {
      return;
    }

    const step = getStepById(tutorialState.currentStepId);
    const intent: TutorialNavigationIntent =
      step.surface === 'history'
        ? { id: nextIntentId(), type: 'switch-tab', tab: 'History' }
        : step.surface === 'settings'
        ? { id: nextIntentId(), type: 'open-settings' }
        : { id: nextIntentId(), type: 'switch-tab', tab: 'Today' };

    setNavigationIntent(intent);
  }, [isEligible, isHydrated, tutorialState.currentStepId, tutorialState.status]);

  const measureAnchor = useCallback((anchorId: TutorialAnchorId) => {
    const anchorNode = anchorNodesRef.current.get(anchorId);
    if (!anchorNode) {
      return;
    }

    anchorNode.measureInWindow((x, y, width, height) => {
      if (width <= 1 || height <= 1) {
        setAnchorRects((previous) => {
          if (!previous[anchorId]) {
            return previous;
          }

          const next = { ...previous };
          delete next[anchorId];
          return next;
        });
        return;
      }

      const nextRect = { x, y, width, height };
      setAnchorRects((previous) => {
        if (isRectEqual(previous[anchorId], nextRect)) {
          return previous;
        }
        return {
          ...previous,
          [anchorId]: nextRect,
        };
      });
    });
  }, []);

  const refreshAnchor = useCallback(
    (anchorId?: TutorialAnchorId) => {
      if (anchorId) {
        measureAnchor(anchorId);
        return;
      }
      measureAnchor(currentStep.anchorId);
      if (currentStep.fallbackAnchorId) {
        measureAnchor(currentStep.fallbackAnchorId);
      }
    },
    [currentStep.anchorId, currentStep.fallbackAnchorId, measureAnchor]
  );

  const registerAnchor = useCallback(
    (anchorId: TutorialAnchorId, node: View | null) => {
      if (!node) {
        anchorNodesRef.current.delete(anchorId);
        setAnchorRects((previous) => {
          if (!previous[anchorId]) {
            return previous;
          }
          const next = { ...previous };
          delete next[anchorId];
          return next;
        });
        return;
      }

      anchorNodesRef.current.set(anchorId, node);
      requestAnimationFrame(() => {
        measureAnchor(anchorId);
      });
    },
    [measureAnchor]
  );

  useEffect(() => {
    if (!overlayAllowed) {
      return;
    }

    const runMeasurement = () => {
      measureAnchor(currentStep.anchorId);
      if (currentStep.fallbackAnchorId) {
        measureAnchor(currentStep.fallbackAnchorId);
      }
    };

    runMeasurement();
    const interval = setInterval(runMeasurement, 140);

    return () => {
      clearInterval(interval);
    };
  }, [currentStep.anchorId, currentStep.fallbackAnchorId, measureAnchor, overlayAllowed]);

  const resolvedActiveAnchorId = useMemo<TutorialAnchorId | null>(() => {
    if (!overlayAllowed || !isCoachReady) {
      return null;
    }
    if (anchorRects[currentStep.anchorId]) {
      return currentStep.anchorId;
    }
    if (currentStep.fallbackAnchorId && anchorRects[currentStep.fallbackAnchorId]) {
      return currentStep.fallbackAnchorId;
    }
    return null;
  }, [anchorRects, currentStep.anchorId, currentStep.fallbackAnchorId, isCoachReady, overlayAllowed]);

  const resolvedActiveAnchorRect = resolvedActiveAnchorId ? anchorRects[resolvedActiveAnchorId] ?? null : null;

  useEffect(() => {
    if (!overlayAllowed || !isCoachReady) {
      setFrozenStepAnchor((previous) => (previous ? null : previous));
      return;
    }
    if (!resolvedActiveAnchorId || !resolvedActiveAnchorRect) {
      return;
    }

    setFrozenStepAnchor((previous) => {
      if (previous && previous.stepId === currentStep.id) {
        const shouldPromoteToPrimaryAnchor =
          previous.anchorId !== currentStep.anchorId && resolvedActiveAnchorId === currentStep.anchorId;
        const shouldRefreshSameAnchorRect =
          previous.anchorId === resolvedActiveAnchorId && !isRectEqual(previous.rect, resolvedActiveAnchorRect);
        if (!shouldPromoteToPrimaryAnchor && !shouldRefreshSameAnchorRect) {
          return previous;
        }
      }
      return {
        stepId: currentStep.id,
        anchorId: resolvedActiveAnchorId,
        rect: resolvedActiveAnchorRect,
      };
    });
  }, [currentStep.anchorId, currentStep.id, isCoachReady, overlayAllowed, resolvedActiveAnchorId, resolvedActiveAnchorRect]);

  const frozenStepAnchorForCurrentStep =
    frozenStepAnchor && frozenStepAnchor.stepId === currentStep.id ? frozenStepAnchor : null;
  const activeAnchorId = frozenStepAnchorForCurrentStep?.anchorId ?? resolvedActiveAnchorId;
  const activeAnchorRect = frozenStepAnchorForCurrentStep?.rect ?? resolvedActiveAnchorRect;
  const visibleStep = overlayAllowed && isCoachReady ? currentStep : null;
  const isInteractionLocked = visibleStep !== null;
  const canSkip = tutorialState.status === 'in-progress';
  const showChecklistCard = false;
  const checklistItems = useMemo<TutorialChecklistItem[]>(() => buildChecklistItems(tutorialState), [tutorialState]);

  const markStepAndAdvance = useCallback(
    (
      previous: PostOnboardingTutorialState,
      stepId: TutorialStepId,
      stepStatus: TutorialStepStatus,
      patch: Partial<PostOnboardingTutorialState> = {}
    ): PostOnboardingTutorialState => {
      const nextStepId = getNextStepId(stepId);
      if (!nextStepId) {
        return withTimestampPatch(previous, {
          ...patch,
          stepStatusById: normalizeStepStatus(previous.stepStatusById, stepId, stepStatus),
        });
      }
      return withTimestampPatch(previous, {
        ...patch,
        currentStepId: nextStepId,
        stepStatusById: normalizeStepStatus(previous.stepStatusById, stepId, stepStatus),
      });
    },
    []
  );

  const recordStepAction = useCallback(
    (stepId: TutorialStepId, payload?: Record<string, unknown>) => {
      setTutorialState((previous) => {
        if (previous.status !== 'in-progress') {
          return previous;
        }
        if (previous.currentStepId !== stepId) {
          return previous;
        }

        const step = getStepById(stepId);
        if (step.completionMode !== 'auto') {
          return previous;
        }

        let nextDailyDraft = previous.dailyDraft;
        let nextOneTimeDraft = previous.oneTimeDraft;
        let nextSettingsDraft = previous.settingsDraft;
        let shouldAdvance = true;
        const data = payload ?? {};

        switch (stepId) {
          case 'daily_name_task': {
            const title = asString(data.title);
            if (title) {
              nextDailyDraft = withDraftField(nextDailyDraft, 'title', title, 'user');
            }
            break;
          }
          case 'daily_due_time_intro': {
            const dueTime = asCheckinTime(data.dueTime) ?? DAILY_PLACEHOLDER_DUE_TIME;
            nextDailyDraft = withDraftField(nextDailyDraft, 'dueTime', dueTime, 'user');
            break;
          }
          case 'daily_reminders_intro': {
            const remindersEnabled = asBoolean(data.remindersEnabled);
            const reminderCount = asNumber(data.reminderCount);
            const reminderIntervalMinutes = asNumber(data.reminderIntervalMinutes);
            if (remindersEnabled !== undefined) {
              nextDailyDraft = withDraftField(nextDailyDraft, 'remindersEnabled', remindersEnabled, 'user');
            }
            if (reminderCount !== undefined) {
              nextDailyDraft = withDraftField(nextDailyDraft, 'reminderCount', reminderCount, 'user');
            }
            if (reminderIntervalMinutes !== undefined) {
              nextDailyDraft = withDraftField(nextDailyDraft, 'reminderIntervalMinutes', reminderIntervalMinutes, 'user');
            }
            break;
          }
          case 'daily_weekdays': {
            const weekdays = asWeekdayArray(data.enabledWeekdays);
            if (weekdays) {
              nextDailyDraft = withDraftField(nextDailyDraft, 'enabledWeekdays', weekdays, 'user');
            }
            break;
          }
          case 'daily_save_task': {
            const taskId = asString(data.taskId);
            if (!taskId) {
              shouldAdvance = false;
              break;
            }
            nextDailyDraft = {
              ...nextDailyDraft,
              taskId,
              cleanupCandidateTaskId: hasPlaceholderField(nextDailyDraft) ? taskId : nextDailyDraft.cleanupCandidateTaskId,
            };
            break;
          }
          case 'one_time_name_task': {
            const title = asString(data.title);
            if (title) {
              nextOneTimeDraft = withDraftField(nextOneTimeDraft, 'title', title, 'user');
            }
            break;
          }
          case 'one_time_important': {
            const important = asBoolean(data.important);
            if (important !== undefined) {
              nextOneTimeDraft = withDraftField(nextOneTimeDraft, 'important', important, 'user');
            }
            break;
          }
          case 'one_time_save_task': {
            const taskId = asString(data.taskId);
            if (!taskId) {
              shouldAdvance = false;
              break;
            }
            nextOneTimeDraft = {
              ...nextOneTimeDraft,
              taskId,
              cleanupCandidateTaskId: hasPlaceholderField(nextOneTimeDraft) ? taskId : nextOneTimeDraft.cleanupCandidateTaskId,
            };
            break;
          }
          case 'daily_reminders_count': {
            const reminderCount = asNumber(data.reminderCount);
            if (reminderCount !== undefined) {
              nextSettingsDraft = {
                ...nextSettingsDraft,
                reminderCount,
                reminderCountSource: 'user',
              };
            }
            break;
          }
          case 'daily_reminders_interval': {
            const reminderIntervalMinutes = asNumber(data.reminderIntervalMinutes);
            if (reminderIntervalMinutes !== undefined) {
              nextSettingsDraft = {
                ...nextSettingsDraft,
                reminderIntervalMinutes,
                reminderIntervalMinutesSource: 'user',
              };
            }
            break;
          }
          default:
            break;
        }

        if (!shouldAdvance) {
          return previous;
        }

        return markStepAndAdvance(previous, stepId, 'completed', {
          dailyDraft: nextDailyDraft,
          oneTimeDraft: nextOneTimeDraft,
          settingsDraft: nextSettingsDraft,
        });
      });
    },
    [markStepAndAdvance]
  );

  const advanceCurrentStepViaGotIt = useCallback(() => {
    setTutorialState((previous) => {
      if (previous.status !== 'in-progress') {
        return previous;
      }

      const stepId = previous.currentStepId;
      const step = getStepById(stepId);
      let nextDailyDraft = previous.dailyDraft;
      let nextOneTimeDraft = previous.oneTimeDraft;
      let nextSettingsDraft = previous.settingsDraft;

      let completionStatus: TutorialStepStatus =
        step.completionMode === 'got-it-only' ? 'completed' : previous.stepStatusById[stepId];
      if (completionStatus === 'pending' && step.completionMode === 'auto') {
        completionStatus = 'skipped-with-placeholder';
      }

      if (completionStatus === 'skipped-with-placeholder') {
        switch (stepId) {
          case 'daily_name_task':
            nextDailyDraft = withDraftField(nextDailyDraft, 'title', nextDailyDraft.values.title ?? DAILY_PLACEHOLDER_TITLE, 'placeholder');
            break;
          case 'daily_due_time_intro':
            nextDailyDraft = withDraftField(nextDailyDraft, 'dueTime', nextDailyDraft.values.dueTime ?? DAILY_PLACEHOLDER_DUE_TIME, 'placeholder');
            break;
          case 'daily_reminders_intro':
            nextDailyDraft = withDraftField(
              nextDailyDraft,
              'remindersEnabled',
              nextDailyDraft.values.remindersEnabled ?? true,
              'placeholder'
            );
            nextDailyDraft = withDraftField(
              nextDailyDraft,
              'reminderCount',
              nextDailyDraft.values.reminderCount ?? DAILY_PLACEHOLDER_REMINDER_COUNT,
              'placeholder'
            );
            nextDailyDraft = withDraftField(
              nextDailyDraft,
              'reminderIntervalMinutes',
              nextDailyDraft.values.reminderIntervalMinutes ?? DAILY_PLACEHOLDER_REMINDER_INTERVAL,
              'placeholder'
            );
            break;
          case 'daily_weekdays':
            nextDailyDraft = withDraftField(
              nextDailyDraft,
              'enabledWeekdays',
              nextDailyDraft.values.enabledWeekdays ?? [...DAILY_PLACEHOLDER_WEEKDAYS],
              'placeholder'
            );
            break;
          case 'daily_save_task': {
            const title = nextDailyDraft.values.title ?? DAILY_PLACEHOLDER_TITLE;
            const dueTime = nextDailyDraft.values.dueTime ?? DAILY_PLACEHOLDER_DUE_TIME;
            const remindersEnabled = nextDailyDraft.values.remindersEnabled ?? true;
            const reminderCount = nextDailyDraft.values.reminderCount ?? DAILY_PLACEHOLDER_REMINDER_COUNT;
            const reminderIntervalMinutes =
              nextDailyDraft.values.reminderIntervalMinutes ?? DAILY_PLACEHOLDER_REMINDER_INTERVAL;
            const enabledWeekdays = nextDailyDraft.values.enabledWeekdays ?? [...DAILY_PLACEHOLDER_WEEKDAYS];

            nextDailyDraft = withDraftField(nextDailyDraft, 'title', title, nextDailyDraft.sources.title ?? 'placeholder');
            nextDailyDraft = withDraftField(nextDailyDraft, 'dueTime', dueTime, nextDailyDraft.sources.dueTime ?? 'placeholder');
            nextDailyDraft = withDraftField(
              nextDailyDraft,
              'remindersEnabled',
              remindersEnabled,
              nextDailyDraft.sources.remindersEnabled ?? 'placeholder'
            );
            nextDailyDraft = withDraftField(
              nextDailyDraft,
              'reminderCount',
              reminderCount,
              nextDailyDraft.sources.reminderCount ?? 'placeholder'
            );
            nextDailyDraft = withDraftField(
              nextDailyDraft,
              'reminderIntervalMinutes',
              reminderIntervalMinutes,
              nextDailyDraft.sources.reminderIntervalMinutes ?? 'placeholder'
            );
            nextDailyDraft = withDraftField(
              nextDailyDraft,
              'enabledWeekdays',
              enabledWeekdays,
              nextDailyDraft.sources.enabledWeekdays ?? 'placeholder'
            );

            if (!nextDailyDraft.taskId) {
              const addDailyResult = addDailyTask({
                title,
                important: nextDailyDraft.values.important ?? false,
                dueTime,
                remindersEnabled,
                reminderCount,
                reminderIntervalMinutes,
                enabledWeekdays,
              });
              if (addDailyResult.ok && addDailyResult.value) {
                nextDailyDraft = {
                  ...nextDailyDraft,
                  taskId: addDailyResult.value,
                  cleanupCandidateTaskId: hasPlaceholderField(nextDailyDraft)
                    ? addDailyResult.value
                    : nextDailyDraft.cleanupCandidateTaskId,
                };
              }
            }
            break;
          }
          case 'one_time_name_task':
            nextOneTimeDraft = withDraftField(
              nextOneTimeDraft,
              'title',
              nextOneTimeDraft.values.title ?? ONE_TIME_PLACEHOLDER_TITLE,
              'placeholder'
            );
            break;
          case 'one_time_important':
            nextOneTimeDraft = withDraftField(
              nextOneTimeDraft,
              'important',
              nextOneTimeDraft.values.important ?? true,
              'placeholder'
            );
            break;
          case 'one_time_save_task': {
            const dateISO = nextOneTimeDraft.values.dateISO ?? toDateISO(new Date());
            const title = nextOneTimeDraft.values.title ?? ONE_TIME_PLACEHOLDER_TITLE;
            const important = nextOneTimeDraft.values.important ?? true;

            nextOneTimeDraft = withDraftField(nextOneTimeDraft, 'title', title, nextOneTimeDraft.sources.title ?? 'placeholder');
            nextOneTimeDraft = withDraftField(
              nextOneTimeDraft,
              'important',
              important,
              nextOneTimeDraft.sources.important ?? 'placeholder'
            );
            nextOneTimeDraft = withDraftField(
              nextOneTimeDraft,
              'dateISO',
              dateISO,
              nextOneTimeDraft.sources.dateISO ?? 'placeholder'
            );

            if (!nextOneTimeDraft.taskId) {
              const addOneTimeResult = addOneTimeTask({
                title,
                important,
                dueTime: undefined,
                remindersEnabled: false,
                reminderCount: DEFAULT_TASK_REMINDER_COUNT,
                reminderIntervalMinutes: DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
                dateISO,
              });
              if (addOneTimeResult.ok && addOneTimeResult.value) {
                nextOneTimeDraft = {
                  ...nextOneTimeDraft,
                  taskId: addOneTimeResult.value,
                  cleanupCandidateTaskId: hasPlaceholderField(nextOneTimeDraft)
                    ? addOneTimeResult.value
                    : nextOneTimeDraft.cleanupCandidateTaskId,
                };
              }
            }
            break;
          }
          case 'daily_reminders_count':
            nextSettingsDraft = {
              ...nextSettingsDraft,
              reminderCount: nextSettingsDraft.reminderCount ?? DAILY_PLACEHOLDER_REMINDER_COUNT,
              reminderCountSource: nextSettingsDraft.reminderCountSource ?? 'placeholder',
            };
            break;
          case 'daily_reminders_interval':
            nextSettingsDraft = {
              ...nextSettingsDraft,
              reminderIntervalMinutes: nextSettingsDraft.reminderIntervalMinutes ?? DAILY_PLACEHOLDER_REMINDER_INTERVAL,
              reminderIntervalMinutesSource: nextSettingsDraft.reminderIntervalMinutesSource ?? 'placeholder',
            };
            break;
          default:
            break;
        }
      }

      return markStepAndAdvance(previous, stepId, completionStatus, {
        dailyDraft: nextDailyDraft,
        oneTimeDraft: nextOneTimeDraft,
        settingsDraft: nextSettingsDraft,
      });
    });
  }, [addDailyTask, addOneTimeTask, markStepAndAdvance]);

  const skipTutorial = useCallback(() => {
    setTutorialState((previous) => {
      if (previous.status !== 'in-progress') {
        return previous;
      }

      return withTimestampPatch(previous, {
        status: 'skipped',
        skippedAtISO: new Date().toISOString(),
      });
    });
  }, []);

  const resumeTutorial = useCallback(() => {
    setTutorialState((previous) => {
      if (previous.status !== 'skipped') {
        return previous;
      }
      return withTimestampPatch(previous, {
        status: 'in-progress',
      });
    });
  }, []);

  const maybeCleanupPlaceholderDailyTask = useCallback(
    (taskId?: string) => {
      if (!taskId) {
        return;
      }
      const task = appState.dailyTasks.find((candidate) => candidate.id === taskId);
      if (!task) {
        return;
      }

      const hasLogState = Object.values(appState.logsByDate).some(
        (log) => (log.dailyTaskStates[taskId] ?? 'default') !== 'default'
      );
      if (hasLogState) {
        return;
      }

      const isPlaceholderTask =
        task.title === DAILY_PLACEHOLDER_TITLE &&
        task.important === false &&
        task.dueTime?.hour === DAILY_PLACEHOLDER_DUE_TIME.hour &&
        task.dueTime?.minute === DAILY_PLACEHOLDER_DUE_TIME.minute &&
        task.remindersEnabled === true &&
        task.reminderCount === DAILY_PLACEHOLDER_REMINDER_COUNT &&
        task.reminderIntervalMinutes === DAILY_PLACEHOLDER_REMINDER_INTERVAL &&
        task.enabledWeekdays.length === DAILY_PLACEHOLDER_WEEKDAYS.length &&
        DAILY_PLACEHOLDER_WEEKDAYS.every((weekday, index) => task.enabledWeekdays[index] === weekday);

      if (!isPlaceholderTask) {
        return;
      }

      removeDailyTask(taskId);
    },
    [appState.dailyTasks, appState.logsByDate, removeDailyTask]
  );

  const maybeCleanupPlaceholderOneTimeTask = useCallback(
    (taskId?: string) => {
      if (!taskId) {
        return;
      }
      const task = appState.oneTimeTasks.find((candidate) => candidate.id === taskId);
      if (!task) {
        return;
      }

      const hasLogState = Object.values(appState.logsByDate).some(
        (log) => (log.oneTimeTaskStates[taskId] ?? 'default') !== 'default'
      );
      if (hasLogState) {
        return;
      }

      const isPlaceholderTask =
        task.title === ONE_TIME_PLACEHOLDER_TITLE &&
        task.important === true &&
        task.dueTime === undefined &&
        task.remindersEnabled === false;

      if (!isPlaceholderTask) {
        return;
      }

      removeOneTimeTask(taskId);
    },
    [appState.logsByDate, appState.oneTimeTasks, removeOneTimeTask]
  );

  const finalizeTutorial = useCallback(() => {
    maybeCleanupPlaceholderDailyTask(tutorialState.dailyDraft.cleanupCandidateTaskId);
    maybeCleanupPlaceholderOneTimeTask(tutorialState.oneTimeDraft.cleanupCandidateTaskId);

    setTutorialState((previous) => {
      if (previous.status === 'completed') {
        return previous;
      }
      return completeTutorialState(previous);
    });
    setNavigationIntent({
      id: nextIntentId(),
      type: 'return-today',
    });
  }, [
    maybeCleanupPlaceholderDailyTask,
    maybeCleanupPlaceholderOneTimeTask,
    tutorialState.dailyDraft.cleanupCandidateTaskId,
    tutorialState.oneTimeDraft.cleanupCandidateTaskId,
  ]);

  const getNavigationIntent = useCallback(() => navigationIntent, [navigationIntent]);

  const acknowledgeNavigationIntent = useCallback((intentId: string) => {
    setNavigationIntent((previous) => {
      if (!previous || previous.id !== intentId) {
        return previous;
      }
      return null;
    });
  }, []);

  const value = useMemo<PostOnboardingTutorialContextValue>(
    () => ({
      isHydrated,
      isEligible,
      tutorialState,
      visibleStep,
      isInteractionLocked,
      activeAnchorId,
      activeAnchorRect,
      canSkip,
      showChecklistCard,
      checklistItems,
      registerAnchor,
      refreshAnchor,
      recordStepAction,
      advanceCurrentStepViaGotIt,
      getNavigationIntent,
      acknowledgeNavigationIntent,
      skipTutorial,
      resumeTutorial,
      finalizeTutorial,
    }),
    [
      isHydrated,
      isEligible,
      tutorialState,
      visibleStep,
      isInteractionLocked,
      activeAnchorId,
      activeAnchorRect,
      canSkip,
      showChecklistCard,
      checklistItems,
      registerAnchor,
      refreshAnchor,
      recordStepAction,
      advanceCurrentStepViaGotIt,
      getNavigationIntent,
      acknowledgeNavigationIntent,
      skipTutorial,
      resumeTutorial,
      finalizeTutorial,
    ]
  );

  return <PostOnboardingTutorialContext.Provider value={value}>{children}</PostOnboardingTutorialContext.Provider>;
}
