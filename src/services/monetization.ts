import type {
  AppState,
  PaywallPromptState,
  PlanTier,
  ProFeatureKey,
  UsageCounters,
} from '../types/models';
import { toDateISO } from '../utils/date';

export const HISTORY_FREE_WINDOW_DAYS = 14;
export const FULLSCREEN_PAYWALL_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const SUPPRESS_PROMPTS_DURATION_MS = 24 * 60 * 60 * 1000;
export const INLINE_PROMPT_DAILY_MAX = 2;

export type FeatureGateResult = {
  allowed: boolean;
  reason?: 'limit' | 'pro_required';
  used?: number;
  limit?: number;
};

export type PaywallSource = 'value_moment' | 'limit' | 'fallback';
export type PaywallSurface = 'fullscreen' | 'inline';

export type PaywallCopy = {
  eyebrow: string;
  title: string;
  body: string;
  primaryCta: string;
  secondaryCta: string;
};

export function isPaidTier(planTier: PlanTier): boolean {
  return planTier === 'trial' || planTier === 'pro';
}

export function resolvePlanTierFromEntitlement(input: {
  planStatus?: string;
  allowCloudStorage?: boolean;
  trialEndsAtISO?: string;
}): PlanTier {
  const planStatus = (input.planStatus ?? '').trim().toLowerCase();
  const hasManualAccess = input.allowCloudStorage === true;
  if (planStatus === 'paid' || hasManualAccess) {
    return 'pro';
  }
  if (planStatus === 'trial') {
    if (!input.trialEndsAtISO) {
      return 'trial';
    }
    const trialEndsAt = new Date(input.trialEndsAtISO).getTime();
    if (!Number.isNaN(trialEndsAt) && trialEndsAt >= Date.now()) {
      return 'trial';
    }
  }
  return 'free';
}

export function refreshUsageCountersForDate(counters: UsageCounters, now: Date = new Date()): UsageCounters {
  const dateKeyLocal = toDateISO(now);
  if (counters.dateKeyLocal === dateKeyLocal) {
    return counters;
  }

  return {
    dateKeyLocal,
    aiResponsesUsed: 0,
    voiceCommandsUsed: 0,
  };
}

export function refreshPaywallPromptForDate(promptState: PaywallPromptState, now: Date = new Date()): PaywallPromptState {
  const dateKeyLocal = toDateISO(now);
  if (promptState.lastInlineDateKeyLocal === dateKeyLocal) {
    return promptState;
  }

  return {
    ...promptState,
    lastInlineDateKeyLocal: dateKeyLocal,
    inlineShownToday: 0,
  };
}

export function canUseFeature(planTier: PlanTier, usage: UsageCounters, featureKey: ProFeatureKey): FeatureGateResult {
  void usage;

  if (isPaidTier(planTier)) {
    return {
      allowed: true,
    };
  }

  if (featureKey === 'ai_coach') {
    return {
      allowed: false,
      reason: 'pro_required',
    };
  }

  if (featureKey === 'voice_commands') {
    return {
      allowed: true,
    };
  }

  if (featureKey === 'cloud_sync') {
    return {
      allowed: true,
    };
  }

  return {
    allowed: false,
    reason: 'pro_required',
  };
}

export function consumeUsageForFeature(planTier: PlanTier, usage: UsageCounters, featureKey: ProFeatureKey): UsageCounters {
  void planTier;
  void featureKey;
  return usage;
}

export function canShowFullScreenPaywall(promptState: PaywallPromptState, nowISO: string): boolean {
  if (promptState.fullScreenShownThisSession) {
    return false;
  }

  if (promptState.suppressAllUntilISO) {
    const suppressUntil = new Date(promptState.suppressAllUntilISO).getTime();
    const nowTime = new Date(nowISO).getTime();
    if (!Number.isNaN(suppressUntil) && !Number.isNaN(nowTime) && nowTime < suppressUntil) {
      return false;
    }
  }

  if (promptState.lastFullScreenAtISO) {
    const lastShown = new Date(promptState.lastFullScreenAtISO).getTime();
    const nowTime = new Date(nowISO).getTime();
    if (!Number.isNaN(lastShown) && !Number.isNaN(nowTime) && nowTime - lastShown < FULLSCREEN_PAYWALL_COOLDOWN_MS) {
      return false;
    }
  }

  return true;
}

