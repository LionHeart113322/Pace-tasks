import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronDownIcon } from 'react-native-heroicons/outline';
import Svg, { Path } from 'react-native-svg';

import { buildShadowStyle, colorWithAlpha } from '../../theme/shadow';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../../theme/theme';
import { isAnchorInList, isStepOwnedByAnchors } from './modalSpotlightTargets';
import { buildMaskPath, clampNumber, toLocalRect, toSpotlightHole } from './spotlightGeometry';
import type { AnchorRect, TutorialAnchorId } from './types';
import { usePostOnboardingTutorial } from './usePostOnboardingTutorial';

type TutorialModalOverlayProps = {
  visible: boolean;
  containerRect: AnchorRect | null;
  supportedAnchorIds: readonly TutorialAnchorId[];
};

type OverlaySize = {
  width: number;
  height: number;
};

const MODAL_COACH_CARD_HEIGHT = 188;
const CARD_SPOTLIGHT_GAP = 12;
const MIN_EDGE_INSET = 16;

function getPrimaryLabel(stepId: string): string {
  if (stepId === 'finish') {
    return 'Finish';
  }
  return 'Got it';
}

function computeModalCardTop(
  overlayHeight: number,
  spotlightHole: { y: number; height: number } | null,
  cardHeight: number,
  keyboardHeight: number,
): number {
  const minTop = MIN_EDGE_INSET;
  const usableHeight = keyboardHeight > 0 ? overlayHeight - keyboardHeight : overlayHeight;
  const maxTop = Math.max(minTop, usableHeight - cardHeight - MIN_EDGE_INSET);

  if (!spotlightHole) {
    return clampNumber(Math.round((usableHeight - cardHeight) / 2), minTop, maxTop);
  }

  const spotlightTop = spotlightHole.y;
  const spotlightBottom = spotlightHole.y + spotlightHole.height;

  const spaceAbove = spotlightTop - CARD_SPOTLIGHT_GAP;
  const spaceBelow = usableHeight - spotlightBottom - CARD_SPOTLIGHT_GAP;

  if (spaceAbove >= cardHeight && spaceAbove >= spaceBelow) {
    const aboveCenter = (spaceAbove - cardHeight) / 2;
    return clampNumber(Math.round(aboveCenter), minTop, maxTop);
  }

  if (spaceBelow >= cardHeight) {
    const belowCenter = spotlightBottom + CARD_SPOTLIGHT_GAP + (spaceBelow - cardHeight) / 2;
    return clampNumber(Math.round(belowCenter), minTop, maxTop);
  }

  // Neither side has enough room — pick the larger side
  if (spaceAbove >= spaceBelow) {
    return clampNumber(Math.round(spotlightTop - CARD_SPOTLIGHT_GAP - cardHeight), minTop, maxTop);
  }
  return clampNumber(Math.round(spotlightBottom + CARD_SPOTLIGHT_GAP), minTop, maxTop);
}

