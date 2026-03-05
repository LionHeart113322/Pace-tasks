import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ArrowUpIcon, MicrophoneIcon, XMarkIcon } from 'react-native-heroicons/outline';

import { VOICE_COMMAND_MAX_LENGTH } from '../constants/inputLimits';
import { trackEvent } from '../services/analytics';
import { getFreeLimitErrorMessage } from '../services/freeLimits';
import {
  captureVoiceTranscript,
  isVoiceCaptureError,
  interpretVoiceTaskCommand,
  isVoiceCaptureSupported,
  scoreTaskMatch,
  type VoiceTaskCandidate,
  type VoiceTaskInterpretation,
} from '../services/voiceTaskAssistant';
import { useAppStore } from '../store/AppStore';
import { TutorialAnchor } from '../tutorial/postOnboarding/TutorialAnchor';
import { usePostOnboardingTutorial } from '../tutorial/postOnboarding/usePostOnboardingTutorial';
import {
  ALL_WEEKDAYS,
  DEFAULT_TASK_REMINDER_COUNT,
  DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
} from '../types/models';
import { buildShadowStyle } from '../theme/shadow';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import { formatTime, toDateISO } from '../utils/date';
import { blurActiveElementOnWeb, useBlurActiveElementOnWeb } from '../utils/webFocus';

type VoiceTaskAssistantFabProps = {
  visible: boolean;
  bottomOffset: number;
};

