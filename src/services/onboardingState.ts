import AsyncStorage from '@react-native-async-storage/async-storage';

const ONBOARDING_STATE_KEY = 'checkin-onboarding-state-v1';
const PAYWALL_DELAY_MS = 24 * 60 * 60 * 1000;

export type OnboardingVariant = 'A' | 'B';
export type NudgeWindow = 'morning' | 'afternoon' | 'evening';
export type ReminderPace = 'gentle' | 'balanced' | 'intense';
export type PrimaryGoal = 'never-miss-important' | 'stay-consistent' | 'get-help-fast';
export type BlockerType = 'forgetting' | 'overwhelm' | 'starting';

export type PersonalizationAnswers = {
  blocker?: BlockerType;
  nudgeWindow?: NudgeWindow;
  reminderPace?: ReminderPace;
  primaryGoal?: PrimaryGoal;
};

export type OnboardingState = {
  installedAtISO: string;
  onboardingVariant: OnboardingVariant;
  completedAtISO?: string;
  paywallShownAtISO?: string;
  personalization?: PersonalizationAnswers;
};

function pickOnboardingVariant(): OnboardingVariant {
  return Math.random() < 0.5 ? 'A' : 'B';
}

function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }
  return !Number.isNaN(new Date(value).getTime());
}

function sanitizeVariant(value: unknown): OnboardingVariant {
  return value === 'A' || value === 'B' ? value : pickOnboardingVariant();
}

function sanitizePersonalization(value: unknown): PersonalizationAnswers | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const raw = value as Record<string, unknown>;
  const next: PersonalizationAnswers = {};

  if (raw.blocker === 'forgetting' || raw.blocker === 'overwhelm' || raw.blocker === 'starting') {
    next.blocker = raw.blocker;
  }
  if (raw.nudgeWindow === 'morning' || raw.nudgeWindow === 'afternoon' || raw.nudgeWindow === 'evening') {
    next.nudgeWindow = raw.nudgeWindow;
  }
  if (raw.reminderPace === 'gentle' || raw.reminderPace === 'balanced' || raw.reminderPace === 'intense') {
    next.reminderPace = raw.reminderPace;
  }
  if (raw.primaryGoal === 'never-miss-important' || raw.primaryGoal === 'stay-consistent' || raw.primaryGoal === 'get-help-fast') {
    next.primaryGoal = raw.primaryGoal;
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

function normalizeOnboardingState(input: unknown): OnboardingState {
  if (!input || typeof input !== 'object') {
    return {
      installedAtISO: new Date().toISOString(),
      onboardingVariant: pickOnboardingVariant(),
    };
  }

  const raw = input as Record<string, unknown>;

  return {
    installedAtISO: isISODate(raw.installedAtISO) ? raw.installedAtISO : new Date().toISOString(),
    onboardingVariant: sanitizeVariant(raw.onboardingVariant),
    completedAtISO: isISODate(raw.completedAtISO) ? raw.completedAtISO : undefined,
    paywallShownAtISO: isISODate(raw.paywallShownAtISO) ? raw.paywallShownAtISO : undefined,
    personalization: sanitizePersonalization(raw.personalization),
  };
}

export async function saveOnboardingState(state: OnboardingState): Promise<void> {
  await AsyncStorage.setItem(ONBOARDING_STATE_KEY, JSON.stringify(state));
}

export async function loadOnboardingState(): Promise<OnboardingState> {
  const raw = await AsyncStorage.getItem(ONBOARDING_STATE_KEY);
  let parsed: unknown = undefined;
  if (raw) {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      parsed = undefined;
    }
  }
  const state = normalizeOnboardingState(parsed);

  if (!raw) {
    await saveOnboardingState(state);
  }

  return state;
}

export async function updateOnboardingState(patch: Partial<OnboardingState>): Promise<OnboardingState> {
  const current = await loadOnboardingState();
  const next: OnboardingState = {
    ...current,
    ...patch,
    personalization: patch.personalization === undefined ? current.personalization : patch.personalization,
  };
  await saveOnboardingState(next);
  return next;
}

export async function markOnboardingCompleted(answers?: PersonalizationAnswers): Promise<OnboardingState> {
  const nowISO = new Date().toISOString();
  return updateOnboardingState({
    completedAtISO: nowISO,
    personalization: answers,
  });
}

export async function markPaywallShown(): Promise<OnboardingState> {
  return updateOnboardingState({
    paywallShownAtISO: new Date().toISOString(),
  });
}

export async function resetOnboardingForTesting(): Promise<OnboardingState> {
  const current = await loadOnboardingState();
  const next: OnboardingState = {
    ...current,
    completedAtISO: undefined,
    paywallShownAtISO: undefined,
    personalization: undefined,
  };
  await saveOnboardingState(next);
  return next;
}

export function isPaywallDue(state: OnboardingState, now = Date.now()): boolean {
  if (!state.completedAtISO) {
    return false;
  }
  if (state.paywallShownAtISO) {
    return false;
  }

  const installedAt = new Date(state.installedAtISO).getTime();
  if (Number.isNaN(installedAt)) {
    return false;
  }

  return now >= installedAt + PAYWALL_DELAY_MS;
}
