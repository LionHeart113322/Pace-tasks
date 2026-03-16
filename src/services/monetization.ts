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

export type PaywallBullet = {
  text: string;
  detail?: string;
  highlight?: boolean;
};

export type PaywallPreview = {
  eyebrow?: string;
  title: string;
  body: string;
  chips?: string[];
};

export type PaywallCopy = {
  eyebrow: string;
  title: string;
  body: string;
  primaryCta: string;
  secondaryCta: string;
  bullets: PaywallBullet[];
  preview?: PaywallPreview;
  offerTitle?: string;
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

function limitCopyForFeature(featureKey: ProFeatureKey): Pick<PaywallCopy, 'title' | 'body' | 'bullets' | 'preview'> {
  if (featureKey === 'ai_coach') {
    return {
      title: 'Stop staring at your list.\nStart moving on it.',
      body: 'Pace Pro turns "What should I do?" into one clear next step, then helps you keep going.',
      preview: {
        eyebrow: 'What AI Coach does',
        title: 'Next step: read 10 pages',
        body: 'One concrete move now. Automatic check-ins if you stall. A weekly summary so progress feels real.',
        chips: ['1 clear next step', 'Momentum check-ins', 'Weekly progress'],
      },
      bullets: [
        {
          text: 'Get unstuck fast',
          detail: 'Tap Need help and Pace picks the best next action instead of another vague suggestion.',
          highlight: true,
        },
        {
          text: 'Lose less momentum',
          detail: 'Automatic check-ins notice when you drift and pull you back sooner.',
          highlight: true,
        },
        {
          text: 'Build consistency',
          detail: 'Weekly reports make progress visible so you stay motivated.',
          highlight: true,
        },
        {
          text: 'Ask anytime',
          detail: 'Use AI Coach whenever you need help deciding what matters next.',
        },
      ],
    };
  }

  if (featureKey === 'voice_commands') {
    return {
      title: 'Capture tasks before they disappear.',
      body: 'Say it once. Pace adds, organizes, and updates tasks without slowing you down.',
      preview: {
        eyebrow: 'What voice unlocks',
        title: 'Add or update tasks while moving',
        body: 'Use your voice when typing is slow, awkward, or impossible.',
        chips: ['Hands-free capture', 'Quick edits', 'Faster input'],
      },
      bullets: [
        {
          text: 'Capture tasks instantly',
          detail: 'Add ideas the moment they show up instead of hoping you remember later.',
          highlight: true,
        },
        {
          text: 'Manage your day without typing',
          detail: 'Reorder, update, and clean up tasks while your hands stay busy.',
          highlight: true,
        },
        {
          text: 'Stay in the moment',
          detail: 'Useful while walking, cooking, commuting, or in the middle of work.',
          highlight: true,
        },
        {
          text: 'Talk naturally',
          detail: 'Use normal language instead of rigid commands.',
        },
      ],
    };
  }

  if (featureKey === 'smart_reminders') {
    return {
      title: 'Do not let important tasks fade out.',
      body: 'Pace Pro follows up until the thing actually gets done, not just until one reminder is ignored.',
      preview: {
        eyebrow: 'What changes with Pro',
        title: 'More follow-through, fewer forgotten tasks',
        body: 'Reminder bursts and overdue nudges keep pressure on the right tasks at the right time.',
        chips: ['Reminder bursts', 'Overdue follow-up', 'Priority-aware nudges'],
      },
      bullets: [
        {
          text: 'Follow up automatically',
          detail: 'A task can get more than one nudge, so one missed notification does not end the chain.',
          highlight: true,
        },
        {
          text: 'Escalate when it matters',
          detail: 'Overdue and important tasks get stronger follow-up before they drift too far.',
          highlight: true,
        },
        {
          text: 'Match the task',
          detail: 'Reminder timing can reflect the urgency of the work, not a one-size-fits-all rule.',
          highlight: true,
        },
        {
          text: 'Rely less on memory',
          detail: 'Let Pace hold the follow-up pressure so you do not have to.',
        },
      ],
    };
  }

  if (featureKey === 'cloud_sync') {
    return {
      title: 'Your tasks, safe and always with you.',
      body: 'Automatic cloud backup keeps your progress available even if you switch phones or reinstall the app.',
      preview: {
        eyebrow: 'What cloud sync solves',
        title: 'Your system survives new phones and bad luck',
        body: 'Tasks, history, and progress stay tied to your account instead of one device.',
        chips: ['Backup', 'Restore', 'Cross-device safety'],
      },
      bullets: [
        {
          text: 'Back up automatically',
          detail: 'Your task system is saved without extra effort from you.',
          highlight: true,
        },
        {
          text: 'Restore with confidence',
          detail: 'Move to a new phone without rebuilding your setup from scratch.',
          highlight: true,
        },
        {
          text: 'Keep progress attached to your account',
          detail: 'Your data stays with you, not with one device.',
          highlight: true,
        },
        {
          text: 'Stay private',
          detail: 'Your account data stays encrypted and scoped to you.',
        },
      ],
    };
  }

  return {
    title: 'See proof that your system is working.',
    body: 'Unlock your full history to spot patterns, keep streaks alive, and stay motivated longer.',
    preview: {
      eyebrow: 'What history gives you',
      title: 'Wins you can look back on',
      body: 'Seeing completed days, streaks, and patterns makes it easier to trust the process and keep going.',
      chips: ['Full timeline', 'Streaks', 'Pattern spotting'],
    },
    bullets: [
      {
        text: 'See the full timeline',
        detail: 'Look back across weeks and months instead of only what happened recently.',
        highlight: true,
      },
      {
        text: 'Protect momentum',
        detail: 'Streak history helps you keep going when the week gets hard.',
        highlight: true,
      },
      {
        text: 'Spot patterns faster',
        detail: 'Use past behavior to plan better and recover faster after rough days.',
        highlight: true,
      },
      {
        text: 'Trust your progress',
        detail: 'History turns vague effort into visible evidence.',
      },
    ],
  };
}

const DEFAULT_PAYWALL_BULLETS: PaywallBullet[] = [
  {
    text: 'Know the next step',
    detail: 'Need help turns a messy list into one clear action you can do now.',
    highlight: true,
  },
  {
    text: 'Keep momentum',
    detail: 'Reminder sequences and check-ins pull you back before tasks drift.',
    highlight: true,
  },
  {
    text: 'See your progress',
    detail: 'History and weekly summaries show wins, streaks, and patterns.',
    highlight: true,
  },
  {
    text: 'Capture tasks fast',
    detail: 'Voice commands let you add and organize without typing.',
  },
];

export function getLockedFeatureCopy(featureKey: ProFeatureKey): LockedFeatureCopy {
  const featureCopy = limitCopyForFeature(featureKey);
  return {
    title: featureCopy.title,
    body: featureCopy.body,
    cta: 'Try Pro Free',
  };
}

export function getPaywallCopy(source: PaywallSource, featureKey?: ProFeatureKey, screen?: string): PaywallCopy {
  void screen;

  const base: PaywallCopy = {
    eyebrow: 'PACE PRO',
    title: 'Finish more of what you planned.',
    body: 'Pace Pro helps you decide faster, follow through longer, and see proof that your system is working.',
    primaryCta: 'Start 7-Day Free Trial',
    secondaryCta: 'Keep using free',
    preview: {
      eyebrow: 'What changes with Pro',
      title: 'Less hesitation. More finished tasks.',
      body: 'When your day gets messy, Pace gives you the next move, keeps nudging, and shows progress you can actually feel.',
      chips: ['AI next step', 'Smart reminder bursts', 'Weekly progress review'],
    },
    bullets: DEFAULT_PAYWALL_BULLETS,
    offerTitle: '7-day free trial',
    reassurance: 'Then $4.99/month. Cancel anytime.',
    footerActionLabel: 'Restore purchases',
  };

  if (source === 'limit' && featureKey) {
    const copy = limitCopyForFeature(featureKey);
    return {
      ...base,
      title: copy.title,
      body: copy.body,
      bullets: copy.bullets,
      preview: copy.preview,
    };
  }

  return base;
}
