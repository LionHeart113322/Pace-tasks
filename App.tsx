import { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, AppState as NativeAppState, StyleSheet, View } from 'react-native';
import { useNavigationContainerRef } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import {
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  useFonts,
} from '@expo-google-fonts/nunito';

import { AppNavigator } from './src/navigation/AppNavigator';
import type { RootStackParamList } from './src/navigation/types';
import {
  buildBurstId,
  cancelBurstReminders,
  configureNotificationChannel,
  requestNotificationPermissions,
  scheduleReminderBurst,
  setForegroundNotificationSoundMode,
} from './src/services/notifications';
import { playNotificationSoundFromUri } from './src/services/notificationSound';
import { AppStoreProvider, useAppStore } from './src/store/AppStore';
import type { CheckinTime, DailyLog, ReminderBurst } from './src/types/models';
import { colors } from './src/theme/theme';
import { sortCheckinTimes, toDateISO } from './src/utils/date';

function areBurstsEqual(left: ReminderBurst[], right: ReminderBurst[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    const first = left[index];
    const second = right[index];

    if (
      first.id !== second.id ||
      first.completedAt !== second.completedAt ||
      first.scheduledNotificationIds.length !== second.scheduledNotificationIds.length
    ) {
      return false;
    }

    for (let idIndex = 0; idIndex < first.scheduledNotificationIds.length; idIndex += 1) {
      if (first.scheduledNotificationIds[idIndex] !== second.scheduledNotificationIds[idIndex]) {
        return false;
      }
    }
  }

  return true;
}

async function reconcileBurstsForDate(
  dateISO: string,
  checkinTimes: CheckinTime[],
  existingBursts: ReminderBurst[]
): Promise<ReminderBurst[]> {
  const sortedTimes = sortCheckinTimes(checkinTimes);
  const desiredIds = new Set(sortedTimes.map((time) => buildBurstId(dateISO, time)));

  const preservedCompleted = existingBursts.filter((burst) => !desiredIds.has(burst.id) && burst.completedAt);

  await Promise.all(
    existingBursts
      .filter((burst) => !desiredIds.has(burst.id) && !burst.completedAt)
      .map((burst) => cancelBurstReminders(burst))
  );

  const existingById = new Map(existingBursts.map((burst) => [burst.id, burst]));
  const next: ReminderBurst[] = [];

  for (const time of sortedTimes) {
    const burstId = buildBurstId(dateISO, time);
    const existing = existingById.get(burstId);

    if (existing) {
      next.push(existing);
      continue;
    }

    const scheduled = await scheduleReminderBurst(dateISO, time);
    next.push(scheduled);
  }

  return [...next, ...preservedCompleted];
}

function isDayFullyCheckedIn(log: DailyLog | undefined): boolean {
  if (!log) {
    return false;
  }

  const allBlocksCompleted =
    log.blocksCompleted.length > 0 && log.blocksCompleted.every((stateValue) => stateValue === 'completed');
  const noDopamineCompleted = log.noDopamineBreaks === 'completed';

  return allBlocksCompleted && noDopamineCompleted;
}

function AppShell() {
  const { state, isHydrated, setReminderBurstsForDate } = useAppStore();
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const stateRef = useRef(state);
  const isSyncingRef = useRef(false);
  const hasNotificationPermissionRef = useRef(false);
  const customSoundUriRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const hasCustomSound =
      state.settings.notificationSoundMode === 'custom' &&
      typeof state.settings.customNotificationSoundUri === 'string' &&
      state.settings.customNotificationSoundUri.length > 0;
    customSoundUriRef.current = hasCustomSound ? state.settings.customNotificationSoundUri : undefined;
    setForegroundNotificationSoundMode(hasCustomSound ? 'custom' : 'system');
  }, [state.settings.customNotificationSoundUri, state.settings.notificationSoundMode]);

  const syncReminderBursts = useCallback(async () => {
    if (!isHydrated || isSyncingRef.current || !hasNotificationPermissionRef.current) {
      return;
    }

    isSyncingRef.current = true;

    try {
      const now = new Date();
      const todayISO = toDateISO(now);
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const tomorrowISO = toDateISO(tomorrow);
      const targetDates = [todayISO, tomorrowISO];
      const currentState = stateRef.current;
      const completedAtISO = new Date().toISOString();

      for (const dateISO of targetDates) {
        const existing = currentState.reminderBurstsByDate[dateISO] ?? [];

        if (isDayFullyCheckedIn(currentState.logsByDate[dateISO])) {
          await Promise.all(existing.map((burst) => cancelBurstReminders(burst)));

          const completedBursts = existing.map((burst) =>
            burst.completedAt
              ? burst
              : {
                  ...burst,
                  completedAt: completedAtISO,
                }
          );

          if (!areBurstsEqual(existing, completedBursts)) {
            setReminderBurstsForDate(dateISO, completedBursts);
          }

          continue;
        }

        const nextBursts = await reconcileBurstsForDate(dateISO, currentState.settings.checkinTimes, existing);

        if (!areBurstsEqual(existing, nextBursts)) {
          setReminderBurstsForDate(dateISO, nextBursts);
        }
      }
    } finally {
      isSyncingRef.current = false;
    }
  }, [isHydrated, setReminderBurstsForDate]);

  useEffect(() => {
    const setup = async () => {
      await configureNotificationChannel();
      hasNotificationPermissionRef.current = await requestNotificationPermissions();
      await syncReminderBursts();
    };

    void setup();

    const receivedListener = Notifications.addNotificationReceivedListener(() => {
      const customSoundUri = customSoundUriRef.current;
      if (!customSoundUri) {
        return;
      }

      void (async () => {
        const didPlay = await playNotificationSoundFromUri(customSoundUri);
        if (!didPlay) {
          setForegroundNotificationSoundMode('system');
        }
      })();
    });

    const appStateListener = NativeAppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void (async () => {
          hasNotificationPermissionRef.current = await requestNotificationPermissions();
          await syncReminderBursts();
        })();
      }
    });

    return () => {
      receivedListener.remove();
      appStateListener.remove();
    };
  }, [syncReminderBursts]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }
    void syncReminderBursts();
  }, [isHydrated, state.settings.checkinTimes, state.logsByDate, syncReminderBursts]);

  if (!isHydrated) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="dark" />
      <AppNavigator navigationRef={navigationRef} />
    </>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Nunito_500Medium,
    Nunito_600SemiBold,
    Nunito_700Bold,
  });

  if (!fontsLoaded) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  return (
    <AppStoreProvider>
      <AppShell />
    </AppStoreProvider>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
