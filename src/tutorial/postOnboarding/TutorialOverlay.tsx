import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ChevronDownIcon } from 'react-native-heroicons/outline';
import Svg, { Path } from 'react-native-svg';

import { buildShadowStyle, colorWithAlpha } from '../../theme/shadow';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../../theme/theme';
import { isStepOwnedByAnchors, TASK_EDITOR_MODAL_TUTORIAL_ANCHOR_IDS } from './modalSpotlightTargets';
import { buildMaskPath, clampNumber, toLocalRect, toSpotlightHole } from './spotlightGeometry';
import type { AnchorRect } from './types';
import { usePostOnboardingTutorial } from './usePostOnboardingTutorial';

const COACH_CARD_HEIGHT = 188;
const CARD_SPOTLIGHT_GAP = 12;
const MIN_EDGE_INSET = 24;

function isRectWithinBounds(rect: AnchorRect, boundsWidth: number, boundsHeight: number): boolean {
  return (
    rect.width > 1 &&
    rect.height > 1 &&
    rect.x < boundsWidth &&
    rect.y < boundsHeight &&
    rect.x + rect.width > 0 &&
    rect.y + rect.height > 0
  );
}

function getPrimaryLabel(stepId: string): string {
  if (stepId === 'finish') {
    return 'Finish';
  }
  return 'Got it';
}

function computeCardTop(
  overlayHeight: number,
  spotlightHole: { y: number; height: number } | null,
  cardHeight: number,
): number {
  const minTop = MIN_EDGE_INSET;
  const maxTop = Math.max(minTop, overlayHeight - cardHeight - MIN_EDGE_INSET);

  if (!spotlightHole) {
    // No spotlight: center the card vertically
    return clampNumber(Math.round((overlayHeight - cardHeight) / 2), minTop, maxTop);
  }

  const spotlightTop = spotlightHole.y;
  const spotlightBottom = spotlightHole.y + spotlightHole.height;

  // Space available above and below the spotlight
  const spaceAbove = spotlightTop - CARD_SPOTLIGHT_GAP;
  const spaceBelow = overlayHeight - spotlightBottom - CARD_SPOTLIGHT_GAP;

  if (spaceBelow >= cardHeight) {
    // Place below the spotlight, centered in the available space
    const belowCenter = spotlightBottom + CARD_SPOTLIGHT_GAP + (spaceBelow - cardHeight) / 2;
    return clampNumber(Math.round(belowCenter), minTop, maxTop);
  }

  if (spaceAbove >= cardHeight) {
    // Place above the spotlight, centered in the available space
    const aboveCenter = (spaceAbove - cardHeight) / 2;
    return clampNumber(Math.round(aboveCenter), minTop, maxTop);
  }

  // Neither side has enough room — pick the larger side
  if (spaceBelow >= spaceAbove) {
    return clampNumber(Math.round(spotlightBottom + CARD_SPOTLIGHT_GAP), minTop, maxTop);
  }
  return clampNumber(Math.round(spotlightTop - CARD_SPOTLIGHT_GAP - cardHeight), minTop, maxTop);
}

