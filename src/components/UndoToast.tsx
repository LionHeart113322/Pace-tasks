import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { buildShadowStyle } from '../theme/shadow';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';

type UndoToastProps = {
  visible: boolean;
  timerKey: number;
  label: string;
  fontFamily: string;
  durationMs?: number;
  onUndo: () => void;
  onExpire: () => void;
};

const RING_RADIUS = 27;
const RING_STROKE_WIDTH = 3;
const RING_SIZE = (RING_RADIUS + RING_STROKE_WIDTH) * 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function UndoToast({
  visible,
  timerKey,
  label,
  fontFamily,
  durationMs = 10_000,
  onUndo,
  onExpire,
}: UndoToastProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [progress, setProgress] = useState(1);
  const [secondsLeft, setSecondsLeft] = useState(Math.ceil(durationMs / 1000));

  useEffect(() => {
    if (!visible) {
      setProgress(1);
      setSecondsLeft(Math.ceil(durationMs / 1000));
      return;
    }

    const startAtMs = Date.now();
    let hasExpired = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      const elapsed = Date.now() - startAtMs;
      const remainingMs = Math.max(0, durationMs - elapsed);
      setProgress(remainingMs / durationMs);
      setSecondsLeft(Math.max(0, Math.ceil(remainingMs / 1000)));

      if (remainingMs <= 0 && !hasExpired) {
        hasExpired = true;
        if (timer) {
          clearInterval(timer);
        }
        onExpire();
      }
    };

    tick();
    timer = setInterval(tick, 50);
    return () => {
      if (timer) {
        clearInterval(timer);
      }
    };
  }, [durationMs, onExpire, timerKey, visible]);

  if (!visible) {
    return null;
  }

  return (
    <View style={[styles.wrap, styles.wrapPointerEvents]}>
      <View style={styles.toast}>
        <View style={styles.ringWrap}>
          <Svg height={RING_SIZE} style={styles.ringSvg} width={RING_SIZE}>
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              fill="none"
              r={RING_RADIUS}
              stroke={colors.border}
              strokeWidth={RING_STROKE_WIDTH}
            />
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              fill="none"
              r={RING_RADIUS}
              stroke={colors.accent}
              strokeDasharray={`${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
              strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
              strokeLinecap="round"
              strokeWidth={RING_STROKE_WIDTH}
              transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
            />
          </Svg>
          <Pressable onPress={onUndo} style={styles.undoButton}>
            <Text style={[styles.undoButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
              Undo
            </Text>
          </Pressable>
        </View>
        <Text style={[styles.label, { fontFamily }]}>{label}</Text>
        <Text style={[styles.seconds, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>{secondsLeft}s</Text>
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: spacing.lg,
      alignItems: 'center',
      zIndex: 50,
    },
    wrapPointerEvents: {
      pointerEvents: 'box-none',
    },
    toast: {
      borderRadius: radii.card,
      borderWidth: 1.2,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      alignItems: 'center',
      minWidth: 210,
      ...buildShadowStyle({
        color: colors.shadow,
        offsetY: 6,
        blurRadius: 14,
        opacity: 0.2,
      }),
      elevation: 8,
    },
    ringWrap: {
      width: 56,
      height: 56,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ringSvg: {
      position: 'absolute',
    },
    undoButton: {
      minWidth: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceSoft,
    },
    undoButtonText: {
      color: colors.textPrimary,
      fontSize: 13,
    },
    label: {
      marginTop: spacing.xs,
      color: colors.textSecondary,
      fontSize: 13,
      textAlign: 'center',
    },
    seconds: {
      marginTop: 2,
      color: colors.textPrimary,
      fontSize: 13,
      textAlign: 'center',
    },
  });
}
