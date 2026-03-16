import type { TutorialStepDefinition, TutorialStepId } from './types';

export const POST_ONBOARDING_TUTORIAL_RELEASE_ISO = '2026-02-24T00:00:00.000Z';

export const POST_ONBOARDING_TUTORIAL_STEPS: readonly TutorialStepDefinition[] = [
  {
    id: 'daily_add_task',
    name: 'Daily Task',
    title: 'Add a daily task',
    body: 'Tap Add so we can create your first daily task.',
    checklistLabel: 'Open daily task modal',
    anchorId: 'today-add-daily',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'daily_name_task',
    name: 'Daily Task',
    title: 'Name your task',
    body: 'Give the task a clear name so it is easy to spot later.',
    checklistLabel: 'Name daily task',
    anchorId: 'modal-task-title-input',
    fallbackAnchorId: 'today-add-daily',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'daily_due_time_intro',
    name: 'Reminders',
    title: 'Set a due time',
    body: 'Turn on Due time first. Reminders use this time.',
    checklistLabel: 'Enable due time',
    anchorId: 'modal-due-time-toggle',
    fallbackAnchorId: 'modal-task-title-input',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'daily_reminders_intro',
    name: 'Reminders',
    title: 'Choose reminders',
    body: 'Turn reminders on. You can customize when they fire.',
    checklistLabel: 'Enable reminders',
    anchorId: 'modal-reminders-toggle',
    fallbackAnchorId: 'modal-due-time-toggle',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'daily_weekdays',
    name: 'Daily Scheduling',
    title: 'Pick weekdays',
    body: 'Daily tasks can run only on specific days.',
    checklistLabel: 'Set weekdays',
    anchorId: 'modal-weekdays-selector',
    fallbackAnchorId: 'modal-reminders-toggle',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'daily_save_task',
    name: 'Daily Task',
    title: 'Save this daily task',
    body: 'Save to add your task.',
    checklistLabel: 'Save daily task',
    anchorId: 'modal-task-save-button',
    fallbackAnchorId: 'modal-weekdays-selector',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'voice_add_task',
    name: 'Voice Tasks',
    title: 'Add tasks with your voice',
    body: 'Open voice capture to add tasks automatically.',
    checklistLabel: 'Open voice task assistant',
    anchorId: 'today-voice-fab',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'one_time_behavior',
    name: 'One-Time Tasks',
    title: 'Important vs non-important',
    body: 'Non-important one-time tasks are removed after completion. Important ones are kept in history.',
    checklistLabel: 'Understand one-time behavior',
    required: true,
    surface: 'today',
    completionMode: 'got-it-only',
  },
  {
    id: 'need_help',
    name: 'Need Help',
    title: 'Use Need help',
    body: 'Tap Need help when you are stuck.',
    checklistLabel: 'Open Need help',
    anchorId: 'today-need-help',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'daily_highlights_today',
    name: 'Daily Highlights',
    title: 'Log daily highlights',
    body: 'Tap your daily highlight card to capture the day.',
    checklistLabel: 'Open daily highlight',
    anchorId: 'today-daily-highlight-card',
    required: true,
    surface: 'today',
    completionMode: 'auto',
  },
  {
    id: 'daily_highlights_history',
    name: 'Daily Highlights',
    title: 'See highlights in History',
    body: 'History shows your highlights trend over time.',
    checklistLabel: 'Open highlights in History',
    anchorId: 'history-highlights-section',
    required: true,
    surface: 'history',
    completionMode: 'auto',
  },
  {
    id: 'finish',
    name: 'Finish',
    title: 'Tutorial complete',
    body: 'Tap Finish to return to Today.',
    checklistLabel: 'Finish tutorial',
    required: true,
    surface: 'history',
    completionMode: 'got-it-only',
  },
] as const;

export function getStepById(stepId: TutorialStepId): TutorialStepDefinition {
  const step = POST_ONBOARDING_TUTORIAL_STEPS.find((candidate) => candidate.id === stepId);
  if (!step) {
    return POST_ONBOARDING_TUTORIAL_STEPS[0];
  }
  return step;
}

export function getStepIndex(stepId: TutorialStepId): number {
  const index = POST_ONBOARDING_TUTORIAL_STEPS.findIndex((step) => step.id === stepId);
  return index < 0 ? 0 : index;
}

export function getNextStepId(stepId: TutorialStepId): TutorialStepId | null {
  const index = getStepIndex(stepId);
  if (index >= POST_ONBOARDING_TUTORIAL_STEPS.length - 1) {
    return null;
  }
  return POST_ONBOARDING_TUTORIAL_STEPS[index + 1].id;
}
