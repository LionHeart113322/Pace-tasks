import React, { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Easing, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';

import { useAppStore } from '../store/AppStore';
import { colors, fontWeightFamily, radii, spacing } from '../theme/theme';
import {
  persistCustomNotificationSound,
  playNotificationSoundFromUri,
  removePersistedNotificationSound,
} from '../services/notificationSound';
import {
  cancelAllScheduledReminders,
  MAX_REMINDERS,
  REMINDER_INTERVAL_MINUTES,
} from '../services/notifications';

type TimeDraft = {
  hour: string;
  minute: string;
};

function sanitizeNumber(value: string, max: number): number {
  const parsed = Number(value.replace(/[^0-9]/g, ''));
  if (Number.isNaN(parsed)) {
    return 0;
  }
  return Math.min(max, Math.max(0, parsed));
}

export function SettingsScreen() {
  const {
    state,
    setWorkTasks,
    setCheckinTimes,
    setNotificationSound,
    resetAllData,
  } = useAppStore();

  const fontFamily = state.settings.typographyFontFamily;
  const customSoundUri =
    state.settings.notificationSoundMode === 'custom' ? state.settings.customNotificationSoundUri : undefined;
  const customSoundName =
    state.settings.notificationSoundMode === 'custom' ? state.settings.customNotificationSoundName : undefined;

  const [timeDrafts, setTimeDrafts] = useState<TimeDraft[]>([]);
  const [taskDrafts, setTaskDrafts] = useState<string[]>([]);
  const [isTimesSavedFeedback, setIsTimesSavedFeedback] = useState(false);
  const [isTasksSavedFeedback, setIsTasksSavedFeedback] = useState(false);
  const timesSaveAnimation = useRef(new Animated.Value(0)).current;
  const timesSaveFeedbackToken = useRef(0);
  const tasksSaveAnimation = useRef(new Animated.Value(0)).current;
  const tasksSaveFeedbackToken = useRef(0);

  const saveTimesLabelOpacity = timesSaveAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const saveTimesLabelTranslateY = timesSaveAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -10],
  });
  const timesSavedLabelOpacity = timesSaveAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });
  const timesSavedLabelTranslateY = timesSaveAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [10, 0],
  });
  const saveTasksLabelOpacity = tasksSaveAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const saveTasksLabelTranslateY = tasksSaveAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -10],
  });
  const tasksSavedLabelOpacity = tasksSaveAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });
  const tasksSavedLabelTranslateY = tasksSaveAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [10, 0],
  });

  useEffect(() => {
    setTimeDrafts(
      state.settings.checkinTimes.map((time) => ({
        hour: `${time.hour}`,
        minute: `${time.minute}`.padStart(2, '0'),
      }))
    );
  }, [state.settings.checkinTimes]);

  useEffect(() => {
    setTaskDrafts(state.settings.workTasks);
  }, [state.settings.workTasks]);

  useEffect(() => {
    return () => {
      timesSaveAnimation.stopAnimation();
      tasksSaveAnimation.stopAnimation();
    };
  }, [tasksSaveAnimation, timesSaveAnimation]);

  const triggerTimesSavedFeedback = () => {
    const token = Date.now();
    timesSaveFeedbackToken.current = token;
    setIsTimesSavedFeedback(true);

    timesSaveAnimation.stopAnimation(() => {
      timesSaveAnimation.setValue(0);
      Animated.sequence([
        Animated.timing(timesSaveAnimation, {
          toValue: 1,
          duration: 190,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.delay(1200),
        Animated.timing(timesSaveAnimation, {
          toValue: 0,
          duration: 190,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished && timesSaveFeedbackToken.current === token) {
          setIsTimesSavedFeedback(false);
        }
      });
    });
  };

  const saveTimes = () => {
    if (timeDrafts.length === 0) {
      Alert.alert('Add a check-in time', 'At least one check-in time is required.');
      return;
    }

    setCheckinTimes(
      timeDrafts.map((draft) => ({
        hour: sanitizeNumber(draft.hour, 23),
        minute: sanitizeNumber(draft.minute, 59),
      }))
    );
    triggerTimesSavedFeedback();
  };

  const triggerTasksSavedFeedback = () => {
    const token = Date.now();
    tasksSaveFeedbackToken.current = token;
    setIsTasksSavedFeedback(true);

    tasksSaveAnimation.stopAnimation(() => {
      tasksSaveAnimation.setValue(0);
      Animated.sequence([
        Animated.timing(tasksSaveAnimation, {
          toValue: 1,
          duration: 190,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.delay(1200),
        Animated.timing(tasksSaveAnimation, {
          toValue: 0,
          duration: 190,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished && tasksSaveFeedbackToken.current === token) {
          setIsTasksSavedFeedback(false);
        }
      });
    });
  };

  const saveTasks = () => {
    if (taskDrafts.length === 0) {
      Alert.alert('Add at least one task', 'You need at least one task to track progress.');
      return;
    }

    setWorkTasks(taskDrafts);
    triggerTasksSavedFeedback();
  };

  const importCustomNotificationSound = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'audio/mpeg',
      copyToCacheDirectory: true,
      multiple: false,
    });

    if (result.canceled || result.assets.length === 0) {
      return;
    }

    const selectedAsset = result.assets[0];
    const lowerName = selectedAsset.name.toLowerCase();
    const isMp3 = lowerName.endsWith('.mp3') || selectedAsset.mimeType === 'audio/mpeg';

    if (!isMp3) {
      Alert.alert('MP3 only', 'Please choose an .mp3 file.');
      return;
    }

    try {
      const persistedUri = await persistCustomNotificationSound(selectedAsset.uri);
      if (state.settings.customNotificationSoundUri && state.settings.customNotificationSoundUri !== persistedUri) {
        await removePersistedNotificationSound(state.settings.customNotificationSoundUri);
      }

      setNotificationSound({
        mode: 'custom',
        uri: persistedUri,
        name: selectedAsset.name,
      });

      const didPlay = await playNotificationSoundFromUri(persistedUri);
      if (!didPlay) {
        Alert.alert('Sound imported', 'Saved, but preview playback failed on this device.');
      }
    } catch {
      Alert.alert('Import failed', 'Could not import this sound file. Please try another .mp3.');
    }
  };

  const useDefaultNotificationSound = () => {
    const previousCustomSoundUri = state.settings.customNotificationSoundUri;
    setNotificationSound({ mode: 'default' });
    void removePersistedNotificationSound(previousCustomSoundUri);
  };

  const previewCustomSound = () => {
    if (!customSoundUri) {
      return;
    }

    void (async () => {
      const didPlay = await playNotificationSoundFromUri(customSoundUri);
      if (!didPlay) {
        Alert.alert('Playback failed', 'This sound could not be played.');
      }
    })();
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.header, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>Settings</Text>

        <View style={styles.sectionCard}>
          <Text
            style={[
              styles.sectionTitle,
              styles.centeredTitle,
              { fontFamily: fontWeightFamily(fontFamily, 'semiBold') },
            ]}
          >
            Check-in times
          </Text>

          {timeDrafts.map((draft, index) => (
            <View key={`time-${index}`} style={[styles.timeRow, styles.centeredTimeRow]}>
              <TextInput
                value={draft.hour}
                onChangeText={(value) => {
                  setTimeDrafts((previous) =>
                    previous.map((entry, itemIndex) =>
                      itemIndex === index ? { ...entry, hour: value } : entry
                    )
                  );
                }}
                keyboardType="number-pad"
                maxLength={2}
                style={[styles.timeInput, { fontFamily }]}
                placeholder="HH"
                placeholderTextColor={colors.textSecondary}
              />
              <Text style={[styles.timeSeparator, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>:</Text>
              <TextInput
                value={draft.minute}
                onChangeText={(value) => {
                  setTimeDrafts((previous) =>
                    previous.map((entry, itemIndex) =>
                      itemIndex === index ? { ...entry, minute: value } : entry
                    )
                  );
                }}
                keyboardType="number-pad"
                maxLength={2}
                style={[styles.timeInput, { fontFamily }]}
                placeholder="MM"
                placeholderTextColor={colors.textSecondary}
              />

              <Pressable
                onPress={() => {
                  setTimeDrafts((previous) => previous.filter((_, itemIndex) => itemIndex !== index));
                }}
                style={styles.removeTimeButton}
              >
                <Text style={[styles.removeTimeButtonText, { fontFamily }]}>Remove</Text>
              </Pressable>
            </View>
          ))}

          <View style={styles.inlineActions}>
            <Pressable
              onPress={() => setTimeDrafts((previous) => [...previous, { hour: '9', minute: '00' }])}
              style={styles.secondaryAction}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>Add time</Text>
            </Pressable>

            <Pressable onPress={saveTimes} style={[styles.primaryAction, isTimesSavedFeedback && styles.primaryActionSaved]}>
              <View style={styles.primaryActionLabelWrap}>
                <Animated.Text
                  style={[
                    styles.primaryActionText,
                    styles.primaryActionAnimatedLabel,
                    {
                      fontFamily: fontWeightFamily(fontFamily, 'semiBold'),
                      opacity: saveTimesLabelOpacity,
                      transform: [{ translateY: saveTimesLabelTranslateY }],
                    },
                  ]}
                >
                  Save times
                </Animated.Text>
                <Animated.Text
                  style={[
                    styles.primaryActionText,
                    styles.primaryActionAnimatedLabel,
                    styles.primaryActionSavedText,
                    {
                      fontFamily: fontWeightFamily(fontFamily, 'semiBold'),
                      opacity: timesSavedLabelOpacity,
                      transform: [{ translateY: timesSavedLabelTranslateY }],
                    },
                  ]}
                >
                  Times saved
                </Animated.Text>
              </View>
            </Pressable>
          </View>
        </View>

        <View style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Work tasks</Text>
          {taskDrafts.map((draft, index) => (
            <View key={`task-${index}`} style={styles.timeRow}>
              <TextInput
                value={draft}
                onChangeText={(value) => {
                  setTaskDrafts((previous) => previous.map((entry, itemIndex) => (itemIndex === index ? value : entry)));
                }}
                style={[styles.taskInput, { fontFamily }]}
                placeholder={`Task ${index + 1}`}
                placeholderTextColor={colors.textSecondary}
              />

              <Pressable
                onPress={() => {
                  if (taskDrafts.length === 1) {
                    Alert.alert('At least one task required', 'You need at least one task.');
                    return;
                  }

                  setTaskDrafts((previous) => previous.filter((_, itemIndex) => itemIndex !== index));
                }}
                style={styles.removeTimeButton}
              >
                <Text style={[styles.removeTimeButtonText, { fontFamily }]}>Remove</Text>
              </Pressable>
            </View>
          ))}

          <View style={styles.inlineActions}>
            <Pressable
              onPress={() => setTaskDrafts((previous) => [...previous, `Task ${previous.length + 1}`])}
              style={styles.secondaryAction}
            >
              <Text style={[styles.secondaryActionText, { fontFamily }]}>Add task</Text>
            </Pressable>

            <Pressable onPress={saveTasks} style={[styles.primaryAction, isTasksSavedFeedback && styles.primaryActionSaved]}>
              <View style={styles.primaryActionLabelWrap}>
                <Animated.Text
                  style={[
                    styles.primaryActionText,
                    styles.primaryActionAnimatedLabel,
                    {
                      fontFamily: fontWeightFamily(fontFamily, 'semiBold'),
                      opacity: saveTasksLabelOpacity,
                      transform: [{ translateY: saveTasksLabelTranslateY }],
                    },
                  ]}
                >
                  Save tasks
                </Animated.Text>
                <Animated.Text
                  style={[
                    styles.primaryActionText,
                    styles.primaryActionAnimatedLabel,
                    styles.primaryActionSavedText,
                    {
                      fontFamily: fontWeightFamily(fontFamily, 'semiBold'),
                      opacity: tasksSavedLabelOpacity,
                      transform: [{ translateY: tasksSavedLabelTranslateY }],
                    },
                  ]}
                >
                  Tasks saved
                </Animated.Text>
              </View>
            </Pressable>
          </View>
          <Text style={[styles.helperText, { fontFamily }]}>You can use as few as one task.</Text>
        </View>

        <View style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Notification sound</Text>
          <Text style={[styles.helperText, { fontFamily }]}>Scheduled reminders use your system notification sound.</Text>
          <Text style={[styles.helperText, { fontFamily }]}>
            Imported .mp3 plays when reminders arrive while the app is open.
          </Text>
          <Text style={[styles.helperText, styles.soundSelection, { fontFamily }]}>
            Current: {customSoundName ? customSoundName : 'System default'}
          </Text>

          <View style={styles.inlineActions}>
            <Pressable onPress={() => void importCustomNotificationSound()} style={styles.secondaryAction}>
              <Text style={[styles.secondaryActionText, { fontFamily }]}>Import .mp3</Text>
            </Pressable>

            {customSoundUri ? (
              <Pressable onPress={previewCustomSound} style={styles.primaryAction}>
                <Text style={[styles.primaryActionText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Preview</Text>
              </Pressable>
            ) : (
              <Pressable style={[styles.primaryAction, styles.primaryActionDisabled]}>
                <Text
                  style={[
                    styles.primaryActionText,
                    styles.primaryActionDisabledText,
                    { fontFamily: fontWeightFamily(fontFamily, 'semiBold') },
                  ]}
                >
                  Preview
                </Text>
              </Pressable>
            )}
          </View>

          {customSoundUri ? (
            <Pressable onPress={useDefaultNotificationSound} style={styles.linkAction}>
              <Text style={[styles.linkActionText, { fontFamily }]}>Use system default instead</Text>
            </Pressable>
          ) : null}

          <Text style={[styles.helperText, { fontFamily }]}>
            Interval: every {REMINDER_INTERVAL_MINUTES} minutes
          </Text>
          <Text style={[styles.helperText, { fontFamily }]}>Max reminders: {MAX_REMINDERS} total per check-in</Text>
        </View>

        <View style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Danger zone</Text>
          <Pressable
            onPress={() => {
              Alert.alert('Reset all data', 'This removes all logs and settings. Continue?', [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Reset',
                  style: 'destructive',
                  onPress: () => {
                    void (async () => {
                      await cancelAllScheduledReminders();
                      await resetAllData();
                    })();
                  },
                },
              ]);
            }}
            style={styles.dangerButton}
          >
            <Text style={[styles.dangerButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Reset data</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
  },
  header: {
    marginTop: spacing.sm,
    fontSize: 34,
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1.6,
    borderColor: colors.border,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 0,
  },
  sectionTitle: {
    fontSize: 18,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  centeredTitle: {
    alignSelf: 'center',
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  centeredTimeRow: {
    justifyContent: 'center',
  },
  timeInput: {
    width: 54,
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    textAlign: 'center',
    color: colors.textPrimary,
    fontSize: 16,
    paddingVertical: 8,
  },
  taskInput: {
    flex: 1,
    backgroundColor: colors.surfaceSoft,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: 16,
    paddingVertical: 8,
    paddingHorizontal: spacing.sm,
  },
  timeSeparator: {
    marginHorizontal: 8,
    color: colors.textPrimary,
    fontSize: 20,
  },
  removeTimeButton: {
    marginLeft: spacing.md,
    backgroundColor: '#FBEDEC',
    borderRadius: radii.input,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
  },
  removeTimeButtonText: {
    color: colors.danger,
    fontSize: 13,
  },
  inlineActions: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  secondaryAction: {
    flex: 1,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  secondaryActionText: {
    color: colors.textPrimary,
    fontSize: 14,
  },
  primaryAction: {
    flex: 1,
    borderRadius: radii.input,
    backgroundColor: colors.accent,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  primaryActionDisabled: {
    backgroundColor: colors.surfaceSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  primaryActionSaved: {
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontSize: 14,
  },
  primaryActionLabelWrap: {
    position: 'relative',
    width: '100%',
    height: 20,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  primaryActionAnimatedLabel: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
  },
  primaryActionSavedText: {
    color: colors.accent,
  },
  primaryActionDisabledText: {
    color: colors.textSecondary,
  },
  helperText: {
    marginTop: spacing.sm,
    color: colors.textSecondary,
    fontSize: 14,
  },
  soundSelection: {
    color: colors.textPrimary,
  },
  linkAction: {
    marginTop: spacing.sm,
    alignSelf: 'flex-start',
  },
  linkActionText: {
    color: colors.accent,
    fontSize: 14,
  },
  dangerButton: {
    marginTop: spacing.sm,
    backgroundColor: colors.danger,
    borderRadius: radii.input,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  dangerButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
  },
});