export function VoiceTaskAssistantFab({ visible, bottomOffset }: VoiceTaskAssistantFabProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tutorial = usePostOnboardingTutorial();
  const {
    state,
    addDailyTask,
    addOneTimeTask,
    canShowFullScreenPaywall,
    canShowInlinePaywall,
    canUseFeature,
    queuePaywallPrompt,
    removeDailyTask,
    removeOneTimeTask,
  } = useAppStore();

  const fontFamily = state.settings.typographyFontFamily;
  const isVoiceTutorialStep =
    tutorial.tutorialState.status === 'in-progress' && tutorial.tutorialState.currentStepId === 'voice_add_task';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [statusText, setStatusText] = useState('Tap the mic and say a task command.');
  const [heardText, setHeardText] = useState('');
  const [manualCommand, setManualCommand] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [voiceErrorDebugText, setVoiceErrorDebugText] = useState('');
  const [pendingConfirmation, setPendingConfirmation] = useState<VoiceTaskInterpretation | null>(null);
  useBlurActiveElementOnWeb(isModalOpen);

  const taskCandidates = useMemo<VoiceTaskCandidate[]>(
    () => [
      ...state.dailyTasks.map((task) => ({
        id: task.id,
        title: task.title,
        taskType: task.type,
        dateISO: undefined,
      })),
      ...state.oneTimeTasks.map((task) => ({
        id: task.id,
        title: task.title,
        taskType: task.type,
        dateISO: task.dateISO,
      })),
    ],
    [state.dailyTasks, state.oneTimeTasks]
  );

  const resetFlow = () => {
    setHeardText('');
    setManualCommand('');
    setPendingConfirmation(null);
    setVoiceErrorDebugText('');
    setStatusText('Tap the mic and say a task command.');
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setIsListening(false);
    setIsBusy(false);
    resetFlow();
  };

  useEffect(() => {
    if (!visible) {
      closeModal();
    }
  }, [visible]);

  const resolveTaskFromInterpretation = (interpretation: VoiceTaskInterpretation): VoiceTaskCandidate | undefined => {
    if (interpretation.targetTaskId) {
      return taskCandidates.find((task) => task.id === interpretation.targetTaskId);
    }

    if (!interpretation.title) {
      return undefined;
    }

    const query = interpretation.title;
    let best: VoiceTaskCandidate | undefined;
    let bestScore = 0;
    taskCandidates.forEach((task) => {
      const score = scoreTaskMatch(task.title, query);
      if (score > bestScore) {
        bestScore = score;
        best = task;
      }
    });

    if (!best || bestScore < 0.65) {
      return undefined;
    }
    return best;
  };

  const gateVoiceCommands = (): boolean => {
    const now = new Date();
    const gate = canUseFeature('voice_commands', now);
    if (gate.allowed) {
      return true;
    }

    const nowISO = now.toISOString();
    trackEvent('feature_gate_hit', {
      feature_key: 'voice_commands',
      used: gate.used,
      limit: gate.limit,
      screen: 'voice_fab',
    });

    const surface = canShowFullScreenPaywall(nowISO)
      ? 'fullscreen'
      : canShowInlinePaywall(nowISO)
        ? 'inline'
        : null;

    if (surface) {
      queuePaywallPrompt({
        source: 'limit',
        surface,
        featureKey: 'voice_commands',
        screen: 'voice_fab',
        requestedAtISO: nowISO,
      });
    } else {
      setStatusText(
        'Voice commands are temporarily unavailable right now.'
      );
    }

    return false;
  };

  const recordVoiceCommandUse = () => {
    if (state.monetization.planTier === 'free') {
      return;
    }
    trackEvent('pro_feature_used', {
      feature_key: 'voice_commands',
      tier: state.monetization.planTier,
    });
  };

  const executeInterpretation = (interpretation: VoiceTaskInterpretation): boolean => {
    if (interpretation.intent === 'add') {
      const title = interpretation.title?.trim() || 'Task';
      const dueTime = interpretation.dueTime;
      const remindersEnabled = !!dueTime;
      const dueTimeLabel = dueTime ? ` at ${formatTime(dueTime)}` : '';
      if (interpretation.taskType === 'one-time') {
        const dateISO = interpretation.dateISO || toDateISO(new Date());
        const addResult = addOneTimeTask({
          title,
          dateISO,
          important: false,
          dueTime,
          remindersEnabled,
          reminderCount: DEFAULT_TASK_REMINDER_COUNT,
          reminderIntervalMinutes: DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
        });
        if (!addResult.ok) {
          setStatusText(getFreeLimitErrorMessage(addResult.errorCode));
          return false;
        }
        setStatusText(`Added one-time task "${title}" on ${dateISO}${dueTimeLabel}.`);
      } else {
        const addResult = addDailyTask({
          title,
          important: false,
          dueTime,
          remindersEnabled,
          reminderCount: DEFAULT_TASK_REMINDER_COUNT,
          reminderIntervalMinutes: DEFAULT_TASK_REMINDER_INTERVAL_MINUTES,
          enabledWeekdays: ALL_WEEKDAYS,
        });
        if (!addResult.ok) {
          setStatusText(getFreeLimitErrorMessage(addResult.errorCode));
          return false;
        }
        setStatusText(`Added daily task "${title}"${dueTimeLabel}.`);
      }

      setPendingConfirmation(null);
      setManualCommand('');
      return true;
    }

    if (interpretation.intent === 'remove') {
      const targetTask = resolveTaskFromInterpretation(interpretation);
      if (!targetTask) {
        setStatusText('I could not find that task to remove. Please try again with the exact title.');
        setPendingConfirmation(null);
        return false;
      }

      if (targetTask.taskType === 'daily') {
        removeDailyTask(targetTask.id);
      } else {
        removeOneTimeTask(targetTask.id);
      }
      setStatusText(`Removed "${targetTask.title}".`);
      setPendingConfirmation(null);
      setManualCommand('');
      return true;
    }

    setStatusText(interpretation.confirmationMessage);
    setPendingConfirmation(null);
    return false;
  };

  const parseAndHandleCommand = async (commandText: string) => {
    const transcript = commandText.trim();
    if (!transcript) {
      setStatusText('Please say or type a command first.');
      return;
    }
    if (!gateVoiceCommands()) {
      return;
    }

    setHeardText(transcript);
    setIsBusy(true);
    setStatusText('Understanding your request...');

    try {
      const interpretation = await interpretVoiceTaskCommand({
        transcript,
        todayISO: toDateISO(new Date()),
        tasks: taskCandidates,
      });

      if (interpretation.intent === 'unknown') {
        setPendingConfirmation(null);
        setStatusText(interpretation.confirmationMessage);
        return;
      }

      if (interpretation.needsConfirmation) {
        setPendingConfirmation(interpretation);
        setStatusText(interpretation.confirmationMessage);
        return;
      }

      const didExecute = executeInterpretation(interpretation);
      if (didExecute) {
        recordVoiceCommandUse();
      }
    } finally {
      setIsBusy(false);
    }
  };

  const startListening = async () => {
    if (isListening || isBusy) {
      return;
    }

    if (!isVoiceCaptureSupported()) {
      setStatusText('Voice input is unavailable on this device. Type a command below.');
      return;
    }

    setPendingConfirmation(null);
    setIsListening(true);
    setVoiceErrorDebugText('');
    setStatusText('Listening... I will wait up to 10 seconds.');

    try {
      const transcript = await captureVoiceTranscript();
      await parseAndHandleCommand(transcript);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not capture voice command.';
      if (isVoiceCaptureError(error)) {
        const debug = error.rawCode ? `${error.code} (${error.rawCode})` : error.code;
        setVoiceErrorDebugText(`Voice debug: ${debug}`);
      } else {
        setVoiceErrorDebugText('');
      }
      setStatusText(`${message} You can type the command below.`);
    } finally {
      setIsListening(false);
    }
  };

  const openModal = () => {
    blurActiveElementOnWeb();
    tutorial.recordStepAction('voice_add_task');
    setIsModalOpen(true);
    resetFlow();
    void startListening();
  };

  const submitManualCommand = () => {
    if (isBusy || isListening) {
      return;
    }
    const nextCommand = manualCommand.trim();
    if (!nextCommand) {
      return;
    }
    void parseAndHandleCommand(nextCommand);
  };

  const confirmAction = () => {
    if (!pendingConfirmation || isBusy || isListening) {
      return;
    }
    const didExecute = executeInterpretation({
      ...pendingConfirmation,
      needsConfirmation: false,
    });
    if (didExecute) {
      recordVoiceCommandUse();
    }
  };

  const rejectAction = () => {
    setPendingConfirmation(null);
    setStatusText('Canceled. Try again or type a command.');
  };

  if (!visible) {
    return null;
  }

  return (
    <>
      <TutorialAnchor
        id="today-voice-fab"
        style={[
          styles.fabAnchor,
          { bottom: bottomOffset },
          isVoiceTutorialStep
            ? {
                zIndex: 11001,
                elevation: 11001,
              }
            : null,
        ]}
      >
        <Pressable
          onPress={openModal}
          style={styles.fab}
          hitSlop={12}
        >
          {isListening || isBusy ? (
            <ActivityIndicator size="small" color={colors.textOnAccent} />
          ) : (
            <MicrophoneIcon color={colors.textOnAccent} size={24} strokeWidth={2.4} />
          )}
        </Pressable>
      </TutorialAnchor>

      <Modal visible={isModalOpen} transparent animationType="fade" onRequestClose={closeModal}>
        <View style={styles.backdrop}>
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Voice tasks</Text>
              <Pressable onPress={closeModal} style={styles.closeButton} hitSlop={12}>
                <XMarkIcon color={colors.textSecondary} size={18} strokeWidth={2.6} />
              </Pressable>
            </View>

            <Text style={[styles.statusText, { fontFamily }]}>{statusText}</Text>
            {voiceErrorDebugText.length > 0 ? (
              <Text style={[styles.voiceDebugText, { fontFamily }]}>{voiceErrorDebugText}</Text>
            ) : null}

            {heardText.length > 0 ? (
              <View style={styles.heardWrap}>
                <Text style={[styles.heardLabel, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Heard:</Text>
                <Text style={[styles.heardText, { fontFamily }]}>"{heardText}"</Text>
              </View>
            ) : null}

            {pendingConfirmation ? (
              <View style={styles.confirmRow}>
                <Pressable onPress={rejectAction} style={styles.secondaryActionButton}>
                  <Text style={[styles.secondaryActionText, { fontFamily }]}>No</Text>
                </Pressable>
                <Pressable onPress={confirmAction} style={styles.primaryActionButton}>
                  <Text style={[styles.primaryActionText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>Yes</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.inputRow}>
              <TextInput
                value={manualCommand}
                onChangeText={setManualCommand}
                editable={!isBusy && !isListening}
                placeholder='Try: "I need to read a book until 8 pm tomorrow"'
                maxLength={VOICE_COMMAND_MAX_LENGTH}
                placeholderTextColor={colors.textSecondary}
                style={[styles.input, { fontFamily }]}
                returnKeyType="send"
                onSubmitEditing={submitManualCommand}
              />
              <Pressable
                onPress={submitManualCommand}
                disabled={isBusy || isListening || manualCommand.trim().length === 0}
                style={[
                  styles.inputSendButton,
                  (isBusy || isListening || manualCommand.trim().length === 0) && styles.actionButtonDisabled,
                ]}
              >
                <ArrowUpIcon color={colors.textOnAccent} size={16} strokeWidth={2.4} />
              </Pressable>
            </View>

            <View style={styles.footerRow}>
              <Pressable
                onPress={() => {
                  void startListening();
                }}
                disabled={isBusy || isListening}
                style={[styles.secondaryActionButton, (isBusy || isListening) && styles.actionButtonDisabled]}
              >
                <Text style={[styles.secondaryActionText, { fontFamily }]}>
                  {isVoiceCaptureSupported() ? 'Listen again' : 'Voice unavailable'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    fabAnchor: {
      position: 'absolute',
      right: spacing.md,
      zIndex: 20,
      elevation: 9,
    },
    fab: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: colors.accent,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      ...buildShadowStyle({
        color: colors.shadow,
        offsetY: 7,
        blurRadius: 14,
        opacity: 0.24,
      }),
    },
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: spacing.md,
      gap: spacing.sm,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    title: {
      color: colors.textPrimary,
      fontSize: 20,
    },
    closeButton: {
      width: 30,
      height: 30,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    statusText: {
      color: colors.textPrimary,
      fontSize: 14,
      lineHeight: 20,
    },
    voiceDebugText: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 18,
    },
    heardWrap: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.input,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      gap: 4,
    },
    heardLabel: {
      color: colors.textSecondary,
      fontSize: 12,
    },
    heardText: {
      color: colors.textPrimary,
      fontSize: 14,
      lineHeight: 20,
    },
    confirmRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.xs,
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    input: {
      flex: 1,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      borderRadius: radii.input,
      color: colors.textPrimary,
      fontSize: 14,
      paddingHorizontal: spacing.sm,
      paddingVertical: 10,
    },
    inputSendButton: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    footerRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
    },
    primaryActionButton: {
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      borderWidth: 1,
      borderColor: colors.accent,
      paddingHorizontal: spacing.md,
      paddingVertical: 9,
      minWidth: 72,
      alignItems: 'center',
    },
    primaryActionText: {
      color: colors.textOnAccent,
      fontSize: 14,
    },
    secondaryActionButton: {
      borderRadius: radii.input,
      backgroundColor: colors.surfaceSoft,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.md,
      paddingVertical: 9,
      minWidth: 72,
      alignItems: 'center',
    },
    secondaryActionText: {
      color: colors.textPrimary,
      fontSize: 14,
    },
    actionButtonDisabled: {
      opacity: 0.45,
    },
  });
}
