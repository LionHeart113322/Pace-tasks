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
import { NavigationContainer, type NavigationContainerRefWithCurrent } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ClockIcon, Cog6ToothIcon, HomeIcon } from 'react-native-heroicons/outline';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HistoryScreen } from '../screens/HistoryScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { TodayScreen } from '../screens/TodayScreen';
import { colors } from '../theme/theme';
import type { MainTabParamList, RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const TAB_ORDER: Array<keyof MainTabParamList> = ['History', 'Today', 'Settings'];
const TAB_BAR_HEIGHT = 72;
const TAB_ACTIVE_BG = '#CFCFCF';
const TAB_ACTIVE_FG = '#202020';
const TAB_INACTIVE_FG = '#7A7A7A';

type AppNavigatorProps = {
  onReady?: () => void;
  navigationRef: NavigationContainerRefWithCurrent<RootStackParamList>;
};

function MainTabs() {
  const fallbackFont = 'Nunito_500Medium';
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pagerRef = React.useRef<ScrollView>(null);
  const [activeTab, setActiveTab] = React.useState<keyof MainTabParamList>('Today');

  const tabIndex = TAB_ORDER.indexOf(activeTab);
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
    pagerRef.current?.scrollTo({ x: tabIndex * width, y: 0, animated: false });
  }, [tabIndex, width]);

  const onMomentumEnd = React.useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const rawIndex = width === 0 ? 0 : event.nativeEvent.contentOffset.x / width;
      const clampedIndex = Math.min(Math.max(Math.round(rawIndex), 0), TAB_ORDER.length - 1);
      const nextTab = TAB_ORDER[clampedIndex];

      if (nextTab !== activeTab) {
        setActiveTab(nextTab);
      }
    },
    [activeTab, width]
  );

  return (
    <View style={styles.tabsContainer}>
      <ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        bounces={false}
        directionalLockEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onMomentumEnd}
        contentOffset={{ x: TAB_ORDER.indexOf('Today') * width, y: 0 }}
        style={styles.pager}
      >
        <View style={[styles.page, { width }]}>
          <HistoryScreen />
        </View>
        <View style={[styles.page, { width }]}>
          <TodayScreen />
        </View>
        <View style={[styles.page, { width }]}>
          <SettingsScreen />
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
          const iconColor = isActive ? TAB_ACTIVE_FG : TAB_INACTIVE_FG;
          const iconSize = 19;

          return (
            <Pressable
              key={tabName}
              style={[styles.tabButton, isActive ? styles.tabButtonActive : null]}
              onPress={() => scrollToTab(tabName)}
            >
              {tabName === 'History' ? <ClockIcon color={iconColor} size={iconSize} strokeWidth={2.1} /> : null}
              {tabName === 'Today' ? <HomeIcon color={iconColor} size={iconSize} strokeWidth={2.1} /> : null}
              {tabName === 'Settings' ? <Cog6ToothIcon color={iconColor} size={iconSize} strokeWidth={2.1} /> : null}
              <Text
                style={[
                  styles.tabLabel,
                  {
                    color: iconColor,
                    fontFamily: fallbackFont,
                  },
                ]}
              >
                {tabName}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function AppNavigator({ onReady, navigationRef }: AppNavigatorProps) {
  return (
    <NavigationContainer onReady={onReady} ref={navigationRef}>
      <Stack.Navigator>
        <Stack.Screen
          name="MainTabs"
          component={MainTabs}
          options={{
            headerShown: false,
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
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
    backgroundColor: '#ECECEC',
    flexDirection: 'row',
  },
  tabButton: {
    flex: 1,
    marginHorizontal: 6,
    borderRadius: 16,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabButtonActive: {
    backgroundColor: TAB_ACTIVE_BG,
  },
  tabLabel: {
    fontSize: 12,
    marginTop: 4,
  },
});
