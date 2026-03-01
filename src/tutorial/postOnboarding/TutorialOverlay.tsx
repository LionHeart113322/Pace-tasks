import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ChevronDownIcon } from 'react-native-heroicons/outline';
import Svg, { Path } from 'react-native-svg';

import { buildShadowStyle, colorWithAlpha } from '../../theme/shadow';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../../theme/theme';
import { isStepOwnedByAnchors, TASK_EDITOR_MODAL_TUTORIAL_ANCHOR_IDS } from './modalSpotlightTargets';
import { buildMaskPath, clampNumber, toSpotlightHole } from './spotlightGeometry';
import { usePostOnboardingTutorial } from './usePostOnboardingTutorial';

function getPrimaryLabel(stepId: string): string {
  if (stepId === 'finish') {
    return 'Finish';
  }
  return 'Got it';
}

export function TutorialOverlay() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width, height } = useWindowDimensions();
  const arrowPulse = useRef(new Animated.Value(0)).current;
  const [cardHeight, setCardHeight] = useState(172);
  const {
    visibleStep,
    activeAnchorRect,
    canSkip,
    tutorialState,
    skipTutorial,
    advanceCurrentStepViaGotIt,
    finalizeTutorial,
  } = usePostOnboardingTutorial();
  const isModalOwnedStep = Boolean(
    visibleStep && isStepOwnedByAnchors(visibleStep, TASK_EDITOR_MODAL_TUTORIAL_ANCHOR_IDS)
  );
  const shouldRenderOverlay = Boolean(visibleStep && !isModalOwnedStep);
  const spotlightHole =
    shouldRenderOverlay && activeAnchorRect
      ? toSpotlightHole(activeAnchorRect, {
          boundsWidth: width,
          boundsHeight: height,
          padding: 10,
          radius: 16,
        })
      : null;

  useEffect(() => {
    if (!shouldRenderOverlay || !visibleStep) {
      return;
    }

    void AccessibilityInfo.announceForAccessibility(`${visibleStep.title}. ${visibleStep.body}`);
  }, [shouldRenderOverlay, visibleStep]);

  useEffect(() => {
    if (!shouldRenderOverlay || !visibleStep || !spotlightHole) {
      return;
    }

    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(arrowPulse, {
          toValue: 1,
          duration: 1200,
          useNativeDriver: true,
        }),
        Animated.timing(arrowPulse, {
          toValue: 0,
          duration: 1200,
          useNativeDriver: true,
        }),
      ])
    );

    animation.start();
    return () => {
      animation.stop();
      arrowPulse.setValue(0);
    };
  }, [arrowPulse, shouldRenderOverlay, spotlightHole, visibleStep]);

  if (!visibleStep || !shouldRenderOverlay) {
    return null;
  }

  const safeInset = spacing.sm;
  const cardWidth = Math.min(width - spacing.md * 2, 380);
  const cardMinTop = safeInset;
  const cardMaxTop = Math.max(cardMinTop, height - cardHeight - safeInset);
  const cardTop = (() => {
    if (!spotlightHole) {
      return clampNumber(height - cardHeight - spacing.lg, cardMinTop, cardMaxTop);
    }

    const belowTop = spotlightHole.y + spotlightHole.height + 14;
    const aboveTop = spotlightHole.y - cardHeight - 14;
    const belowSpace = height - belowTop - safeInset;
    const aboveSpace = spotlightHole.y - safeInset - 14;
    const preferBelow = belowSpace >= cardHeight || belowSpace >= aboveSpace;
    return clampNumber(preferBelow ? belowTop : aboveTop, cardMinTop, cardMaxTop);
  })();
  const arrowLeft = spotlightHole
    ? clampNumber(spotlightHole.x + spotlightHole.width / 2 - 17, 8, Math.max(8, width - 42))
    : 8;
  const arrowTop = spotlightHole ? clampNumber(spotlightHole.y - 42, 8, Math.max(8, height - 42)) : 8;
  const arrowTranslateY = arrowPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [-3, 3],
  });

  const showSkip = canSkip && tutorialState.status === 'in-progress';
  const primaryLabel = getPrimaryLabel(visibleStep.id);
  const prefersTopCardPlacement = visibleStep.id === 'voice_add_task';

  const onPrimaryPress = () => {
    if (visibleStep.id === 'finish') {
      finalizeTutorial();
      return;
    }

    advanceCurrentStepViaGotIt();
  };

  const swallowPress = () => undefined;

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width={width} height={height}>
          <Path
            fill={colors.overlay}
            fillRule="evenodd"
            d={spotlightHole ? buildMaskPath(width, height, spotlightHole) : `M0 0 H${width} V${height} H0 Z`}
          />
        </Svg>
        {spotlightHole ? (
          <>
            <View
              style={[
                styles.focusRing,
                {
                  top: spotlightHole.y,
                  left: spotlightHole.x,
                  width: spotlightHole.width,
                  height: spotlightHole.height,
                  borderColor: colorWithAlpha('#FFFFFF', 0.96),
                  backgroundColor: colorWithAlpha('#FFFFFF', 0.08),
                  ...buildShadowStyle({
                    color: '#FFFFFF',
                    offsetY: 0,
                    blurRadius: 16,
                    opacity: 0.48,
                  }),
                },
              ]}
              pointerEvents="none"
            />
            <Animated.View
              pointerEvents="none"
              style={[
                styles.arrowWrap,
                {
                  left: arrowLeft,
                  top: arrowTop,
                  borderColor: colorWithAlpha('#FFFFFF', 0.9),
                  backgroundColor: colorWithAlpha(colors.surface, 0.92),
                  ...buildShadowStyle({
                    color: '#FFFFFF',
                    offsetY: 0,
                    blurRadius: 12,
                    opacity: 0.36,
                  }),
                  transform: [{ translateY: arrowTranslateY }],
                },
              ]}
            >
              <ChevronDownIcon color={colors.accent} size={20} strokeWidth={2.6} />
            </Animated.View>
          </>
        ) : null}
      </View>

      {spotlightHole ? (
        <>
          <Pressable
            style={[styles.blocker, { top: 0, left: 0, width, height: Math.max(0, spotlightHole.y) }]}
            onPress={swallowPress}
          />
          <Pressable
            style={[
              styles.blocker,
              {
                top: spotlightHole.y,
                left: 0,
                width: Math.max(0, spotlightHole.x),
                height: spotlightHole.height,
              },
            ]}
            onPress={swallowPress}
          />
          <Pressable
            style={[
              styles.blocker,
              {
                top: spotlightHole.y,
                left: spotlightHole.x + spotlightHole.width,
                width: Math.max(0, width - (spotlightHole.x + spotlightHole.width)),
                height: spotlightHole.height,
              },
            ]}
            onPress={swallowPress}
          />
          <Pressable
            style={[
              styles.blocker,
              {
                top: spotlightHole.y + spotlightHole.height,
                left: 0,
                width,
                height: Math.max(0, height - (spotlightHole.y + spotlightHole.height)),
              },
            ]}
            onPress={swallowPress}
          />
        </>
      ) : (
        <Pressable style={StyleSheet.absoluteFill} onPress={swallowPress} />
      )}

      <View
        accessibilityRole="summary"
        accessible
        onLayout={(event) => {
          const nextHeight = event.nativeEvent.layout.height;
          setCardHeight((previous) => (Math.abs(previous - nextHeight) < 1 ? previous : nextHeight));
        }}
        style={[
          styles.coachCard,
          {
            top: (() => {
              if (!prefersTopCardPlacement) {
                return cardTop;
              }
              if (spotlightHole) {
                const aboveTop = spotlightHole.y - cardHeight - 28;
                if (aboveTop >= cardMinTop) {
                  return clampNumber(aboveTop, cardMinTop, cardMaxTop);
                }
              }
              return clampNumber(cardMinTop + spacing.xs, cardMinTop, cardMaxTop);
            })(),
            width: cardWidth,
            borderColor: colors.border,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <Text style={[styles.stepName, { color: colors.textSecondary, fontFamily: 'Nunito_500Medium' }]}>
          {visibleStep.name}
        </Text>
        <Text style={[styles.title, { color: colors.textPrimary, fontFamily: 'Nunito_700Bold' }]}>
          {visibleStep.title}
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary, fontFamily: 'Nunito_500Medium' }]}>{visibleStep.body}</Text>

        <View style={styles.actionsRow}>
          {showSkip ? (
            <Pressable
              onPress={skipTutorial}
              style={[styles.secondaryButton, { borderColor: colors.border, backgroundColor: colors.surfaceSoft }]}
              accessibilityRole="button"
            >
              <Text style={[styles.secondaryButtonText, { color: colors.textPrimary, fontFamily: 'Nunito_600SemiBold' }]}>
                Skip
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={onPrimaryPress}
            style={[styles.primaryButton, { backgroundColor: colors.accent }]}
            accessibilityRole="button"
          >
            <Text style={[styles.primaryButtonText, { color: colors.textOnAccent, fontFamily: fontWeightFamily('Nunito_500Medium', 'semiBold') }]}>
              {primaryLabel}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 10000,
      elevation: 10000,
    },
    blocker: {
      position: 'absolute',
    },
    focusRing: {
      position: 'absolute',
      borderWidth: 2.4,
      borderRadius: 16,
    },
    arrowWrap: {
      position: 'absolute',
      width: 34,
      height: 34,
      borderRadius: 17,
      borderWidth: 1.2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    coachCard: {
      position: 'absolute',
      alignSelf: 'center',
      borderRadius: radii.card,
      borderWidth: 1,
      padding: spacing.md,
      minHeight: 140,
    },
    stepName: {
      fontSize: 12,
      lineHeight: 16,
      textTransform: 'uppercase',
      letterSpacing: 0.3,
    },
    title: {
      marginTop: 4,
      fontSize: 18,
      lineHeight: 24,
    },
    body: {
      marginTop: 6,
      fontSize: 14,
      lineHeight: 20,
    },
    actionsRow: {
      marginTop: spacing.md,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      minHeight: 44,
      alignItems: 'center',
    },
    secondaryButton: {
      minHeight: 44,
      minWidth: 74,
      borderRadius: radii.input,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
    },
    secondaryButtonText: {
      fontSize: 14,
      lineHeight: 18,
    },
    primaryButton: {
      minHeight: 44,
      minWidth: 96,
      borderRadius: radii.input,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
    },
    primaryButtonText: {
      fontSize: 14,
      lineHeight: 18,
    },
  });
}
