import AsyncStorage from '@react-native-async-storage/async-storage';

import { POST_ONBOARDING_TUTORIAL_STEPS } from './flow';
import type {
  PostOnboardingTutorialState,
  TutorialFieldSource,
  TutorialStepId,
  TutorialStepStatus,
  TutorialTaskDraftSources,
  TutorialTaskDraftState,
  TutorialTaskDraftValues,
} from './types';
import type { WeekdayIndex } from '../../types/models';

const TUTORIAL_STATE_KEY = 'checkin-post-onboarding-tutorial-v1';
const STATE_VERSION = 2 as const;

const VALID_STEP_IDS: TutorialStepId[] = POST_ONBOARDING_TUTORIAL_STEPS.map((step) => step.id);
const STEP_STATUS_VALUES: TutorialStepStatus[] = ['pending', 'completed', 'skipped-with-placeholder'];

function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }
  return !Number.isNaN(new Date(value).getTime());
}

function sanitizeStepId(value: unknown): TutorialStepId {
  if (typeof value === 'string' && VALID_STEP_IDS.includes(value as TutorialStepId)) {
    return value as TutorialStepId;
  }
  return 'daily_add_task';
}

function sanitizeBoolean(value: unknown): boolean {
  return value === true;
}

function sanitizeStatus(value: unknown): PostOnboardingTutorialState['status'] {
  if (value === 'in-progress' || value === 'skipped' || value === 'completed' || value === 'not-started') {
    return value;
  }
  return 'not-started';
}

function sanitizeFieldSource(value: unknown): TutorialFieldSource | undefined {
  if (value === 'user' || value === 'placeholder') {
    return value;
  }
  return undefined;
}

function sanitizeTutorialTaskDraftValues(value: unknown): TutorialTaskDraftValues {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const raw = value as Record<string, unknown>;
  return {
    title: typeof raw.title === 'string' ? raw.title : undefined,
    important: typeof raw.important === 'boolean' ? raw.important : undefined,
    dueTime:
      raw.dueTime &&
      typeof raw.dueTime === 'object' &&
      typeof (raw.dueTime as { hour?: unknown }).hour === 'number' &&
      typeof (raw.dueTime as { minute?: unknown }).minute === 'number'
        ? { hour: (raw.dueTime as { hour: number }).hour, minute: (raw.dueTime as { minute: number }).minute }
        : undefined,
    remindersEnabled: typeof raw.remindersEnabled === 'boolean' ? raw.remindersEnabled : undefined,
    reminderCount: typeof raw.reminderCount === 'number' ? raw.reminderCount : undefined,
    reminderIntervalMinutes: typeof raw.reminderIntervalMinutes === 'number' ? raw.reminderIntervalMinutes : undefined,
    enabledWeekdays:
      Array.isArray(raw.enabledWeekdays) && raw.enabledWeekdays.every((entry) => typeof entry === 'number')
        ? ((raw.enabledWeekdays as number[]).filter((entry) => entry >= 0 && entry <= 6) as WeekdayIndex[])
        : undefined,
    dateISO: typeof raw.dateISO === 'string' ? raw.dateISO : undefined,
  };
}

function sanitizeTutorialTaskDraftSources(value: unknown): TutorialTaskDraftSources {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const raw = value as Record<string, unknown>;
  return {
    title: sanitizeFieldSource(raw.title),
    important: sanitizeFieldSource(raw.important),
    dueTime: sanitizeFieldSource(raw.dueTime),
    remindersEnabled: sanitizeFieldSource(raw.remindersEnabled),
    reminderCount: sanitizeFieldSource(raw.reminderCount),
    reminderIntervalMinutes: sanitizeFieldSource(raw.reminderIntervalMinutes),
    enabledWeekdays: sanitizeFieldSource(raw.enabledWeekdays),
    dateISO: sanitizeFieldSource(raw.dateISO),
  };
}

function sanitizeTutorialTaskDraftState(value: unknown): TutorialTaskDraftState {
  if (!value || typeof value !== 'object') {
    return {
      values: {},
      sources: {},
    };
  }

  const raw = value as Record<string, unknown>;
  return {
    taskId: typeof raw.taskId === 'string' && raw.taskId.trim().length > 0 ? raw.taskId.trim() : undefined,
    cleanupCandidateTaskId:
      typeof raw.cleanupCandidateTaskId === 'string' && raw.cleanupCandidateTaskId.trim().length > 0
        ? raw.cleanupCandidateTaskId.trim()
        : undefined,
    values: sanitizeTutorialTaskDraftValues(raw.values),
    sources: sanitizeTutorialTaskDraftSources(raw.sources),
  };
}

function buildDefaultStepStatusById(): Record<TutorialStepId, TutorialStepStatus> {
  return VALID_STEP_IDS.reduce(
    (accumulator, stepId) => ({
      ...accumulator,
      [stepId]: 'pending',
    }),
    {} as Record<TutorialStepId, TutorialStepStatus>
  );
}

function sanitizeStepStatusById(value: unknown): Record<TutorialStepId, TutorialStepStatus> {
  if (!value || typeof value !== 'object') {
    return buildDefaultStepStatusById();
  }

  const raw = value as Record<string, unknown>;
  const fallback = buildDefaultStepStatusById();
  VALID_STEP_IDS.forEach((stepId) => {
    const statusCandidate = raw[stepId];
    if (STEP_STATUS_VALUES.includes(statusCandidate as TutorialStepStatus)) {
      fallback[stepId] = statusCandidate as TutorialStepStatus;
    }
  });
  return fallback;
}

