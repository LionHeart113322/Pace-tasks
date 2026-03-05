import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
  useWindowDimensions,
} from 'react-native';
import {
  DarkTheme as NavigationDarkTheme,
  DefaultTheme as NavigationDefaultTheme,
  NavigationContainer,
  type NavigationContainerRefWithCurrent,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ClockIcon, HomeIcon, SparklesIcon } from 'react-native-heroicons/outline';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

import { VoiceTaskAssistantFab } from '../components/VoiceTaskAssistantFab';
import { AiAssistantScreen } from '../screens/AiAssistantScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { LegalDocumentScreen } from '../screens/LegalDocumentScreen';
import { NotificationTaskActionScreen } from '../screens/NotificationTaskActionScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { TodayScreen } from '../screens/TodayScreen';
import { colorWithAlpha } from '../theme/shadow';
import { type ThemeColors, useAppTheme } from '../theme/theme';
import { TutorialOverlay } from '../tutorial/postOnboarding/TutorialOverlay';
import { TutorialProvider } from '../tutorial/postOnboarding/TutorialProvider';
import { usePostOnboardingTutorial } from '../tutorial/postOnboarding/usePostOnboardingTutorial';
import type { MainTabParamList, RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const TAB_ORDER: Array<keyof MainTabParamList> = ['History', 'Today', 'AI'];
const TAB_BAR_HEIGHT = Math.round(72 * 0.8);

type AppNavigatorProps = {
  onReady?: () => void;
  navigationRef: NavigationContainerRefWithCurrent<RootStackParamList>;
  onRestartOnboardingForTesting?: () => Promise<void>;
  onRestartTutorialForTesting?: () => Promise<void>;
  onboardingCompletedAtISO?: string;
  tutorialResetToken?: number;
};

type MainTabsProps = {
  onActiveTabChange: (tab: keyof MainTabParamList) => void;
  requestedTab: keyof MainTabParamList | null;
  onRequestedTabHandled: () => void;
};

type TutorialAwareMainTabsContentProps = {
  activeTab: keyof MainTabParamList;
  activeTabHighlightColor: string;
  colors: ThemeColors;
  insets: EdgeInsets;
  width: number;
  pagerRef: React.RefObject<ScrollView | null>;
  styles: ReturnType<typeof createStyles>;
  handleScrollEvent: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  openAiTab: () => void;
  onTabPress: (tabName: keyof MainTabParamList) => void;
  scrollToTopSignalByTab: Record<keyof MainTabParamList, number>;
  aiFooterOpenSignal: number;
};

function TutorialAwareMainTabsContent({
  activeTab,
  activeTabHighlightColor,
  colors,
  insets,
  width,
  pagerRef,
  styles,
  handleScrollEvent,
  openAiTab,
  onTabPress,
  scrollToTopSignalByTab,
  aiFooterOpenSignal,
}: TutorialAwareMainTabsContentProps) {
  const { isInteractionLocked } = usePostOnboardingTutorial();

  return (
    <View style={styles.tabsContainer}>
      <ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        scrollEnabled={!isInteractionLocked}
        bounces={false}
        directionalLockEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={handleScrollEvent}
        scrollEventThrottle={16}
        onScrollEndDrag={handleScrollEvent}
        onMomentumScrollEnd={handleScrollEvent}
        contentOffset={{ x: TAB_ORDER.indexOf('Today') * width, y: 0 }}
        style={styles.pager}
      >
        <View style={[styles.page, { width }]}>
          <HistoryScreen scrollToTopSignal={scrollToTopSignalByTab.History} />
        </View>
        <View style={[styles.page, { width }]}>
          <TodayScreen onOpenAiTab={openAiTab} scrollToTopSignal={scrollToTopSignalByTab.Today} />
        </View>
        <View style={[styles.page, { width }]}>
          <AiAssistantScreen
            scrollToTopSignal={scrollToTopSignalByTab.AI}
            footerOpenSignal={aiFooterOpenSignal}
          />
        </View>
      </ScrollView>

      <View
        style={[
          styles.tabBar,
          {
            height: TAB_BAR_HEIGHT + insets.bottom,
            paddingBottom: insets.bottom,
          },
        ]}
      >
        {TAB_ORDER.map((tabName) => {
          const isActive = tabName === activeTab;
          const iconColor = isActive ? colors.tabActiveFg : colors.tabInactiveFg;
          const iconSize = 19;

          return (
            <Pressable
              key={tabName}
              style={[styles.tabButton, isActive ? { backgroundColor: activeTabHighlightColor } : null]}
              onPress={() => onTabPress(tabName)}
              disabled={isInteractionLocked}
            >
              {tabName === 'History' ? <ClockIcon color={iconColor} size={iconSize} strokeWidth={2.1} /> : null}
              {tabName === 'Today' ? <HomeIcon color={iconColor} size={iconSize} strokeWidth={2.1} /> : null}
              {tabName === 'AI' ? <SparklesIcon color={iconColor} size={iconSize} strokeWidth={2.1} /> : null}
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  {
                    color: iconColor,
                    fontFamily: 'Nunito_500Medium',
                  },
                ]}
              >
                {tabName === 'AI' ? 'Ask Pace' : tabName}
              </Text>
              <View
                style={[
                  styles.tabUnderline,
                  {
                    backgroundColor: iconColor,
                    opacity: isActive ? 0.9 : 0.38,
                  },
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      <VoiceTaskAssistantFab visible={activeTab !== 'AI'} bottomOffset={TAB_BAR_HEIGHT + insets.bottom + 14} />
    </View>
  );
}

function MainTabs({ onActiveTabChange, requestedTab, onRequestedTabHandled }: MainTabsProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const activeTabHighlightColor = React.useMemo(() => colorWithAlpha(colors.tabActiveFg, 0.12), [colors.tabActiveFg]);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pagerRef = React.useRef<ScrollView>(null);
  const [activeTab, setActiveTab] = React.useState<keyof MainTabParamList>('Today');
  const [scrollToTopSignalByTab, setScrollToTopSignalByTab] = React.useState<Record<keyof MainTabParamList, number>>({
    History: 0,
    Today: 0,
    AI: 0,
  });
  const [aiFooterOpenSignal, setAiFooterOpenSignal] = React.useState(0);
  const { getNavigationIntent, acknowledgeNavigationIntent } = usePostOnboardingTutorial();
  const handledIntentIdRef = React.useRef<string | null>(null);

  const resolveTabFromOffset = React.useCallback(
    (offsetX: number) => {
      const rawIndex = width === 0 ? 0 : offsetX / width;
      const clampedIndex = Math.min(Math.max(Math.round(rawIndex), 0), TAB_ORDER.length - 1);
      return TAB_ORDER[clampedIndex];
    },
    [width]
  );

  const scrollToTab = React.useCallback(
    (tabName: keyof MainTabParamList, animated = true) => {
      const index = TAB_ORDER.indexOf(tabName);
      if (index < 0) {
        return;
      }

      pagerRef.current?.scrollTo({ x: index * width, y: 0, animated });
      setActiveTab(tabName);
    },
    [width]
  );

  React.useEffect(() => {
    const index = TAB_ORDER.indexOf(activeTab);
    if (index < 0) {
      return;
    }
    pagerRef.current?.scrollTo({ x: index * width, y: 0, animated: false });
  }, [width]);

  const handleScrollEvent = React.useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const nextTab = resolveTabFromOffset(event.nativeEvent.contentOffset.x);
      if (nextTab !== activeTab) {
        setActiveTab(nextTab);
      }
    },
    [activeTab, resolveTabFromOffset]
  );

  const openAiTab = React.useCallback(() => {
    scrollToTab('AI');
  }, [scrollToTab]);

  const handleTabPress = React.useCallback(
    (tabName: keyof MainTabParamList) => {
      if (tabName === 'AI') {
        setAiFooterOpenSignal((previous) => previous + 1);
      } else {
        setScrollToTopSignalByTab((previous) => ({
          ...previous,
          [tabName]: previous[tabName] + 1,
        }));
      }
      scrollToTab(tabName);
    },
    [scrollToTab]
  );

  React.useEffect(() => {
    onActiveTabChange(activeTab);
  }, [activeTab, onActiveTabChange]);

  React.useEffect(() => {
    if (!requestedTab) {
      return;
    }
    scrollToTab(requestedTab);
    onRequestedTabHandled();
  }, [onRequestedTabHandled, requestedTab, scrollToTab]);

  React.useEffect(() => {
    const intent = getNavigationIntent();
    if (!intent || handledIntentIdRef.current === intent.id) {
      return;
    }

    if (intent.type === 'switch-tab') {
      scrollToTab(intent.tab);
      handledIntentIdRef.current = intent.id;
      acknowledgeNavigationIntent(intent.id);
      return;
    }
  }, [acknowledgeNavigationIntent, getNavigationIntent, scrollToTab]);

  return (
    <TutorialAwareMainTabsContent
      activeTab={activeTab}
      activeTabHighlightColor={activeTabHighlightColor}
      colors={colors}
      insets={insets}
      width={width}
      pagerRef={pagerRef}
      styles={styles}
      handleScrollEvent={handleScrollEvent}
      openAiTab={openAiTab}
      onTabPress={handleTabPress}
      scrollToTopSignalByTab={scrollToTopSignalByTab}
      aiFooterOpenSignal={aiFooterOpenSignal}
    />
  );
}

type TutorialAwareStackProps = {
  onRestartOnboardingForTesting?: () => Promise<void>;
  onRestartTutorialForTesting?: () => Promise<void>;
  onActiveTabChange: (tab: keyof MainTabParamList) => void;
  requestedTab: keyof MainTabParamList | null;
  onRequestedTabHandled: () => void;
  requestTabChange: (tab: keyof MainTabParamList) => void;
  navigationRef: NavigationContainerRefWithCurrent<RootStackParamList>;
};

function TutorialAwareStack({
  onRestartOnboardingForTesting,
  onRestartTutorialForTesting,
  onActiveTabChange,
  requestedTab,
  onRequestedTabHandled,
  requestTabChange,
  navigationRef,
}: TutorialAwareStackProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { getNavigationIntent, acknowledgeNavigationIntent } = usePostOnboardingTutorial();
  const handledIntentIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    const intent = getNavigationIntent();
    if (!intent || handledIntentIdRef.current === intent.id) {
      return;
    }

    if (intent.type === 'open-settings') {
      const currentRoute = navigationRef.getCurrentRoute()?.name;
      if (currentRoute !== 'Settings') {
        navigationRef.navigate('Settings');
      }
      handledIntentIdRef.current = intent.id;
      acknowledgeNavigationIntent(intent.id);
      return;
    }

    if (intent.type === 'return-today') {
      requestTabChange('Today');
      navigationRef.navigate('MainTabs');
      handledIntentIdRef.current = intent.id;
      acknowledgeNavigationIntent(intent.id);
    }
  }, [acknowledgeNavigationIntent, getNavigationIntent, navigationRef, requestTabChange]);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Navigator>
        <Stack.Screen
          name="MainTabs"
          options={{
            headerShown: false,
          }}
        >
          {() => (
            <MainTabs
              onActiveTabChange={onActiveTabChange}
              requestedTab={requestedTab}
              onRequestedTabHandled={onRequestedTabHandled}
            />
          )}
        </Stack.Screen>
        <Stack.Screen
          name="Settings"
          options={{
            headerShown: false,
          }}
        >
          {() => (
            <SettingsScreen
              onRestartOnboardingForTesting={onRestartOnboardingForTesting}
              onRestartTutorialForTesting={onRestartTutorialForTesting}
            />
          )}
        </Stack.Screen>
        <Stack.Screen
          name="LegalDocument"
          options={{
            headerShown: false,
          }}
        >
          {() => <LegalDocumentScreen />}
        </Stack.Screen>
        <Stack.Screen
          name="NotificationTaskAction"
          options={{
            headerShown: false,
          }}
        >
          {() => <NotificationTaskActionScreen />}
        </Stack.Screen>
      </Stack.Navigator>
      <TutorialOverlay />
    </View>
  );
}

