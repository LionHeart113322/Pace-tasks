import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  ArrowUpIcon,
  Bars3Icon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  MicrophoneIcon,
  PencilSquareIcon,
  SparklesIcon,
  XMarkIcon,
} from 'react-native-heroicons/outline';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AI_CHAT_SEARCH_MAX_LENGTH,
  AI_MESSAGE_MAX_LENGTH,
  AI_REPORT_DETAILS_MAX_LENGTH,
} from '../constants/inputLimits';
import { trackEvent } from '../services/analytics';
import { fetchDaySketchSummary, fetchPlaceholderAiReply, fetchWeekSketchSummary } from '../services/aiAssistant';
import { AiRequestError } from '../services/aiClient';
import { getLockedFeatureCopy } from '../services/monetization';
import {
  buildAiReportFallbackMailto,
  getAiReportSupportEmail,
  submitAiReport,
  type AiReportReason,
} from '../services/aiReport';
import { captureVoiceTranscript, isVoiceCaptureError, isVoiceCaptureSupported } from '../services/voiceTaskAssistant';
import {
  getOneTimeTasksForDateFromState,
  getResolvedDailyTasksForDateFromState,
  useAppStore,
} from '../store/AppStore';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';
import { addDays, startOfWeekMonday, toDateISO } from '../utils/date';
import { getCompletedTaskCountForDate } from '../utils/taskStats';
import { useBlurActiveElementOnWeb } from '../utils/webFocus';

const PROMPT_CARDS = ['summarize my day', 'summarize my week', 'summarize my highlights of the week', 'help with a task'];
const COMPOSER_BOTTOM_OFFSET = 3;
const COMPOSER_MIN_HEIGHT = 52;
const CHAT_BOTTOM_GAP = 10;
const COMPOSER_VERTICAL_SPACE = COMPOSER_MIN_HEIGHT + 10;
const AI_REPORT_REASONS: Array<{ value: AiReportReason; label: string }> = [
  { value: 'unsafe', label: 'Unsafe advice' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'hate', label: 'Hate content' },
  { value: 'sexual', label: 'Sexual content' },
  { value: 'violence', label: 'Violence' },
  { value: 'misinformation', label: 'Incorrect info' },
  { value: 'other', label: 'Other' },
];

type AiReportTarget = {
  assistantMessage: string;
  userMessageContext?: string;
  conversationId?: string;
  messageId?: string;
};

function buildNewChatTitle(existingCount: number): string {
  return `New chat ${existingCount + 1}`;
}

type SummaryPromptKind = 'day' | 'week' | 'week-highlights';

function detectSummaryPrompt(message: string): SummaryPromptKind | null {
  const normalized = message.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const asksSummary = /\b(summary|summarize|recap|review|how am i doing|how did i do)\b/.test(normalized);
  if (!asksSummary) {
    return null;
  }

  const mentionsWeek = /\b(week|weekly)\b/.test(normalized);
  const mentionsHighlights = /\b(highlight|highlights|best parts?|wins?)\b/.test(normalized);
  if (mentionsWeek && mentionsHighlights) {
    return 'week-highlights';
  }
  if (mentionsWeek) {
    return 'week';
  }
  return 'day';
}

function isTaskHelpPrompt(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (normalized === 'help with a task') {
    return true;
  }

  const asksHelp = /\b(help|stuck|start|first step|next step|where do i start)\b/.test(normalized);
  const mentionsTask = /\b(task|tasks|todo|to-do)\b/.test(normalized);
  return asksHelp && mentionsTask;
}

function formatWeekRange(weekStart: Date): string {
  const weekEnd = addDays(weekStart, 6);
  const startLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(weekStart);
  const endLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(weekEnd);
  return `${startLabel} - ${endLabel}`;
}

type AiAssistantScreenProps = {
  scrollToTopSignal?: number;
  footerOpenSignal?: number;
};

