import type { TutorialAnchorId, TutorialStepDefinition } from './types';

export const TASK_EDITOR_MODAL_TUTORIAL_ANCHOR_IDS = [
  'modal-task-title-input',
  'modal-important-toggle',
  'modal-due-time-toggle',
  'modal-reminders-toggle',
  'modal-weekdays-selector',
  'modal-task-save-button',
] as const satisfies readonly TutorialAnchorId[];

export function isAnchorInList(
  anchorId: TutorialAnchorId | null | undefined,
  supportedAnchorIds: readonly TutorialAnchorId[]
): boolean {
  if (!anchorId) {
    return false;
  }
  return supportedAnchorIds.includes(anchorId);
}

export function isStepOwnedByAnchors(
  step: Pick<TutorialStepDefinition, 'anchorId' | 'fallbackAnchorId'> | null | undefined,
  supportedAnchorIds: readonly TutorialAnchorId[]
): boolean {
  if (!step) {
    return false;
  }
  return isAnchorInList(step.anchorId, supportedAnchorIds) || isAnchorInList(step.fallbackAnchorId, supportedAnchorIds);
}
