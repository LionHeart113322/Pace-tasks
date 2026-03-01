import type { View } from 'react-native';

import type { CheckinTime, WeekdayIndex } from '../../types/models';

export type TutorialStatus = 'not-started' | 'in-progress' | 'skipped' | 'completed';
export type TutorialStepStatus = 'pending' | 'completed' | 'skipped-with-placeholder';
export type TutorialSurface = 'today' | 'history' | 'settings';
export type TutorialActiveSurface = TutorialSurface | 'ai';
export type TutorialFieldSource = 'user' | 'placeholder';

export type TutorialStepId =
  | 'daily_add_task'
  | 'daily_name_task'
  | 'daily_due_time_intro'
  | 'daily_reminders_intro'
  | 'daily_weekdays'
  | 'daily_save_task'
  | 'voice_add_task'
  | 'one_time_add_task'
  | 'one_time_name_task'
  | 'one_time_important'
  | 'one_time_save_task'
  | 'one_time_behavior'
  | 'need_help'
  | 'daily_highlights_today'
  | 'daily_highlights_history'
  | 'daily_reminders_settings_intro'
  | 'daily_reminders_count'
  | 'daily_reminders_interval'
  | 'daily_reminders_save'
  | 'finish';

export type TutorialAnchorId =
  | 'today-add-daily'
  | 'today-add-one-time'
  | 'today-one-time-section'
  | 'today-need-help'
  | 'today-daily-highlight-card'
  | 'today-voice-fab'
  | 'history-highlights-section'
  | 'modal-task-title-input'
  | 'modal-important-toggle'
  | 'modal-due-time-toggle'
  | 'modal-reminders-toggle'
  | 'modal-weekdays-selector'
  | 'modal-task-save-button'
  | 'settings-daily-checkin-section'
  | 'settings-reminder-count-input'
  | 'settings-reminder-interval-input'
  | 'settings-save-schedule'
  | 'settings-back-button';

export type TutorialTaskDraftValues = {
  title?: string;
  important?: boolean;
  dueTime?: CheckinTime;
  remindersEnabled?: boolean;
  reminderCount?: number;
  reminderIntervalMinutes?: number;
  enabledWeekdays?: WeekdayIndex[];
  dateISO?: string;
};

export type TutorialTaskDraftSources = {
  title?: TutorialFieldSource;
  important?: TutorialFieldSource;
  dueTime?: TutorialFieldSource;
  remindersEnabled?: TutorialFieldSource;
  reminderCount?: TutorialFieldSource;
  reminderIntervalMinutes?: TutorialFieldSource;
  enabledWeekdays?: TutorialFieldSource;
  dateISO?: TutorialFieldSource;
};

export type TutorialTaskDraftState = {
  taskId?: string;
  cleanupCandidateTaskId?: string;
  values: TutorialTaskDraftValues;
  sources: TutorialTaskDraftSources;
};

export type TutorialSettingsDraftState = {
  reminderCount?: number;
  reminderCountSource?: TutorialFieldSource;
  reminderIntervalMinutes?: number;
  reminderIntervalMinutesSource?: TutorialFieldSource;
};

export type TutorialNavigationIntent =
  | { id: string; type: 'switch-tab'; tab: 'Today' | 'History' | 'AI' }
  | { id: string; type: 'open-settings' }
  | { id: string; type: 'return-today' };

export type PostOnboardingTutorialState = {
  version: 2;
  status: TutorialStatus;
  currentStepId: TutorialStepId;
  stepStatusById: Record<TutorialStepId, TutorialStepStatus>;
  dailyDraft: TutorialTaskDraftState;
  oneTimeDraft: TutorialTaskDraftState;
  settingsDraft: TutorialSettingsDraftState;
  onboardingCompletedAtISO?: string;
  startedAtISO?: string;
  skippedAtISO?: string;
  completedAtISO?: string;
  updatedAtISO: string;
};

export type AnchorRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TutorialStepDefinition = {
  id: TutorialStepId;
  name: string;
  title: string;
  body: string;
  checklistLabel: string;
  anchorId: TutorialAnchorId;
  fallbackAnchorId?: TutorialAnchorId;
  required: boolean;
  surface: TutorialSurface;
  completionMode: 'auto' | 'got-it-only';
};

export type TutorialChecklistItem = {
  id: TutorialStepId;
  label: string;
  completed: boolean;
  required: boolean;
};

export type PostOnboardingTutorialContextValue = {
  isHydrated: boolean;
  isEligible: boolean;
  tutorialState: PostOnboardingTutorialState;
  visibleStep: TutorialStepDefinition | null;
  isInteractionLocked: boolean;
  activeAnchorId: TutorialAnchorId | null;
  activeAnchorRect: AnchorRect | null;
  canSkip: boolean;
  showChecklistCard: boolean;
  checklistItems: TutorialChecklistItem[];
  registerAnchor: (anchorId: TutorialAnchorId, node: View | null) => void;
  refreshAnchor: (anchorId?: TutorialAnchorId) => void;
  recordStepAction: (stepId: TutorialStepId, payload?: Record<string, unknown>) => void;
  advanceCurrentStepViaGotIt: () => void;
  getNavigationIntent: () => TutorialNavigationIntent | null;
  acknowledgeNavigationIntent: (intentId: string) => void;
  skipTutorial: () => void;
  resumeTutorial: () => void;
  finalizeTutorial: () => void;
};
