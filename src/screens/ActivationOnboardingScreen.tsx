import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ImageSourcePropType,
} from 'react-native';

import { trackEvent } from '../services/analytics';
import { TASK_TITLE_MAX_LENGTH, sanitizeTaskTitleDraftInput } from '../constants/inputLimits';
import {
  type BlockerType,
  type NudgeWindow,
  type OnboardingState,
  type PersonalizationAnswers,
  type PrimaryGoal,
  type ReminderPace,
} from '../services/onboardingState';
import { useAppStore } from '../store/AppStore';
import type { CheckinTime } from '../types/models';
import { fontWeightFamily, radii, spacing } from '../theme/theme';
import { toDateISO } from '../utils/date';

type ActivationOnboardingScreenProps = {
  onboardingState: OnboardingState;
  onComplete: (answers?: PersonalizationAnswers) => Promise<void>;
};

type DuePreset = 'in-1-hour' | 'tonight' | 'tomorrow-morning';

type Slide = {
  id: 'welcome' | 'first-task' | 'reminders' | 'ai' | 'done';
  title: string;
  subtitle: string;
  illustration: ImageSourcePropType;
};

const PRIMARY = '#2A7F69';
const PRIMARY_SOFT = '#E8F3EF';
const PRIMARY_SOFTER = '#F2F8F5';
const PRIMARY_DARK = '#194B3D';
const TEXT_PRIMARY = '#1C2824';
const TEXT_SECONDARY = '#5B6E68';
const BORDER = '#CFE1DA';
const ONBOARDING_CARD_MIN_HEIGHT = 560;
const ONBOARDING_CARD_MAX_HEIGHT = 690;
const ONBOARDING_CARD_VERTICAL_BUFFER = spacing.lg * 2;

const BASE_REMINDER_COUNT = 6;
const BASE_REMINDER_INTERVAL_MINUTES = 10;

const SLIDES: Slide[] = [
  {
    id: 'welcome',
    title: 'Stay consistent without overthinking',
    subtitle: 'You will set one task, one due time, and one reminder flow in under a minute.',
    illustration: require('../../add task.png'),
  },
  {
    id: 'first-task',
    title: 'Write your first task',
    subtitle: 'Type one or choose a quick starter below.',
    illustration: require('../../track goals image.png'),
  },
  {
    id: 'reminders',
    title: 'Customize when and how you want to receive reminders',
    subtitle: '',
    illustration: require('../../reminder.png'),
  },
  {
    id: 'ai',
    title: 'Get unstuck with tiny next steps',
    subtitle: 'When a task feels heavy, AI can suggest the easiest next action.',
    illustration: require('../../ask ai image.png'),
  },
  {
    id: 'done',
    title: 'You are ready',
    subtitle: 'Your first task is queued.',
    illustration: require('../../task completed.png'),
  },
];

const QUICK_TASK_OPTIONS = ['go to the store', 'write my homework', 'reply to emails'] as const;

type OnboardingLayoutProps = {
  styles: ReturnType<typeof createStyles>;
  slide: Slide;
  activeIndex: number;
  cardHeight: number;
  fontFamily: string;
  titleFontFamily: string;
  actionFontFamily: string;
  isCompleting: boolean;
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
  bodyScrollable?: boolean;
  children?: ReactNode;
};