export function canShowInlinePaywall(promptState: PaywallPromptState, nowISO: string): boolean {
  if (promptState.suppressAllUntilISO) {
    const suppressUntil = new Date(promptState.suppressAllUntilISO).getTime();
    const nowTime = new Date(nowISO).getTime();
    if (!Number.isNaN(suppressUntil) && !Number.isNaN(nowTime) && nowTime < suppressUntil) {
      return false;
    }
  }

  return promptState.inlineShownToday < INLINE_PROMPT_DAILY_MAX;
}

export function markFullScreenPaywallShown(promptState: PaywallPromptState, nowISO: string): PaywallPromptState {
  return {
    ...promptState,
    lastFullScreenAtISO: nowISO,
    fullScreenShownThisSession: true,
  };
}

export function markInlinePaywallShown(promptState: PaywallPromptState, now: Date = new Date()): PaywallPromptState {
  const refreshed = refreshPaywallPromptForDate(promptState, now);
  return {
    ...refreshed,
    inlineShownToday: refreshed.inlineShownToday + 1,
  };
}

export function markPaywallDismissed(promptState: PaywallPromptState, now: Date = new Date()): PaywallPromptState {
  return {
    ...promptState,
    suppressAllUntilISO: new Date(now.getTime() + SUPPRESS_PROMPTS_DURATION_MS).toISOString(),
  };
}

export function resetPaywallSessionFlag(promptState: PaywallPromptState): PaywallPromptState {
  if (!promptState.fullScreenShownThisSession) {
    return promptState;
  }
  return {
    ...promptState,
    fullScreenShownThisSession: false,
  };
}

export function getTotalCompletedTaskCount(state: AppState): number {
  return Object.values(state.logsByDate).reduce((count, dayLog) => {
    const completedDaily = Object.values(dayLog.dailyTaskStates).reduce(
      (innerCount, taskState) => innerCount + (taskState === 'completed' ? 1 : 0),
      0
    );
    const completedOneTime = Object.values(dayLog.oneTimeTaskStates).reduce(
      (innerCount, taskState) => innerCount + (taskState === 'completed' ? 1 : 0),
      0
    );
    return count + completedDaily + completedOneTime;
  }, 0);
}

function limitCopyForFeature(featureKey: ProFeatureKey): Pick<PaywallCopy, 'title' | 'body'> {
  if (featureKey === 'ai_coach') {
    return {
      title: 'AI task assistance is Pro.',
      body: 'Upgrade to unlock AI task assistance and keep momentum with guided next steps.',
    };
  }
  if (featureKey === 'voice_commands') {
    return {
      title: 'Voice task command',
      body: 'Use voice to quickly add or remove tasks hands-free.',
    };
  }
  if (featureKey === 'smart_reminders') {
    return {
      title: 'Free reminder limits are active.',
      body: 'Pro unlocks unlimited reminders and full scheduling flexibility.',
    };
  }
  if (featureKey === 'cloud_sync') {
    return {
      title: 'Cloud backup',
      body: 'Cloud backup is available so your task system stays protected across devices.',
    };
  }
  return {
    title: 'Free shows the last 14 days.',
    body: 'Pro unlocks full history so you can review real trends, not snapshots.',
  };
}

export function getPaywallCopy(source: PaywallSource, featureKey?: ProFeatureKey): PaywallCopy {
  const base: PaywallCopy = {
    eyebrow: source === 'limit' ? 'Upgrade to Pace Pro' : 'Pace Pro',
    title: 'Unlock full task flexibility with Pace Pro.',
    body: 'Unlock AI task assistance, unlimited reminders, unlimited daily and one-time task capacity, and important task priority.',
    primaryCta: 'Start 7-day Pro trial',
    secondaryCta: 'Keep free mode',
  };

  if (source === 'limit' && featureKey) {
    const copy = limitCopyForFeature(featureKey);
    return {
      ...base,
      title: copy.title,
      body: copy.body,
    };
  }

  return base;
}
