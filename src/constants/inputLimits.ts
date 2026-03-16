export const AUTH_EMAIL_MAX_LENGTH = 254;
export const AUTH_PASSWORD_MAX_LENGTH = 128;

export const TASK_TITLE_MAX_LENGTH = 50;
export const TASK_TITLE_MAX_WORDS = 9;
export const HIGHLIGHT_MAX_LENGTH = 50;
export const REFLECTION_NOTE_MAX_LENGTH = 280;

export const AI_MESSAGE_MAX_LENGTH = 1_200;
export const AI_CHAT_SEARCH_MAX_LENGTH = 160;
export const AI_REPORT_DETAILS_MAX_LENGTH = 500;

export const VOICE_COMMAND_MAX_LENGTH = 420;

export function truncateWords(value: string, maxWords: number): string {
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return '';
  }

  const words = normalized.split(' ');
  if (words.length <= maxWords) {
    return normalized;
  }

  return words.slice(0, maxWords).join(' ');
}

function truncateWordsPreservingWhitespace(value: string, maxWords: number): string {
  const tokens = value.match(/\S+|\s+/g);
  if (!tokens) {
    return '';
  }

  let wordCount = 0;
  let result = '';

  for (const token of tokens) {
    if (/\S/.test(token)) {
      if (wordCount >= maxWords) {
        break;
      }
      wordCount += 1;
    }

    result += token;
  }

  return result;
}

export function sanitizeTaskTitleDraftInput(value: string): string {
  return truncateWordsPreservingWhitespace(value.slice(0, TASK_TITLE_MAX_LENGTH), TASK_TITLE_MAX_WORDS);
}

export function sanitizeTaskTitleInput(value: string): string {
  return truncateWords(value, TASK_TITLE_MAX_WORDS).slice(0, TASK_TITLE_MAX_LENGTH);
}

export function sanitizeHighlightInput(value: string): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, HIGHLIGHT_MAX_LENGTH);
}
