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
  bullets: string[];
  reassurance?: string;
  footerActionLabel?: string;
};

export type LockedFeatureCopy = {
  title: string;
  body: string;
  cta: string;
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

function limitCopyForFeature(featureKey: ProFeatureKey): Pick<PaywallCopy, 'title' | 'body' | 'bullets'> {
  if (featureKey === 'ai_coach') {
    return {
      title: 'AI Coach is locked on Free.',
      body: 'Get guided next steps, task follow-ups, and day/week summaries.',
      bullets: [
        'Fast next-step coaching on stuck tasks',
        'Follow-up guidance when momentum slips',
        'Day and week summaries for progress clarity',
      ],
    };
  }
  if (featureKey === 'voice_commands') {
    return {
      title: 'Voice command boost is locked.',
      body: 'Use voice to add, remove, and organize tasks quickly.',
      bullets: [
        'Capture tasks hands-free in seconds',
        'Natural-language add/remove commands',
        'Faster inbox cleanup without typing',
      ],
    };
  }
  if (featureKey === 'smart_reminders') {
    return {
      title: 'Advanced reminders are locked.',
      body: 'Run reminder sequences and overdue escalation so tasks do not drift.',
      bullets: [
        'Multiple reminders before due time',
        'Higher-frequency reminder sequences',
        'Overdue escalation for high-priority tasks',
      ],
    };
  }
  if (featureKey === 'cloud_sync') {
    return {
      title: 'Cloud backup is locked.',
      body: 'Keep your task system synced and protected across devices.',
      bullets: [
        'Automatic backup protection',
        'Cross-device continuity',
        'Faster recovery if you switch phones',
      ],
    };
  }
  return {
    title: 'Past history is locked.',
    body: 'Free shows 14 days. Pro unlocks your full timeline.',
    bullets: [
      'See long-term streaks and trend changes',
      'Review older highlights and challenges',
      'Use full history for better planning',
    ],
  };
}

const DEFAULT_PAYWALL_BULLETS = [
  'AI Coach for next steps and follow-ups',
  'Advanced reminder sequences and overdue escalation',
  'Full history beyond the 14-day free window',
  'Priority support for high-impact tasks',
];

export function getLockedFeatureCopy(featureKey: ProFeatureKey): LockedFeatureCopy {
  const featureCopy = limitCopyForFeature(featureKey);
  return {
    title: featureCopy.title,
    body: featureCopy.body,
    cta: 'Upgrade to Pro',
  };
}

export function getPaywallCopy(source: PaywallSource, featureKey?: ProFeatureKey, screen?: string): PaywallCopy {
  void screen;

  const base: PaywallCopy = {
    eyebrow: source === 'limit' ? 'Upgrade to Pace Pro' : 'Pace Pro',
    title: 'Unlock Pace Pro',
    body: 'AI guidance, advanced reminders, full history, and stronger accountability.',
    primaryCta: 'Start 7-day Pro trial',
    secondaryCta: 'Not now',
    bullets: DEFAULT_PAYWALL_BULLETS,
    reassurance: '7-day trial. Cancel anytime.',
    footerActionLabel: 'Restore purchases',
  };

  if (source === 'limit' && featureKey) {
    const copy = limitCopyForFeature(featureKey);
    return {
      ...base,
      title: copy.title,
      body: copy.body,
      bullets: copy.bullets,
    };
  }

  return base;
}