export function TutorialOverlay() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width, height } = useWindowDimensions();
  const overlayRef = useRef<View>(null);
  const arrowPulse = useRef(new Animated.Value(0)).current;
  const [overlaySize, setOverlaySize] = useState({ width: 0, height: 0 });
  const [overlayWindowRect, setOverlayWindowRect] = useState<AnchorRect | null>(null);
  const {
    visibleStep,
    activeAnchorRect,
    canSkip,
    tutorialState,
    skipTutorial,
    advanceCurrentStepViaGotIt,
    finalizeTutorial,
  } = usePostOnboardingTutorial();

  const measureOverlayRect = useCallback(() => {
    const overlayNode = overlayRef.current;
    if (!overlayNode) {
      return;
    }

    overlayNode.measureInWindow((x, y, measuredWidth, measuredHeight) => {
      if (measuredWidth <= 1 || measuredHeight <= 1) {
        return;
      }
      setOverlayWindowRect((previous) => {
        if (
          previous &&
          Math.abs(previous.x - x) < 1 &&
          Math.abs(previous.y - y) < 1 &&
          Math.abs(previous.width - measuredWidth) < 1 &&
          Math.abs(previous.height - measuredHeight) < 1
        ) {
          return previous;
        }
        return {
          x,
          y,
          width: measuredWidth,
          height: measuredHeight,
        };
      });
    });
  }, []);

  const isModalOwnedStep = Boolean(
    visibleStep && isStepOwnedByAnchors(visibleStep, TASK_EDITOR_MODAL_TUTORIAL_ANCHOR_IDS)
  );
  const shouldRenderOverlay = Boolean(visibleStep && !isModalOwnedStep);
  const overlayWidth = overlaySize.width > 0 ? overlaySize.width : width;
  const overlayHeight = overlaySize.height > 0 ? overlaySize.height : height;
  const localActiveAnchorRect =
    shouldRenderOverlay && activeAnchorRect && overlayWindowRect ? toLocalRect(activeAnchorRect, overlayWindowRect) : null;
  const visibleActiveAnchorRect =
    localActiveAnchorRect && isRectWithinBounds(localActiveAnchorRect, overlayWidth, overlayHeight)
      ? localActiveAnchorRect
      : null;
  const freshSpotlightHole =
    visibleActiveAnchorRect
      ? toSpotlightHole(visibleActiveAnchorRect, {
          boundsWidth: overlayWidth,
          boundsHeight: overlayHeight,
          padding: 10,
          radius: 16,
        })
      : null;
  const spotlightHole = shouldRenderOverlay ? freshSpotlightHole : null;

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

  useEffect(() => {
    if (!shouldRenderOverlay) {
      return;
    }
    requestAnimationFrame(() => {
      measureOverlayRect();
    });
  }, [measureOverlayRect, shouldRenderOverlay, overlayWidth, overlayHeight]);

  // Dismiss keyboard when tutorial overlay appears so it doesn't cover UI
  useEffect(() => {
    if (shouldRenderOverlay && visibleStep) {
      Keyboard.dismiss();
    }
  }, [shouldRenderOverlay, visibleStep]);

  if (!visibleStep || !shouldRenderOverlay) {
    return null;
  }

  const cardHeight = COACH_CARD_HEIGHT;
  const cardWidth = Math.min(overlayWidth - spacing.md * 2, 380);
  const cardLeft = clampNumber(
    (overlayWidth - cardWidth) / 2,
    MIN_EDGE_INSET,
    Math.max(MIN_EDGE_INSET, overlayWidth - cardWidth - MIN_EDGE_INSET)
  );
  const resolvedCardTop = computeCardTop(overlayHeight, spotlightHole, cardHeight);

  const arrowLeft = spotlightHole
    ? clampNumber(spotlightHole.x + spotlightHole.width / 2 - 17, 8, Math.max(8, overlayWidth - 42))
    : 8;
  const { arrowTop, arrowPointsDown } = (() => {
    if (!spotlightHole) {
      return { arrowTop: 8, arrowPointsDown: true };
    }

    const minArrowTop = 8;
    const maxArrowTop = Math.max(8, overlayHeight - 42);
    const topCandidate = clampNumber(spotlightHole.y - 42, minArrowTop, maxArrowTop);
    const bottomCandidate = clampNumber(spotlightHole.y + spotlightHole.height + 4, minArrowTop, maxArrowTop);
    const cardBottom = resolvedCardTop + cardHeight;
    const overlapsCard = (candidateTop: number) => {
      const candidateBottom = candidateTop + 34;
      return candidateBottom > resolvedCardTop - 4 && candidateTop < cardBottom + 4;
    };

    const preferTop = resolvedCardTop < spotlightHole.y;
    const preferredTop = preferTop ? topCandidate : bottomCandidate;
    const alternateTop = preferTop ? bottomCandidate : topCandidate;
    let useTopPlacement = preferTop;
    let resolvedArrowTop = preferredTop;

    if (overlapsCard(resolvedArrowTop) && !overlapsCard(alternateTop)) {
      useTopPlacement = !preferTop;
      resolvedArrowTop = alternateTop;
    } else if (overlapsCard(resolvedArrowTop) && overlapsCard(alternateTop)) {
      const cardCenter = resolvedCardTop + cardHeight / 2;
      const preferredDistance = Math.abs(resolvedArrowTop + 17 - cardCenter);
      const alternateDistance = Math.abs(alternateTop + 17 - cardCenter);
      if (alternateDistance > preferredDistance) {
        useTopPlacement = !preferTop;
        resolvedArrowTop = alternateTop;
      }
    }

    return {
      arrowTop: resolvedArrowTop,
      arrowPointsDown: useTopPlacement,
    };
  })();
  const arrowTranslateY = arrowPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [-3, 3],
  });

  const showSkip = canSkip && tutorialState.status === 'in-progress';
  const primaryLabel = getPrimaryLabel(visibleStep.id);

  const onPrimaryPress = () => {
    if (visibleStep.id === 'finish') {
      finalizeTutorial();
      return;
    }

    advanceCurrentStepViaGotIt();
  };

  const swallowPress = () => undefined;

  return (
    <View
      ref={overlayRef}
      collapsable={false}
      style={styles.root}
      onLayout={(event) => {
        const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
        setOverlaySize((previous) => {
          if (Math.abs(previous.width - nextWidth) < 1 && Math.abs(previous.height - nextHeight) < 1) {
            return previous;
          }
          return { width: nextWidth, height: nextHeight };
        });
        requestAnimationFrame(() => {
          measureOverlayRect();
        });
      }}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width={overlayWidth} height={overlayHeight}>
          <Path
            fill={colors.overlay}
            fillRule="evenodd"
            d={
              spotlightHole
                ? buildMaskPath(overlayWidth, overlayHeight, spotlightHole)
                : `M0 0 H${overlayWidth} V${overlayHeight} H0 Z`
            }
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
                  transform: [
                    { translateY: arrowTranslateY },
                    { rotate: arrowPointsDown ? '0deg' : '180deg' },
                  ],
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
            style={[styles.blocker, { top: 0, left: 0, width: overlayWidth, height: Math.max(0, spotlightHole.y) }]}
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
                width: Math.max(0, overlayWidth - (spotlightHole.x + spotlightHole.width)),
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
                width: overlayWidth,
                height: Math.max(0, overlayHeight - (spotlightHole.y + spotlightHole.height)),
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
        style={[
          styles.coachCard,
          {
            top: resolvedCardTop,
            left: cardLeft,
            width: cardWidth,
            height: cardHeight,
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