export function TutorialModalOverlay({ visible, containerRect, supportedAnchorIds }: TutorialModalOverlayProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const overlayRef = useRef<View>(null);
  const arrowPulse = useRef(new Animated.Value(0)).current;
  const [overlaySize, setOverlaySize] = useState<OverlaySize>({ width: 0, height: 0 });
  const [overlayWindowRect, setOverlayWindowRect] = useState<AnchorRect | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const {
    visibleStep,
    activeAnchorId,
    activeAnchorRect,
    canSkip,
    tutorialState,
    skipTutorial,
    advanceCurrentStepViaGotIt,
    finalizeTutorial,
  } = usePostOnboardingTutorial();

  // Track keyboard height so we can avoid placing the card behind it
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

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

  const ownsCurrentStep = Boolean(visible && visibleStep && isStepOwnedByAnchors(visibleStep, supportedAnchorIds));
  const overlayWidth = overlaySize.width;
  const overlayHeight = overlaySize.height;
  const hasSupportedActiveAnchor = isAnchorInList(activeAnchorId, supportedAnchorIds);
  const localActiveAnchorRect =
    ownsCurrentStep && activeAnchorRect && overlayWindowRect ? toLocalRect(activeAnchorRect, overlayWindowRect) : null;

  const spotlightHole =
    localActiveAnchorRect && hasSupportedActiveAnchor && overlayWidth > 0 && overlayHeight > 0
      ? toSpotlightHole(localActiveAnchorRect, {
          boundsWidth: overlayWidth,
          boundsHeight: overlayHeight,
          padding: 10,
          radius: 16,
        })
      : null;

  useEffect(() => {
    if (!ownsCurrentStep || !visibleStep) {
      return;
    }

    void AccessibilityInfo.announceForAccessibility(`${visibleStep.title}. ${visibleStep.body}`);
  }, [ownsCurrentStep, visibleStep]);

  useEffect(() => {
    if (!ownsCurrentStep || !visibleStep || !spotlightHole) {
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
  }, [arrowPulse, ownsCurrentStep, spotlightHole, visibleStep]);

  useEffect(() => {
    if (!ownsCurrentStep) {
      return;
    }
    requestAnimationFrame(() => {
      measureOverlayRect();
    });
  }, [measureOverlayRect, ownsCurrentStep, overlayWidth, overlayHeight]);

  if (!ownsCurrentStep || !visibleStep) {
    return null;
  }

  const cardWidth =
    overlayWidth > 0 ? Math.min(340, Math.max(180, overlayWidth - spacing.md * 2)) : 320;
  const cardLeft =
    overlayWidth > 0
      ? clampNumber(
          (overlayWidth - cardWidth) / 2,
          MIN_EDGE_INSET,
          Math.max(MIN_EDGE_INSET, overlayWidth - cardWidth - MIN_EDGE_INSET)
        )
      : MIN_EDGE_INSET;
  const cardHeight = MODAL_COACH_CARD_HEIGHT;
  const cardTop = computeModalCardTop(overlayHeight, spotlightHole, cardHeight, keyboardHeight);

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
    const cardBottom = cardTop + cardHeight;
    const overlapsCard = (candidateTop: number) => {
      const candidateBottom = candidateTop + 34;
      return candidateBottom > cardTop - 4 && candidateTop < cardBottom + 4;
    };

    const preferTop = cardTop < spotlightHole.y;
    const preferredTop = preferTop ? topCandidate : bottomCandidate;
    const alternateTop = preferTop ? bottomCandidate : topCandidate;
    let useTopPlacement = preferTop;
    let resolvedArrowTop = preferredTop;

    if (overlapsCard(resolvedArrowTop) && !overlapsCard(alternateTop)) {
      useTopPlacement = !preferTop;
      resolvedArrowTop = alternateTop;
    } else if (overlapsCard(resolvedArrowTop) && overlapsCard(alternateTop)) {
      const cardCenter = cardTop + cardHeight / 2;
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
        const { width, height } = event.nativeEvent.layout;
        setOverlaySize((previous) => {
          if (Math.abs(previous.width - width) < 1 && Math.abs(previous.height - height) < 1) {
            return previous;
          }
          return { width, height };
        });
        requestAnimationFrame(() => {
          measureOverlayRect();
        });
      }}
    >
      <View style={StyleSheet.absoluteFill}>
        {spotlightHole && overlayWidth > 0 && overlayHeight > 0 ? (
          <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width={overlayWidth} height={overlayHeight}>
            <Path
              fill={colors.overlay}
              fillRule="evenodd"
              d={buildMaskPath(overlayWidth, overlayHeight, spotlightHole)}
            />
          </Svg>
        ) : (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />
        )}

        {spotlightHole ? (
          <>
            <View
              pointerEvents="none"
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

      {spotlightHole && overlayWidth > 0 && overlayHeight > 0 ? (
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
            top: cardTop,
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
        <Text style={[styles.body, { color: colors.textSecondary, fontFamily: 'Nunito_500Medium' }]}>
          {visibleStep.body}
        </Text>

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
            <Text
              style={[
                styles.primaryButtonText,
                { color: colors.textOnAccent, fontFamily: fontWeightFamily('Nunito_500Medium', 'semiBold') },
              ]}
            >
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
