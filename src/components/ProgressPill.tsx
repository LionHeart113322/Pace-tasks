import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fontWeightFamily, radii, spacing } from '../theme/theme';

type ProgressPillProps = {
  completed: number;
  total: number;
  fontFamily: string;
};

export function ProgressPill({ completed, total, fontFamily }: ProgressPillProps) {
  return (
    <View style={styles.container}>
      <Text style={[styles.text, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
        {completed}/{total}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'flex-start',
    backgroundColor: colors.accentSoft,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  text: {
    color: colors.accent,
    fontSize: 14,
  },
});