export function AppNavigator({
  onReady,
  navigationRef,
  onRestartOnboardingForTesting,
  onRestartTutorialForTesting,
  onboardingCompletedAtISO,
  tutorialResetToken,
}: AppNavigatorProps) {
  const { colors, themeMode } = useAppTheme();
  const [activeTab, setActiveTab] = React.useState<keyof MainTabParamList>('Today');
  const [activeRouteName, setActiveRouteName] = React.useState<keyof RootStackParamList>('MainTabs');
  const [requestedTab, setRequestedTab] = React.useState<keyof MainTabParamList | null>(null);
  const activeSurface = React.useMemo(() => {
    if (activeRouteName === 'Settings') {
      return 'settings' as const;
    }
    if (activeRouteName === 'LegalDocument') {
      return 'settings' as const;
    }
    if (activeRouteName === 'NotificationTaskAction') {
      return 'today' as const;
    }
    if (activeTab === 'History') {
      return 'history' as const;
    }
    if (activeTab === 'AI') {
      return 'ai' as const;
    }
    return 'today' as const;
  }, [activeRouteName, activeTab]);
  const navigationTheme = React.useMemo(
    () => ({
      ...(themeMode === 'dark' ? NavigationDarkTheme : NavigationDefaultTheme),
      colors: {
        ...(themeMode === 'dark' ? NavigationDarkTheme.colors : NavigationDefaultTheme.colors),
        background: colors.background,
        card: colors.surface,
        text: colors.textPrimary,
        border: colors.border,
        primary: colors.accent,
        notification: colors.danger,
      },
    }),
    [colors, themeMode]
  );

  const handleNavigationStateChange = React.useCallback(() => {
    const nextRoute = navigationRef.getCurrentRoute()?.name;
    if (
      nextRoute === 'MainTabs' ||
      nextRoute === 'Settings' ||
      nextRoute === 'LegalDocument' ||
      nextRoute === 'NotificationTaskAction'
    ) {
      setActiveRouteName(nextRoute);
    }
  }, [navigationRef]);

  return (
    <NavigationContainer
      onReady={() => {
        handleNavigationStateChange();
        onReady?.();
      }}
      onStateChange={handleNavigationStateChange}
      ref={navigationRef}
      theme={navigationTheme}
    >
      <TutorialProvider
        onboardingCompletedAtISO={onboardingCompletedAtISO}
        activeSurface={activeSurface}
        resetToken={tutorialResetToken}
      >
        <TutorialAwareStack
          onRestartOnboardingForTesting={onRestartOnboardingForTesting}
          onRestartTutorialForTesting={onRestartTutorialForTesting}
          onActiveTabChange={setActiveTab}
          requestedTab={requestedTab}
          onRequestedTabHandled={() => setRequestedTab(null)}
          requestTabChange={setRequestedTab}
          navigationRef={navigationRef}
        />
      </TutorialProvider>
    </NavigationContainer>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    navigatorRoot: {
      flex: 1,
    },
    tabsContainer: {
      flex: 1,
      backgroundColor: colors.background,
    },
    pager: {
      flex: 1,
    },
    page: {
      flex: 1,
    },
    tabBar: {
      height: TAB_BAR_HEIGHT,
      paddingBottom: 0,
      paddingTop: 0,
      paddingHorizontal: 10,
      backgroundColor: 'transparent',
      flexDirection: 'row',
    },
    tabButton: {
      flex: 1,
      marginHorizontal: 6,
      borderRadius: 16,
      paddingVertical: 5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabLabel: {
      fontSize: 12,
      marginTop: 4,
    },
    tabUnderline: {
      width: 42,
      height: 2,
      marginTop: 4,
      borderRadius: 2,
    },
  });
}
