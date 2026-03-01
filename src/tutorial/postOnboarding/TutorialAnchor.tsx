import React, { useCallback, useContext } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';

import { PostOnboardingTutorialContext } from './TutorialProvider';
import type { TutorialAnchorId } from './types';

type TutorialAnchorProps = {
  id: TutorialAnchorId;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function TutorialAnchor({ id, children, style }: TutorialAnchorProps) {
  const tutorialContext = useContext(PostOnboardingTutorialContext);

  if (!tutorialContext) {
    return (
      <View style={style}>
        {children}
      </View>
    );
  }

  const { registerAnchor, refreshAnchor } = tutorialContext;

  const setRef = useCallback(
    (node: View | null) => {
      registerAnchor(id, node);
    },
    [id, registerAnchor]
  );

  const onLayout = useCallback(() => {
    refreshAnchor(id);
  }, [id, refreshAnchor]);

  return (
    <View ref={setRef} collapsable={false} onLayout={onLayout} style={style}>
      {children}
    </View>
  );
}