function OnboardingLayout({
  styles,
  slide,
  activeIndex,
  cardHeight,
  fontFamily,
  titleFontFamily,
  actionFontFamily,
  isCompleting,
  onSkip,
  onBack,
  onNext,
  bodyScrollable = false,
  children,
}: OnboardingLayoutProps) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.outerWrap}>
        <View style={[styles.card, { height: cardHeight }]}>
          <View style={styles.contentColumn}>
            <View style={styles.heroWrap}>
              <View style={styles.heroCircle} />
              <Image source={slide.illustration} resizeMode="contain" style={styles.heroImage} />
            </View>

            <View style={styles.copyBlock}>
              <Text style={[styles.title, { fontFamily: titleFontFamily }]}>{slide.title}</Text>
              <Text style={[styles.subtitle, { fontFamily }]}>{slide.subtitle.trim().length > 0 ? slide.subtitle : ' '}</Text>
            </View>

            {bodyScrollable ? (
              <ScrollView
                style={styles.bodySlot}
                contentContainerStyle={styles.bodyScrollContent}
                showsVerticalScrollIndicator={false}
                bounces={false}
                keyboardShouldPersistTaps="handled"
              >
                {children}
              </ScrollView>
            ) : (
              <View style={styles.bodySlot}>{children}</View>
            )}
          </View>

          <View style={styles.footerGroup}>
            <View style={styles.dotRow}>
              {SLIDES.map((slideItem, index) => (
                <View key={slideItem.id} style={[styles.dot, activeIndex === index && styles.dotActive]} />
              ))}
            </View>

            <View style={styles.actionRow}>
              {activeIndex === 0 ? (
                <Pressable onPress={onSkip} style={styles.ghostButton}>
                  <Text style={[styles.ghostButtonText, { fontFamily }]}>Skip</Text>
                </Pressable>
              ) : (
                <Pressable onPress={onBack} style={styles.ghostButton}>
                  <Text style={[styles.ghostButtonText, { fontFamily }]}>Back</Text>
                </Pressable>
              )}

              <Pressable onPress={onNext} disabled={isCompleting} style={styles.primaryButton}>
                <Text style={[styles.primaryButtonText, { fontFamily: actionFontFamily }]}>
                  {isCompleting ? 'Saving...' : activeIndex === SLIDES.length - 1 ? 'Finish setup' : 'Next'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

function resolveReminderSettings(pace: ReminderPace): { reminderCount: number; reminderIntervalMinutes: number } {
  if (pace === 'gentle') {
    return { reminderCount: 4, reminderIntervalMinutes: 15 };
  }
  if (pace === 'intense') {
    return { reminderCount: 8, reminderIntervalMinutes: 5 };
  }
  return { reminderCount: BASE_REMINDER_COUNT, reminderIntervalMinutes: BASE_REMINDER_INTERVAL_MINUTES };
}

function resolveCheckinTimes(window: NudgeWindow): CheckinTime[] {
  if (window === 'morning') {
    return [
      { hour: 9, minute: 0 },
      { hour: 13, minute: 0 },
      { hour: 18, minute: 30 },
    ];
  }
  if (window === 'evening') {
    return [
      { hour: 14, minute: 0 },
      { hour: 18, minute: 30 },
      { hour: 22, minute: 0 },
    ];
  }
  return [
    { hour: 11, minute: 30 },
    { hour: 15, minute: 30 },
    { hour: 20, minute: 30 },
  ];
}

function resolveDueSchedule(preset: DuePreset): { dateISO: string; dueTime: CheckinTime } {
  const now = new Date();

  if (preset === 'in-1-hour') {
    const dueDate = new Date(now.getTime() + 60 * 60 * 1000);
    return {
      dateISO: toDateISO(dueDate),
      dueTime: {
        hour: dueDate.getHours(),
        minute: dueDate.getMinutes(),
      },
    };
  }

  if (preset === 'tomorrow-morning') {
    const dueDate = new Date(now);
    dueDate.setDate(dueDate.getDate() + 1);
    dueDate.setHours(9, 0, 0, 0);
    return {
      dateISO: toDateISO(dueDate),
      dueTime: {
        hour: 9,
        minute: 0,
      },
    };
  }

  const tonight = new Date(now);
  tonight.setHours(20, 0, 0, 0);
  if (tonight.getTime() <= now.getTime()) {
    tonight.setDate(tonight.getDate() + 1);
  }
  return {
    dateISO: toDateISO(tonight),
    dueTime: {
      hour: tonight.getHours(),
      minute: tonight.getMinutes(),
    },
  };
}

export function ActivationOnboardingScreen({ onboardingState, onComplete }: ActivationOnboardingScreenProps) {
  const { state, addOneTimeTask, setCheckinTimes } = useAppStore();
  const styles = useMemo(() => createStyles(), []);
  const { height: viewportHeight } = useWindowDimensions();
  const fontFamily = state.settings.typographyFontFamily;
  const titleFontFamily = fontWeightFamily(fontFamily, 'bold');
  const actionFontFamily = fontWeightFamily(fontFamily, 'semiBold');
  const variant = onboardingState.onboardingVariant;
  const isPersonalizedVariant = variant === 'B';
  const cardHeight = useMemo(
    () =>
      Math.max(
        ONBOARDING_CARD_MIN_HEIGHT,
        Math.min(ONBOARDING_CARD_MAX_HEIGHT, viewportHeight - ONBOARDING_CARD_VERTICAL_BUFFER)
      ),
    [viewportHeight]
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [taskTitle, setTaskTitle] = useState('');
  const duePreset: DuePreset = 'in-1-hour';
  const blocker: BlockerType = 'starting';
  const nudgeWindow: NudgeWindow = 'afternoon';
  const reminderPace: ReminderPace = 'balanced';
  const primaryGoal: PrimaryGoal = 'stay-consistent';

  const [firstTaskCreated, setFirstTaskCreated] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);

  const activeSlide = SLIDES[activeIndex];

  useEffect(() => {
    trackEvent('onboarding_screen_viewed', {
      variant,
      screen_id: activeSlide.id,
      step_index: activeIndex + 1,
    });
  }, [activeIndex, activeSlide.id, variant]);

  const ensureAhaMoment = () => {
    if (firstTaskCreated) {
      return;
    }

    const nextTitle = taskTitle.trim().length > 0 ? taskTitle.trim() : 'Main work task';
    const schedule = resolveDueSchedule(duePreset);
    const reminderSettings = resolveReminderSettings(isPersonalizedVariant ? reminderPace : 'balanced');

    const createdTaskResult = addOneTimeTask({
      title: nextTitle,
      important: state.monetization.planTier !== 'free',
      dueTime: schedule.dueTime,
      remindersEnabled: state.settings.notificationsEnabled,
      reminderCount: reminderSettings.reminderCount,
      reminderIntervalMinutes: reminderSettings.reminderIntervalMinutes,
      dateISO: schedule.dateISO,
    });
    if (!createdTaskResult.ok) {
      return;
    }

    if (isPersonalizedVariant) {
      const checkinTimes = resolveCheckinTimes(nudgeWindow);
      const checkinResult = setCheckinTimes(checkinTimes);
      if (!checkinResult.ok && checkinResult.errorCode === 'daily_checkin_limit') {
        void setCheckinTimes(checkinTimes.slice(0, 2));
      }
    }

    setFirstTaskCreated(true);
    trackEvent('onboarding_aha_triggered', {
      variant,
      due_preset: duePreset,
      reminder_pace: isPersonalizedVariant ? reminderPace : 'balanced',
    });
  };

  const skipToLast = () => {
    trackEvent('onboarding_skip_to_last', {
      variant,
      from_step: activeSlide.id,
    });
    setActiveIndex(SLIDES.length - 1);
  };

  const moveNext = async () => {
    if (activeIndex < SLIDES.length - 1) {
      if (activeSlide.id === 'ai') {
        ensureAhaMoment();
      }
      setActiveIndex((previous) => Math.min(previous + 1, SLIDES.length - 1));
      return;
    }

    setIsCompleting(true);
    try {
      ensureAhaMoment();
      const answers: PersonalizationAnswers | undefined = isPersonalizedVariant
        ? {
            blocker,
            nudgeWindow,
            reminderPace,
            primaryGoal,
          }
        : undefined;

      await onComplete(answers);
      trackEvent('onboarding_completed', {
        variant,
      });
    } catch (error) {
      Alert.alert('Setup not finished', 'Please try again.');
      if (__DEV__) {
        console.log(error);
      }
    } finally {
      setIsCompleting(false);
    }
  };

  const moveBack = () => {
    setActiveIndex((previous) => Math.max(previous - 1, 0));
  };

  const renderVariantSpecificBody = () => {
    if (activeSlide.id === 'welcome') {
      return null;
    }

    if (activeSlide.id === 'first-task') {
      return (
        <View style={styles.bodyGroup}>
          <Text style={[styles.fieldLabel, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Task title</Text>
          <TextInput
            value={taskTitle}
            onChangeText={(value) => setTaskTitle(sanitizeTaskTitleDraftInput(value))}
            placeholder="Write your first task"
            maxLength={TASK_TITLE_MAX_LENGTH}
            placeholderTextColor={TEXT_SECONDARY}
            style={[styles.input, { fontFamily }]}
          />
          <View style={styles.chipsWrap}>
            {QUICK_TASK_OPTIONS.map((task) => {
              const selected = taskTitle.trim().toLowerCase() === task;
              return (
                <Pressable
                  key={task}
                  onPress={() => setTaskTitle(task)}
                  style={[styles.chipButton, selected && styles.chipButtonSelected]}
                >
                  <Text
                    style={[
                      styles.chipLabel,
                      selected && styles.chipLabelSelected,
                      { fontFamily: selected ? fontWeightFamily(fontFamily, 'semiBold') : fontFamily },
                    ]}
                  >
                    {task}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      );
    }

    if (activeSlide.id === 'reminders') {
      return (
        <View style={styles.bodyGroup}>
          <Text style={[styles.bodyCopy, { fontFamily }]}>customize when and how you want to receive reminders</Text>
        </View>
      );
    }

    if (activeSlide.id === 'ai') {
      return null;
    }

    return (
      <View style={styles.bodyGroup}>
        <Text style={[styles.bodyCopy, { fontFamily }]}>
          {firstTaskCreated ? 'Your first task is scheduled.' : 'Continue to finish setup.'}
        </Text>
      </View>
    );
  };

  return (
    <OnboardingLayout
      styles={styles}
      slide={activeSlide}
      activeIndex={activeIndex}
      cardHeight={cardHeight}
      fontFamily={fontFamily}
      titleFontFamily={titleFontFamily}
      actionFontFamily={actionFontFamily}
      isCompleting={isCompleting}
      onSkip={skipToLast}
      onBack={moveBack}
      onNext={() => void moveNext()}
      bodyScrollable={activeSlide.id === 'first-task'}
    >
      {renderVariantSpecificBody()}
    </OnboardingLayout>
  );
}

function createStyles() {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: PRIMARY_SOFTER,
    },
    outerWrap: {
      flex: 1,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      justifyContent: 'center',
    },
    card: {
      borderRadius: 34,
      borderWidth: 1.2,
      borderColor: BORDER,
      backgroundColor: PRIMARY_SOFT,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.md,
      overflow: 'hidden',
    },
    contentColumn: {
      flexShrink: 1,
    },
    heroWrap: {
      height: 224,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroCircle: {
      position: 'absolute',
      width: 200,
      height: 200,
      borderRadius: 100,
      backgroundColor: '#D8EBE4',
    },
    heroImage: {
      width: '100%',
      height: '100%',
      maxWidth: 300,
      maxHeight: 210,
    },
    copyBlock: {
      marginTop: spacing.xs,
    },
    title: {
      color: TEXT_PRIMARY,
      fontSize: 31,
      textAlign: 'center',
      lineHeight: 36,
    },
    subtitle: {
      marginTop: spacing.xs,
      color: TEXT_SECONDARY,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
      minHeight: 40,
    },
    bodySlot: {
      marginTop: spacing.sm,
      minHeight: 112,
      maxHeight: 156,
    },
    bodyScrollContent: {
      gap: spacing.xs,
      paddingBottom: 2,
    },
    bodyGroup: {
      gap: spacing.xs,
    },
    bodyCopy: {
      color: TEXT_SECONDARY,
      fontSize: 14,
      lineHeight: 20,
    },
    fieldLabel: {
      color: TEXT_PRIMARY,
      fontSize: 13,
      marginTop: 2,
    },
    input: {
      minHeight: 42,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: BORDER,
      backgroundColor: '#F5FAF8',
      color: TEXT_PRIMARY,
      fontSize: 14,
      paddingHorizontal: spacing.sm,
      paddingVertical: 9,
    },
    chipsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    chipButton: {
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: BORDER,
      backgroundColor: '#F5FAF8',
      paddingHorizontal: spacing.sm,
      paddingVertical: 8,
    },
    chipButtonSelected: {
      borderColor: PRIMARY,
      backgroundColor: '#D9EDE6',
    },
    chipLabel: {
      color: TEXT_SECONDARY,
      fontSize: 12,
    },
    chipLabelSelected: {
      color: PRIMARY_DARK,
    },
    footerGroup: {
      marginTop: 'auto',
      paddingTop: spacing.sm,
      gap: spacing.sm,
    },
    dotRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    dot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: '#B6CEC6',
    },
    dotActive: {
      width: 16,
      backgroundColor: PRIMARY,
    },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    ghostButton: {
      flex: 1,
      minHeight: 44,
      borderRadius: radii.input,
      borderWidth: 1,
      borderColor: BORDER,
      backgroundColor: '#F5FAF8',
      alignItems: 'center',
      justifyContent: 'center',
    },
    ghostButtonText: {
      color: TEXT_PRIMARY,
      fontSize: 14,
    },
    primaryButton: {
      flex: 1,
      minHeight: 44,
      borderRadius: radii.input,
      backgroundColor: PRIMARY,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryButtonText: {
      color: '#FFFFFF',
      fontSize: 14,
    },
  });
}