export function AiAssistantScreen({ scrollToTopSignal = 0, footerOpenSignal = 0 }: AiAssistantScreenProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const {
    state,
    appendAiTaskChatMessage,
    canShowFullScreenPaywall,
    canShowInlinePaywall,
    canUseFeature,
    ensureAiTaskChat,
    getActiveAiTaskChat,
    queuePaywallPrompt,
    setActiveAiTask,
  } = useAppStore();

  const fontFamily = state.settings.typographyFontFamily;
  const [draftMessage, setDraftMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceStatusMessage, setVoiceStatusMessage] = useState('');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [reportTarget, setReportTarget] = useState<AiReportTarget | null>(null);
  const [reportReason, setReportReason] = useState<AiReportReason>('unsafe');
  const [reportDetails, setReportDetails] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  useBlurActiveElementOnWeb(isMenuOpen);
  const searchInputRef = useRef<TextInput>(null);
  const voiceCaptureAbortControllerRef = useRef<AbortController | null>(null);
  const chatScrollRef = useRef<ScrollView>(null);
  const voiceStatusOpacity = useRef(new Animated.Value(0)).current;
  const voiceStatusTranslateY = useRef(new Animated.Value(4)).current;
  const voiceStatusDismissTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceStatusRequestRef = useRef(0);
  const hasAskedInSessionRef = useRef(false);
  const lastHandledFooterOpenSignalRef = useRef(0);
  const lastAutoScrollChatKeyRef = useRef<string | null>(null);
  const [showDefaultBeforeFirstAsk, setShowDefaultBeforeFirstAsk] = useState(false);

  const chats = useMemo(
    () => Object.values(state.aiTaskChats).sort((left, right) => (left.updatedAtISO > right.updatedAtISO ? -1 : 1)),
    [state.aiTaskChats]
  );

  const filteredChats = useMemo(() => {
    const query = chatSearch.trim().toLowerCase();
    if (query.length === 0) {
      return chats;
    }
    return chats.filter((chat) => {
      const inTitle = chat.taskTitle.toLowerCase().includes(query);
      const inMessages = chat.messages.some((message) => message.content.toLowerCase().includes(query));
      return inTitle || inMessages;
    });
  }, [chatSearch, chats]);

  const activeChat = getActiveAiTaskChat();
  const activeMessages = activeChat?.messages ?? [];
  const isAiLocked = state.monetization.planTier === 'free';
  const aiLockedCopy = getLockedFeatureCopy('ai_coach');
  const viewportWidth = width > 0 ? width : 390;
  const drawerWidth = Math.max(284, Math.min(328, Math.floor(viewportWidth * 0.66)));
  const shouldShowChat = !isAiLocked && !showDefaultBeforeFirstAsk && activeMessages.length > 0;
  const keyboardVerticalOffset = 0;

  const scrollToLatestMessage = (animated: boolean) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        chatScrollRef.current?.scrollToEnd({ animated });
      });
    });
  };

  useEffect(() => {
    return () => {
      voiceCaptureAbortControllerRef.current?.abort();
      voiceCaptureAbortControllerRef.current = null;
      if (voiceStatusDismissTimeoutRef.current) {
        clearTimeout(voiceStatusDismissTimeoutRef.current);
        voiceStatusDismissTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (scrollToTopSignal <= 0) {
      return;
    }
    if (isAiLocked || showDefaultBeforeFirstAsk || activeMessages.length === 0) {
      return;
    }
    scrollToLatestMessage(false);
  }, [activeMessages.length, isAiLocked, scrollToTopSignal, showDefaultBeforeFirstAsk]);

  useEffect(() => {
    if (isAiLocked) {
      setShowDefaultBeforeFirstAsk(false);
      hasAskedInSessionRef.current = false;
      return;
    }

    if (!hasAskedInSessionRef.current) {
      setShowDefaultBeforeFirstAsk(true);
    }
  }, [isAiLocked]);

  useEffect(() => {
    if (footerOpenSignal <= lastHandledFooterOpenSignalRef.current) {
      return;
    }
    lastHandledFooterOpenSignalRef.current = footerOpenSignal;

    if (isAiLocked) {
      return;
    }

    if (!hasAskedInSessionRef.current) {
      setShowDefaultBeforeFirstAsk(true);
      return;
    }

    if (activeMessages.length > 0 && !showDefaultBeforeFirstAsk) {
      scrollToLatestMessage(false);
    }
  }, [activeMessages.length, footerOpenSignal, isAiLocked, showDefaultBeforeFirstAsk]);

  useEffect(() => {
    if (isAiLocked || showDefaultBeforeFirstAsk) {
      lastAutoScrollChatKeyRef.current = null;
      return;
    }

    const chatKey = activeChat ? `${activeChat.taskId}:${activeMessages.length}` : null;
    if (!chatKey || chatKey === lastAutoScrollChatKeyRef.current || activeMessages.length === 0) {
      return;
    }

    lastAutoScrollChatKeyRef.current = chatKey;
    scrollToLatestMessage(true);
  }, [activeChat, activeMessages.length, isAiLocked, showDefaultBeforeFirstAsk]);

  const clearVoiceStatusDismissTimeout = () => {
    if (voiceStatusDismissTimeoutRef.current) {
      clearTimeout(voiceStatusDismissTimeoutRef.current);
      voiceStatusDismissTimeoutRef.current = null;
    }
  };

  const animateVoiceStatusIn = () => {
    voiceStatusOpacity.stopAnimation();
    voiceStatusTranslateY.stopAnimation();
    voiceStatusOpacity.setValue(0);
    voiceStatusTranslateY.setValue(4);
    Animated.parallel([
      Animated.timing(voiceStatusOpacity, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(voiceStatusTranslateY, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();
  };

  const animateVoiceStatusOut = (requestId: number) => {
    voiceStatusOpacity.stopAnimation();
    voiceStatusTranslateY.stopAnimation();
    Animated.parallel([
      Animated.timing(voiceStatusOpacity, {
        toValue: 0,
        duration: 220,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(voiceStatusTranslateY, {
        toValue: 10,
        duration: 220,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (!finished) {
        return;
      }
      if (voiceStatusRequestRef.current === requestId) {
        setVoiceStatusMessage('');
      }
    });
  };

  const showVoiceStatus = (message: string, autoDismissMs?: number) => {
    voiceStatusRequestRef.current += 1;
    const requestId = voiceStatusRequestRef.current;
    clearVoiceStatusDismissTimeout();
    setVoiceStatusMessage(message);
    animateVoiceStatusIn();

    if (autoDismissMs && autoDismissMs > 0) {
      voiceStatusDismissTimeoutRef.current = setTimeout(() => {
        if (voiceStatusRequestRef.current !== requestId) {
          return;
        }
        animateVoiceStatusOut(requestId);
      }, autoDismissMs);
    }
  };

  const hideVoiceStatus = () => {
    voiceStatusRequestRef.current += 1;
    const requestId = voiceStatusRequestRef.current;
    clearVoiceStatusDismissTimeout();
    animateVoiceStatusOut(requestId);
  };

  const openDrawer = () => {
    setIsMenuOpen(true);
  };

  const closeDrawer = () => {
    setIsMenuOpen(false);
    setIsSearchOpen(false);
  };

  const gateAiCoach = (screen: string = 'ai_assistant'): boolean => {
    const now = new Date();
    const gate = canUseFeature('ai_coach', now);
    if (!isAiLocked && gate.allowed) {
      return true;
    }

    const nowISO = now.toISOString();
    trackEvent('feature_gate_hit', {
      feature_key: 'ai_coach',
      used: gate.used,
      limit: gate.limit,
      screen,
    });

    if (isAiLocked) {
      queuePaywallPrompt({
        source: 'limit',
        surface: 'fullscreen',
        featureKey: 'ai_coach',
        screen,
        requestedAtISO: nowISO,
      });
    } else if (canShowFullScreenPaywall(nowISO)) {
      queuePaywallPrompt({
        source: 'limit',
        surface: 'fullscreen',
        featureKey: 'ai_coach',
        screen,
        requestedAtISO: nowISO,
      });
    } else if (canShowInlinePaywall(nowISO)) {
      queuePaywallPrompt({
        source: 'limit',
        surface: 'inline',
        featureKey: 'ai_coach',
        screen,
        requestedAtISO: nowISO,
      });
    } else {
      showVoiceStatus(aiLockedCopy.title, 2600);
    }

    return false;
  };

  const onLockedSurfaceTap = (surfaceId: string, screen: string): void => {
    trackEvent('locked_surface_tapped', {
      surface_id: surfaceId,
      feature_key: 'ai_coach',
      screen,
    });
    void gateAiCoach(screen);
  };

  const openUpgradeFromTopBanner = () => {
    onLockedSurfaceTap('ai_top_banner_locked', 'ai_assistant_top_banner');
  };

  const getAiErrorMessage = (error: unknown, fallback: string): string => {
    if (error instanceof AiRequestError) {
      if (error.status === 401) {
        return 'AI requires an active account session. Please sign in again.';
      }
      if (error.status === 403) {
        return aiLockedCopy.title;
      }
    }
    if (error instanceof Error && error.message.trim().length > 0) {
      return error.message.trim();
    }
    return fallback;
  };

  const openSearch = () => {
    setIsSearchOpen(true);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
  };

  const createNewChat = () => {
    const taskId = `ask-pace-${Date.now()}`;
    ensureAiTaskChat({
      taskId,
      taskTitle: buildNewChatTitle(chats.length),
      taskType: 'daily',
    });
    setShowDefaultBeforeFirstAsk(false);
    setActiveAiTask(taskId);
    setDraftMessage('');
    setChatSearch('');
    setIsSearchOpen(false);
    closeDrawer();
  };

  const selectChat = (taskId: string) => {
    setShowDefaultBeforeFirstAsk(false);
    setActiveAiTask(taskId);
    closeDrawer();
  };

  const sendMessage = () => {
    if (isSending || isListening) {
      return;
    }

    const message = draftMessage.trim();
    if (message.length === 0) {
      return;
    }
    if (!gateAiCoach()) {
      return;
    }

    const shouldStartFreshSessionChat = showDefaultBeforeFirstAsk && !hasAskedInSessionRef.current;
    const currentChat = shouldStartFreshSessionChat ? undefined : activeChat;
    const chatTaskId = currentChat?.taskId ?? `ask-pace-${Date.now()}`;
    const chatTitle = currentChat?.taskTitle ?? buildNewChatTitle(chats.length);
    const chatTaskType = currentChat?.taskType ?? 'daily';
    const chatTaskDateISO = currentChat?.taskDateISO;
    const history = (currentChat?.messages ?? [])
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role,
        content: message.content,
      }));

    hasAskedInSessionRef.current = true;
    setShowDefaultBeforeFirstAsk(false);

    if (!currentChat) {
      ensureAiTaskChat({
        taskId: chatTaskId,
        taskTitle: chatTitle,
        taskType: 'daily',
      });
      setActiveAiTask(chatTaskId);
    }

    appendAiTaskChatMessage({
      taskId: chatTaskId,
      role: 'user',
      content: message,
    });
    setDraftMessage('');
    setIsSending(true);

    void (async () => {
      try {
        const isGeneralAskChat = chatTaskId.startsWith('ask-pace-');
        const summaryPrompt = isGeneralAskChat ? detectSummaryPrompt(message) : null;
        const taskHelpPrompt = isGeneralAskChat ? isTaskHelpPrompt(message) : false;
        let response: string;

        if (summaryPrompt === 'day') {
          const todayISO = toDateISO(new Date());
          const dayLog = state.logsByDate[todayISO];
          const dailyTasks = getResolvedDailyTasksForDateFromState(state, todayISO);
          const oneTimeTasks = getOneTimeTasksForDateFromState(state, todayISO);
          response = await fetchDaySketchSummary({
            dateISO: todayISO,
            completedTaskCount: getCompletedTaskCountForDate(state, todayISO),
            totalTaskCount: dailyTasks.length + oneTimeTasks.length,
            dailyTaskCount: dailyTasks.length,
            oneTimeTaskCount: oneTimeTasks.length,
            highlight: dayLog?.dayHighlight,
            challenge: dayLog?.dayWentPoorly,
          });
        } else if (summaryPrompt === 'week' || summaryPrompt === 'week-highlights') {
          const weekStart = startOfWeekMonday(new Date());
          const weekDayISOs = Array.from({ length: 7 }, (_, index) => toDateISO(addDays(weekStart, index)));
          const highlightSnippets = weekDayISOs
            .map((dateISO) => state.logsByDate[dateISO]?.dayHighlight?.trim() ?? '')
            .filter((value) => value.length > 0)
            .slice(0, 4);
          const challengeSnippets =
            summaryPrompt === 'week-highlights'
              ? []
              : weekDayISOs
                  .map((dateISO) => state.logsByDate[dateISO]?.dayWentPoorly?.trim() ?? '')
                  .filter((value) => value.length > 0)
                  .slice(0, 4);
          const daysWithHighlights = weekDayISOs.reduce(
            (count, dateISO) => count + (state.logsByDate[dateISO]?.dayHighlight ? 1 : 0),
            0
          );
          const daysWithChallenges =
            summaryPrompt === 'week-highlights'
              ? 0
              : weekDayISOs.reduce(
                  (count, dateISO) => count + (state.logsByDate[dateISO]?.dayWentPoorly ? 1 : 0),
                  0
                );

          response = await fetchWeekSketchSummary({
            weekLabel: formatWeekRange(weekStart),
            completedTaskCount: weekDayISOs.reduce(
              (count, dateISO) => count + getCompletedTaskCountForDate(state, dateISO),
              0
            ),
            daysWithHighlights,
            daysWithChallenges,
            highlightSnippets,
            challengeSnippets,
          });
        } else {
          let requestMode: 'general' | 'task' = isGeneralAskChat ? 'general' : 'task';
          let requestTaskTitle = chatTitle;
          let requestMessage = message;

          if (taskHelpPrompt) {
            const todayISO = toDateISO(new Date());
            const dayLog = state.logsByDate[todayISO];
            const dailyTasks = getResolvedDailyTasksForDateFromState(state, todayISO);
            const oneTimeTasks = getOneTimeTasksForDateFromState(state, todayISO);

            const pendingTaskTitles = [
              ...dailyTasks
                .filter((task) => (dayLog?.dailyTaskStates[task.id] ?? 'default') === 'default')
                .map((task) => task.title),
              ...oneTimeTasks
                .filter((task) => (dayLog?.oneTimeTaskStates[task.id] ?? 'default') === 'default')
                .map((task) => task.title),
            ].slice(0, 6);

            requestMode = 'task';
            requestTaskTitle = pendingTaskTitles[0] ?? 'Current tasks';
            requestMessage =
              pendingTaskTitles.length > 0
                ? `${message}\nToday pending tasks: ${pendingTaskTitles.join(', ')}.\nGive one concrete next step.`
                : `${message}\nNo pending tasks are listed right now. Give one concrete next step to regain momentum.`;
          }

          response = await fetchPlaceholderAiReply({
            taskTitle: requestTaskTitle,
            taskType: chatTaskType,
            taskDateISO: chatTaskDateISO,
            message: requestMessage,
            history,
            mode: requestMode,
          });
        }

        appendAiTaskChatMessage({
          taskId: chatTaskId,
          role: 'assistant',
          content: response,
        });
        if (state.monetization.planTier !== 'free') {
          trackEvent('pro_feature_used', {
            feature_key: 'ai_coach',
            tier: state.monetization.planTier,
          });
        }
      } catch (error) {
        if (error instanceof AiRequestError && error.status === 403) {
          void gateAiCoach('ai_assistant_send');
          showVoiceStatus(aiLockedCopy.title, 2600);
          return;
        }
        const message = getAiErrorMessage(error, 'Could not fetch an AI reply right now.');
        appendAiTaskChatMessage({
          taskId: chatTaskId,
          role: 'assistant',
          content: message,
        });
        showVoiceStatus(message, 3200);
      } finally {
        setIsSending(false);
      }
    })();
  };

  const captureVoiceMessage = async () => {
    if (isListening || isSending) {
      return;
    }
    if (isAiLocked) {
      onLockedSurfaceTap('ai_voice_button_locked', 'ai_assistant_voice');
      return;
    }

    if (!isVoiceCaptureSupported()) {
      showVoiceStatus('Voice input is unavailable on this device.');
      return;
    }

    const voiceCaptureAbortController = new AbortController();
    voiceCaptureAbortControllerRef.current = voiceCaptureAbortController;
    setIsListening(true);
    showVoiceStatus('Listening...');

    try {
      const transcript = (await captureVoiceTranscript({ signal: voiceCaptureAbortController.signal })).trim();
      if (!transcript) {
        showVoiceStatus('No speech detected. Try again.');
        return;
      }

      setDraftMessage((previousDraft) => {
        const trimmedDraft = previousDraft.trim();
        if (!trimmedDraft) {
          return transcript;
        }
        return `${trimmedDraft} ${transcript}`;
      });
      hideVoiceStatus();
    } catch (error) {
      if (isVoiceCaptureError(error) && error.code === 'aborted') {
        showVoiceStatus('Listening stopped.', 2000);
      } else if (isVoiceCaptureError(error) && error.code === 'no-speech') {
        showVoiceStatus('No speech detected. Try again.');
      } else {
        const message = error instanceof Error ? error.message : 'Could not capture voice input.';
        showVoiceStatus(message);
      }
    } finally {
      if (voiceCaptureAbortControllerRef.current === voiceCaptureAbortController) {
        voiceCaptureAbortControllerRef.current = null;
      }
      setIsListening(false);
    }
  };

  const stopVoiceMessageCapture = () => {
    voiceCaptureAbortControllerRef.current?.abort();
  };

  const closeReportModal = () => {
    if (isSubmittingReport) {
      return;
    }
    setReportTarget(null);
    setReportDetails('');
    setReportReason('unsafe');
  };

  const openReportModal = (messageIndex: number) => {
    const targetMessage = activeMessages[messageIndex];
    if (!targetMessage || targetMessage.role !== 'assistant') {
      return;
    }

    const previousUserMessage = [...activeMessages.slice(0, messageIndex)]
      .reverse()
      .find((item) => item.role === 'user')?.content;

    setReportTarget({
      assistantMessage: targetMessage.content,
      userMessageContext: previousUserMessage,
      conversationId: activeChat?.taskId,
      messageId: targetMessage.id,
    });
    setReportReason('unsafe');
    setReportDetails('');
  };

  const openReportFallbackEmail = async (payload: {
    reason: AiReportReason;
    assistantMessage: string;
    userMessageContext?: string;
    conversationId?: string;
    messageId?: string;
  }) => {
    const supportEmail = getAiReportSupportEmail();
    if (!supportEmail) {
      Alert.alert('Could not open email', 'Support email is not configured.');
      return;
    }

    const mailtoUrl = buildAiReportFallbackMailto(
      {
        ...payload,
        screen: 'ai_assistant',
        appVersion: process.env.EXPO_PUBLIC_APP_VERSION ?? 'unknown',
        platform: Platform.OS,
      },
      supportEmail
    );

    const canOpen = await Linking.canOpenURL(mailtoUrl);
    if (!canOpen) {
      Alert.alert('Could not open email', 'No email app is available on this device.');
      return;
    }
    await Linking.openURL(mailtoUrl);
  };

  const submitReport = async () => {
    if (!reportTarget || isSubmittingReport) {
      return;
    }

    const contextParts = [
      reportTarget.userMessageContext,
      reportDetails.trim() ? `Reporter note: ${reportDetails.trim()}` : undefined,
    ].filter((value): value is string => Boolean(value));

    const payload = {
      reason: reportReason,
      assistantMessage: reportTarget.assistantMessage,
      userMessageContext: contextParts.length > 0 ? contextParts.join('\n\n') : undefined,
      conversationId: reportTarget.conversationId,
      messageId: reportTarget.messageId,
    };

    setIsSubmittingReport(true);
    try {
      const { reportId } = await submitAiReport({
        ...payload,
        screen: 'ai_assistant',
        appVersion: process.env.EXPO_PUBLIC_APP_VERSION ?? 'unknown',
        platform: Platform.OS,
      });

      trackEvent('ai_report_submitted', {
        reason: reportReason,
        report_id: reportId,
      });
      setReportTarget(null);
      setReportDetails('');
      setReportReason('unsafe');
      Alert.alert('Report submitted', 'Thanks. We logged this report for review.');
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'Could not submit report right now.';

      trackEvent('ai_report_failed', {
        reason: reportReason,
        error: message,
      });

      const supportEmail = getAiReportSupportEmail();
      if (supportEmail) {
        Alert.alert('Could not submit report', message, [
          {
            text: 'Cancel',
            style: 'cancel',
          },
          {
            text: 'Email fallback',
            onPress: () => {
              void openReportFallbackEmail(payload);
            },
          },
        ]);
      } else {
        Alert.alert('Could not submit report', message);
      }
    } finally {
      setIsSubmittingReport(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboardAvoiding}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={keyboardVerticalOffset}
      >
        <View style={styles.screen}>
          <View style={styles.headerCluster}>
            <Pressable onPress={openDrawer} style={styles.headerMenuButton} hitSlop={14}>
              <Bars3Icon color={colors.textPrimary} size={23} strokeWidth={2.15} />
            </Pressable>
          </View>

          <View style={styles.mainBody}>
            {isAiLocked ? (
              <View style={styles.lockedOnlyWrap}>
                <Text style={[styles.lockedOnlyTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  AI Coach is available on Pro.
                </Text>
                <Text style={[styles.lockedOnlyBody, { fontFamily }]}>{aiLockedCopy.body}</Text>
                <Pressable
                  onPress={openUpgradeFromTopBanner}
                  style={styles.lockedOnlyCtaButton}
                  accessibilityRole="button"
                  accessibilityLabel="Upgrade to Pro to enable AI Coach."
                >
                  <Text style={[styles.lockedOnlyCtaText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                    Upgrade to Pro
                  </Text>
                </Pressable>
              </View>
            ) : shouldShowChat ? (
              <ScrollView
                ref={chatScrollRef}
                style={styles.chatScroll}
                contentContainerStyle={[
                  styles.chatScrollContent,
                  {
                    paddingBottom: CHAT_BOTTOM_GAP,
                  },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {activeMessages.map((message, index) => {
                  const isUserMessage = message.role === 'user';
                  return (
                    <View
                      key={message.id}
                      style={[
                        styles.messageBubble,
                        isUserMessage ? styles.messageBubbleUser : styles.messageBubbleAssistant,
                      ]}
                    >
                      <Text
                        style={[
                          styles.messageText,
                          isUserMessage ? styles.messageTextUser : styles.messageTextAssistant,
                          { fontFamily },
                        ]}
                      >
                        {message.content}
                      </Text>
                      {!isUserMessage ? (
                        <Pressable
                          onPress={() => openReportModal(index)}
                          style={styles.reportActionButton}
                          hitSlop={8}
                        >
                          <Text style={[styles.reportActionText, { fontFamily }]}>Report</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={styles.centerWrap}>
                <Text style={[styles.promptTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  What can I help with?
                </Text>
                <View style={styles.cardsGrid}>
                  {PROMPT_CARDS.map((cardTitle) => (
                    <Pressable
                      key={cardTitle}
                      onPress={() => setDraftMessage(cardTitle)}
                      style={styles.promptCard}
                      accessibilityRole="button"
                      accessibilityLabel={`Prompt: ${cardTitle}`}
                    >
                      <Text style={[styles.promptCardText, { fontFamily }]}>{cardTitle}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>

          {!isAiLocked ? (
            <View style={styles.composerBlock}>
              <View style={styles.composerWrap}>
                <View style={styles.inputWrap}>
                  <TextInput
                    value={draftMessage}
                    onChangeText={setDraftMessage}
                    editable={!isSending && !isListening}
                    placeholder={isSending ? 'Sending...' : isListening ? 'Listening...' : 'Ask anything'}
                    maxLength={AI_MESSAGE_MAX_LENGTH}
                    placeholderTextColor={colors.textSecondary}
                    style={[styles.input, { fontFamily }]}
                    returnKeyType="send"
                    onFocus={() => scrollToLatestMessage(true)}
                    onSubmitEditing={sendMessage}
                  />
                  {isListening ? (
                    <Pressable onPress={stopVoiceMessageCapture} style={styles.micCancelButton}>
                      <XMarkIcon color={colors.textOnDanger} size={21} strokeWidth={2.4} />
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={() => {
                        void captureVoiceMessage();
                      }}
                      disabled={isSending}
                      style={[styles.micButton, isSending && styles.micButtonDisabled]}
                    >
                      <MicrophoneIcon color={colors.textPrimary} size={21} strokeWidth={2.1} />
                    </Pressable>
                  )}
                  <Pressable
                    onPress={sendMessage}
                    disabled={isSending || isListening || draftMessage.trim().length === 0}
                    style={[
                      styles.sendButton,
                      (isSending || isListening || draftMessage.trim().length === 0) && styles.sendButtonDisabled,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Send message"
                  >
                    <ArrowUpIcon color={colors.textOnAccent} size={20} strokeWidth={2.5} />
                  </Pressable>
                </View>
              </View>
              {voiceStatusMessage.length > 0 ? (
                <Animated.View
                  style={[
                    styles.voiceStatusWrap,
                    {
                      opacity: voiceStatusOpacity,
                      transform: [{ translateY: voiceStatusTranslateY }],
                    },
                  ]}
                >
                  <Text style={[styles.voiceStatusText, { fontFamily }]}>{voiceStatusMessage}</Text>
                </Animated.View>
              ) : null}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      <Modal
        visible={Boolean(reportTarget)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeReportModal}
      >
        <View style={styles.reportModalBackdrop}>
          <View style={styles.reportModalCard}>
            <Text style={[styles.reportModalTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
              Report AI response
            </Text>
            <Text style={[styles.reportModalBody, { fontFamily }]}>
              Tell us what is wrong with this response. This report is sent in-app without leaving Pace.
            </Text>

            <View style={styles.reportReasonWrap}>
              {AI_REPORT_REASONS.map((option) => {
                const selected = reportReason === option.value;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => setReportReason(option.value)}
                    style={[styles.reportReasonChip, selected && styles.reportReasonChipSelected]}
                  >
                    <Text
                      style={[
                        styles.reportReasonChipText,
                        selected && styles.reportReasonChipTextSelected,
                        { fontFamily },
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              value={reportDetails}
              onChangeText={setReportDetails}
              editable={!isSubmittingReport}
              style={[styles.reportDetailsInput, { fontFamily }]}
              multiline
              maxLength={AI_REPORT_DETAILS_MAX_LENGTH}
              placeholder="Optional details (what happened?)"
              placeholderTextColor={colors.textSecondary}
            />

            <View style={styles.reportModalActions}>
              <Pressable onPress={closeReportModal} style={styles.reportModalCancelButton} disabled={isSubmittingReport}>
                <Text style={[styles.reportModalCancelText, { fontFamily }]}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void submitReport()} style={styles.reportModalSubmitButton} disabled={isSubmittingReport}>
                <Text style={[styles.reportModalSubmitText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  {isSubmittingReport ? 'Submitting...' : 'Submit report'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={isMenuOpen} transparent animationType="fade" statusBarTranslucent onRequestClose={closeDrawer}>
        <View style={styles.modalRoot}>
          <Pressable style={styles.drawerBackdrop} onPress={closeDrawer} />
          <View
            style={[
              styles.drawerPanel,
              {
                width: drawerWidth,
                paddingTop: insets.top + 6,
                paddingBottom: Math.max(insets.bottom, 10),
              },
            ]}
          >
            <View style={styles.drawerTopRow}>
              <View style={styles.logoGlyphWrap}>
                <SparklesIcon color={colors.textPrimary} size={20} strokeWidth={2.2} />
              </View>
              <Pressable onPress={closeDrawer} style={styles.drawerPlainIconButton} hitSlop={14}>
                <XMarkIcon color={colors.textSecondary} size={24} strokeWidth={2.2} />
              </Pressable>
            </View>

            <Pressable onPress={createNewChat} style={styles.menuRow}>
              <PencilSquareIcon color={colors.textPrimary} size={20} strokeWidth={2.1} />
              <Text style={[styles.menuRowText, { fontFamily }]}>New chat</Text>
            </Pressable>

            <Pressable onPress={openSearch} style={styles.menuRow}>
              <MagnifyingGlassIcon color={colors.textPrimary} size={20} strokeWidth={2.0} />
              <Text style={[styles.menuRowText, { fontFamily }]}>Search chat</Text>
            </Pressable>

            {isSearchOpen || chatSearch.trim().length > 0 ? (
              <View style={styles.searchInlineWrap}>
                <MagnifyingGlassIcon color={colors.textSecondary} size={16} strokeWidth={2.1} />
                <TextInput
                  ref={searchInputRef}
                  value={chatSearch}
                  onChangeText={setChatSearch}
                  placeholder="Search chats"
                  maxLength={AI_CHAT_SEARCH_MAX_LENGTH}
                  placeholderTextColor={colors.textSecondary}
                  style={[styles.searchInlineInput, { fontFamily }]}
                />
                {chatSearch.trim().length > 0 ? (
                  <Pressable onPress={() => setChatSearch('')} style={styles.searchClearButton}>
                    <XMarkIcon color={colors.textSecondary} size={16} strokeWidth={2.3} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            <View style={styles.chatsHeadingRow}>
              <Text style={[styles.menuChatsTitle, { fontFamily }]}>My chats</Text>
            </View>

            <ScrollView style={styles.historyList} contentContainerStyle={styles.historyListContent} showsVerticalScrollIndicator={false}>
              {filteredChats.length === 0 ? (
                <Text style={[styles.emptyHistoryText, { fontFamily }]}>No chats yet</Text>
              ) : (
                filteredChats.map((chat) => {
                  const isActive = activeChat?.taskId === chat.taskId;
                  return (
                    <Pressable
                      key={chat.taskId}
                      onPress={() => selectChat(chat.taskId)}
                      style={[styles.historyItem, isActive && styles.historyItemActive]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.historyText,
                          isActive && styles.historyTextActive,
                          { fontFamily: fontWeightFamily(fontFamily, isActive ? 'semiBold' : 'regular') },
                        ]}
                      >
                        {chat.taskTitle}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            <View style={styles.drawerFooter}>
              <View style={styles.userAvatar}>
                <Text style={[styles.userAvatarText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>SP</Text>
              </View>
              <View>
                <Text style={[styles.userNameText, { fontFamily }]}>User</Text>
                <Text style={[styles.userTierText, { fontFamily }]}>Plus</Text>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    keyboardAvoiding: {
      flex: 1,
    },
    screen: {
      flex: 1,
      paddingHorizontal: 16,
      paddingBottom: 0,
      position: 'relative',
    },
    headerCluster: {
      position: 'absolute',
      top: 4,
      right: 16,
      zIndex: 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    headerMenuButton: {
      width: 30,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mainBody: {
      flex: 1,
    },
    lockedOnlyWrap: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      gap: 8,
    },
    lockedOnlyTitle: {
      color: colors.textPrimary,
      fontSize: 24,
      lineHeight: 30,
      textAlign: 'center',
    },
    lockedOnlyBody: {
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
    },
    lockedOnlyCtaButton: {
      marginTop: 6,
      minHeight: 44,
      borderRadius: 12,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 14,
    },
    lockedOnlyCtaText: {
      color: colors.textOnAccent,
      fontSize: 14,
      lineHeight: 18,
    },
    lockedTopBanner: {
      marginTop: 8,
      marginBottom: 12,
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      gap: 6,
    },
    lockedTopBannerPill: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    lockedTopBannerPillText: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    lockedTopBannerTitle: {
      color: colors.textPrimary,
      fontSize: 18,
      lineHeight: 24,
    },
    lockedTopBannerBody: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    lockedTopBannerCta: {
      color: colors.accent,
      fontSize: 13,
      marginTop: 1,
    },
    centerWrap: {
      flex: 1,
      justifyContent: 'center',
      marginTop: -18,
    },
    lockedHeroCard: {
      marginBottom: 14,
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      gap: 6,
    },
    lockedHeroPill: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    lockedHeroPillText: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    lockedHeroTitle: {
      color: colors.textPrimary,
      fontSize: 18,
      lineHeight: 24,
    },
    lockedHeroBody: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 19,
    },
    lockedHeroCta: {
      color: colors.accent,
      fontSize: 13,
      marginTop: 2,
    },
    promptTitle: {
      textAlign: 'center',
      color: colors.textPrimary,
      fontSize: 30,
      lineHeight: 35,
      marginBottom: 18,
    },
    cardsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      rowGap: 14,
    },
    promptCard: {
      width: '48%',
      minHeight: 96,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    promptCardLocked: {
      backgroundColor: colors.surfaceSoft,
      borderColor: colors.border,
      gap: 6,
    },
    promptCardText: {
      color: colors.textPrimary,
      fontSize: 16,
      lineHeight: 22,
      textAlign: 'center',
    },
    chatScroll: {
      flex: 1,
    },
    chatScrollContent: {
      gap: 10,
      paddingHorizontal: 4,
      paddingTop: 8,
    },
    messageBubble: {
      maxWidth: '86%',
      borderRadius: 18,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderWidth: 1,
    },
    messageBubbleUser: {
      alignSelf: 'flex-end',
      backgroundColor: colors.accent,
      borderColor: colors.accent,
      borderTopRightRadius: 10,
    },
    messageBubbleAssistant: {
      alignSelf: 'flex-start',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderTopLeftRadius: 10,
    },
    messageText: {
      fontSize: 15,
      lineHeight: 22,
    },
    messageTextUser: {
      color: colors.textOnAccent,
    },
    messageTextAssistant: {
      color: colors.textPrimary,
    },
    reportActionButton: {
      marginTop: 8,
      alignSelf: 'flex-end',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 8,
      backgroundColor: colors.surfaceSoft,
    },
    reportActionText: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 14,
    },
    composerWrap: {
      minHeight: COMPOSER_MIN_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
    },
    composerBlock: {
      minHeight: COMPOSER_VERTICAL_SPACE,
      paddingHorizontal: 4,
      paddingTop: 4,
      paddingBottom: COMPOSER_BOTTOM_OFFSET,
      gap: 6,
    },
    lockedComposerHint: {
      minHeight: 30,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    lockedComposerHintText: {
      color: colors.textSecondary,
      fontSize: 12,
    },
    inputWrap: {
      flex: 1,
      minHeight: 52,
      borderRadius: 26,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: 12,
      paddingRight: 8,
      gap: 6,
    },
    input: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 15,
      lineHeight: 22,
      paddingHorizontal: 0,
      paddingVertical: 10,
    },
    micButton: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceSoft,
    },
    micCancelButton: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.danger,
    },
    micButtonDisabled: {
      opacity: 0.45,
    },
    sendButton: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    sendButtonLocked: {
      backgroundColor: colors.textSecondary,
    },
    sendButtonDisabled: {
      opacity: 0.45,
    },
    voiceStatusText: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 16,
      paddingHorizontal: 8,
    },
    voiceStatusWrap: {
      minHeight: 16,
      justifyContent: 'center',
      paddingHorizontal: 8,
    },
    reportModalBackdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      paddingHorizontal: 16,
      justifyContent: 'center',
    },
    reportModalCard: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: 14,
      gap: 10,
    },
    reportModalTitle: {
      color: colors.textPrimary,
      fontSize: 18,
      lineHeight: 22,
    },
    reportModalBody: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    reportReasonWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    reportReasonChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    reportReasonChipSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    reportReasonChipText: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 14,
    },
    reportReasonChipTextSelected: {
      color: colors.accent,
    },
    reportDetailsInput: {
      minHeight: 90,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      backgroundColor: colors.surfaceSoft,
      color: colors.textPrimary,
      paddingHorizontal: 10,
      paddingVertical: 10,
      textAlignVertical: 'top',
      fontSize: 14,
      lineHeight: 19,
    },
    reportModalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
    },
    reportModalCancelButton: {
      minHeight: 38,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    reportModalCancelText: {
      color: colors.textPrimary,
      fontSize: 13,
    },
    reportModalSubmitButton: {
      minHeight: 38,
      borderRadius: 10,
      backgroundColor: colors.accent,
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    reportModalSubmitText: {
      color: colors.textOnAccent,
      fontSize: 13,
    },
    modalRoot: {
      flex: 1,
      flexDirection: 'row',
      justifyContent: 'flex-end',
    },
    drawerPanel: {
      backgroundColor: colors.surface,
      borderLeftWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 16,
      paddingBottom: 12,
      zIndex: 2,
      elevation: 2,
    },
    drawerBackdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
    },
    drawerTopRow: {
      height: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
      paddingHorizontal: 2,
    },
    logoGlyphWrap: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
    },
    drawerPlainIconButton: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
    },
    menuRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 4,
      borderRadius: 12,
    },
    menuRowText: {
      color: colors.textPrimary,
      fontSize: 16,
      lineHeight: 22,
    },
    searchInlineWrap: {
      marginTop: -2,
      marginBottom: 10,
      minHeight: 38,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
    },
    searchInlineInput: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 15,
      lineHeight: 20,
    },
    searchClearButton: {
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chatsHeadingRow: {
      marginTop: 8,
      marginBottom: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      paddingHorizontal: 2,
    },
    menuChatsTitle: {
      color: colors.textSecondary,
      fontSize: 15,
      lineHeight: 18,
    },
    historyList: {
      flex: 1,
    },
    historyListContent: {
      paddingBottom: 10,
    },
    emptyHistoryText: {
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      paddingHorizontal: 6,
      paddingTop: 4,
    },
    historyItem: {
      minHeight: 39,
      borderRadius: 10,
      justifyContent: 'center',
      paddingHorizontal: 8,
      marginBottom: 2,
    },
    historyItemActive: {
      backgroundColor: colors.surfaceSoft,
    },
    historyText: {
      color: colors.textPrimary,
      fontSize: 14,
      lineHeight: 18,
    },
    historyTextActive: {
      color: colors.textPrimary,
    },
    drawerFooter: {
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    userAvatar: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    userAvatarText: {
      color: '#F6F6F6',
      fontSize: 12,
      lineHeight: 16,
    },
    userNameText: {
      color: colors.textPrimary,
      fontSize: 16,
      lineHeight: 20,
    },
    userTierText: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 16,
    },
  });
}
