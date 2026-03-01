import { useContext } from 'react';

import { PostOnboardingTutorialContext } from './TutorialProvider';
import type { PostOnboardingTutorialContextValue } from './types';

export function usePostOnboardingTutorial(): PostOnboardingTutorialContextValue {
  const context = useContext(PostOnboardingTutorialContext);
  if (!context) {
    throw new Error('usePostOnboardingTutorial must be used within TutorialProvider');
  }
  return context;
}