export function createDefaultTutorialState(onboardingCompletedAtISO?: string): PostOnboardingTutorialState {
  const nowISO = new Date().toISOString();
  return {
    version: STATE_VERSION,
    status: 'not-started',
    currentStepId: 'daily_add_task',
    stepStatusById: buildDefaultStepStatusById(),
    dailyDraft: {
      values: {},
      sources: {},
    },
    oneTimeDraft: {
      values: {},
      sources: {},
    },
    settingsDraft: {},
    onboardingCompletedAtISO: isISODate(onboardingCompletedAtISO) ? onboardingCompletedAtISO : undefined,
    updatedAtISO: nowISO,
  };
}

function normalizeTutorialState(
  value: unknown,
  onboardingCompletedAtISO?: string
): PostOnboardingTutorialState {
  if (!value || typeof value !== 'object') {
    return createDefaultTutorialState(onboardingCompletedAtISO);
  }

  const raw = value as Record<string, unknown>;
  const fallback = createDefaultTutorialState(onboardingCompletedAtISO);
  const normalizedOnboardingCompletedAtISO =
    isISODate(raw.onboardingCompletedAtISO) ? raw.onboardingCompletedAtISO : fallback.onboardingCompletedAtISO;

  const normalizedVersion = typeof raw.version === 'number' ? raw.version : 1;
  if (normalizedVersion < STATE_VERSION) {
    const migrated = createDefaultTutorialState(normalizedOnboardingCompletedAtISO);
    migrated.status = sanitizeStatus(raw.status);
    migrated.currentStepId = migrated.status === 'completed' ? 'finish' : 'daily_add_task';
    migrated.startedAtISO = isISODate(raw.startedAtISO) ? raw.startedAtISO : undefined;
    migrated.skippedAtISO = isISODate(raw.skippedAtISO) ? raw.skippedAtISO : undefined;
    migrated.completedAtISO = isISODate(raw.completedAtISO) ? raw.completedAtISO : undefined;
    migrated.updatedAtISO = isISODate(raw.updatedAtISO) ? raw.updatedAtISO : fallback.updatedAtISO;
    const legacyTutorialTaskId =
      typeof raw.tutorialTaskId === 'string' && raw.tutorialTaskId.trim().length > 0 ? raw.tutorialTaskId.trim() : undefined;
    if (legacyTutorialTaskId) {
      migrated.dailyDraft.taskId = legacyTutorialTaskId;
    }
    if (migrated.status === 'completed') {
      migrated.stepStatusById = VALID_STEP_IDS.reduce(
        (accumulator, stepId) => ({
          ...accumulator,
          [stepId]: 'completed',
        }),
        {} as Record<TutorialStepId, TutorialStepStatus>
      );
    }
    return migrated;
  }

  return {
    version: STATE_VERSION,
    status: sanitizeStatus(raw.status),
    currentStepId: sanitizeStepId(raw.currentStepId),
    stepStatusById: sanitizeStepStatusById(raw.stepStatusById),
    dailyDraft: sanitizeTutorialTaskDraftState(raw.dailyDraft),
    oneTimeDraft: sanitizeTutorialTaskDraftState(raw.oneTimeDraft),
    settingsDraft:
      raw.settingsDraft && typeof raw.settingsDraft === 'object'
        ? {
            reminderCount:
              typeof (raw.settingsDraft as { reminderCount?: unknown }).reminderCount === 'number'
                ? ((raw.settingsDraft as { reminderCount: number }).reminderCount as number)
                : undefined,
            reminderCountSource: sanitizeFieldSource(
              (raw.settingsDraft as { reminderCountSource?: unknown }).reminderCountSource
            ),
            reminderIntervalMinutes:
              typeof (raw.settingsDraft as { reminderIntervalMinutes?: unknown }).reminderIntervalMinutes === 'number'
                ? ((raw.settingsDraft as { reminderIntervalMinutes: number }).reminderIntervalMinutes as number)
                : undefined,
            reminderIntervalMinutesSource: sanitizeFieldSource(
              (raw.settingsDraft as { reminderIntervalMinutesSource?: unknown }).reminderIntervalMinutesSource
            ),
          }
        : {},
    onboardingCompletedAtISO: normalizedOnboardingCompletedAtISO,
    startedAtISO: isISODate(raw.startedAtISO) ? raw.startedAtISO : undefined,
    skippedAtISO: isISODate(raw.skippedAtISO) ? raw.skippedAtISO : undefined,
    completedAtISO: isISODate(raw.completedAtISO) ? raw.completedAtISO : undefined,
    updatedAtISO: isISODate(raw.updatedAtISO) ? raw.updatedAtISO : fallback.updatedAtISO,
  };
}

export async function loadTutorialState(
  onboardingCompletedAtISO?: string
): Promise<PostOnboardingTutorialState> {
  const raw = await AsyncStorage.getItem(TUTORIAL_STATE_KEY);
  if (!raw) {
    return createDefaultTutorialState(onboardingCompletedAtISO);
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    return normalizeTutorialState(parsed, onboardingCompletedAtISO);
  } catch {
    return createDefaultTutorialState(onboardingCompletedAtISO);
  }
}

export async function saveTutorialState(state: PostOnboardingTutorialState): Promise<void> {
  await AsyncStorage.setItem(TUTORIAL_STATE_KEY, JSON.stringify(state));
}
