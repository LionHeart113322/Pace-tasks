import { Platform } from 'react-native';

type ExpoAvModule = typeof import('expo-av');
type SoundLike = {
  unloadAsync: () => Promise<unknown>;
  setOnPlaybackStatusUpdate: (callback: (status: unknown) => void) => void;
};

let activeSound: SoundLike | null = null;
let cachedExpoAvModule: ExpoAvModule | null | undefined;

function getExpoAvModule(): ExpoAvModule | null {
  if (Platform.OS === 'web') {
    return null;
  }

  if (cachedExpoAvModule !== undefined) {
    return cachedExpoAvModule;
  }

  try {
    cachedExpoAvModule = require('expo-av') as ExpoAvModule;
  } catch {
    cachedExpoAvModule = null;
  }

  return cachedExpoAvModule;
}

async function unloadActiveSound(): Promise<void> {
  if (!activeSound) {
    return;
  }

  const soundToUnload = activeSound;
  activeSound = null;

  try {
    await soundToUnload.unloadAsync();
  } catch {
    // Ignore unload errors; the next playback attempt can still proceed.
  }
}

export async function playNotificationSoundFromUri(soundUri: string): Promise<boolean> {
  const expoAv = getExpoAvModule();
  if (!expoAv) {
    return false;
  }

  try {
    await unloadActiveSound();
    const { sound } = await expoAv.Audio.Sound.createAsync({ uri: soundUri }, { shouldPlay: true });

    activeSound = sound as SoundLike;
    activeSound.setOnPlaybackStatusUpdate((status) => {
      const playbackStatus = status as { isLoaded?: boolean; didJustFinish?: boolean };
      if (!playbackStatus.isLoaded || !playbackStatus.didJustFinish) {
        return;
      }

      void unloadActiveSound();
    });

    return true;
  } catch {
    return false;
  }
}
