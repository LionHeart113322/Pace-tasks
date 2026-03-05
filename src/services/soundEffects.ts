import { Platform } from 'react-native';

type ExpoAvModule = typeof import('expo-av');
type SoundLike = {
  unloadAsync: () => Promise<unknown>;
  setPositionAsync: (positionMillis: number) => Promise<unknown>;
  playAsync: () => Promise<unknown>;
};

export type SoundEffectId = 'taskComplete' | 'taskUncomplete' | 'taskCreate' | 'taskDelete' | 'undo';

let cachedExpoAvModule: ExpoAvModule | null | undefined;
let enabledRef = true;
const loadedSounds = new Map<SoundEffectId, SoundLike>();
let preloadPromise: Promise<void> | null = null;

const SOUND_ASSETS: Record<SoundEffectId, number> = {
  taskComplete: require('../../assets/sounds/task-complete.wav'),
  taskUncomplete: require('../../assets/sounds/task-uncomplete.wav'),
  taskCreate: require('../../assets/sounds/task-create.wav'),
  taskDelete: require('../../assets/sounds/task-delete.wav'),
  undo: require('../../assets/sounds/undo.wav'),
};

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

/**
 * Pre-load all sound assets into memory for instant playback.
 * Call once after app hydration. Safe to call multiple times.
 */
export function preloadSoundEffects(): void {
  if (preloadPromise) {
    return;
  }

  const expoAv = getExpoAvModule();
  if (!expoAv) {
    return;
  }

  preloadPromise = (async () => {
    try {
      await expoAv.Audio.setAudioModeAsync({
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
        shouldDuckAndroid: true,
      });
    } catch {
      // Audio mode config failed; playback may still work on some devices
    }

    const entries = Object.entries(SOUND_ASSETS) as [SoundEffectId, number][];
    await Promise.allSettled(
      entries.map(async ([id, asset]) => {
        try {
          const { sound } = await expoAv.Audio.Sound.createAsync(asset, { shouldPlay: false, volume: 0.5 });
          loadedSounds.set(id, sound as SoundLike);
        } catch {
          // Silently skip sounds that fail to load
        }
      })
    );
  })();
}

/**
 * Mirror the user preference. Call whenever settings.soundEffectsEnabled changes.
 */
export function setSoundEffectsEnabledFlag(enabled: boolean): void {
  enabledRef = enabled;
}

/**
 * Play a sound effect by ID. Fire-and-forget.
 * No-op if sounds are disabled, on web, or if the sound failed to preload.
 */
export function playSoundEffect(id: SoundEffectId): void {
  if (!enabledRef) {
    return;
  }

  const sound = loadedSounds.get(id);
  if (!sound) {
    return;
  }

  void (async () => {
    try {
      await sound.setPositionAsync(0);
      await sound.playAsync();
    } catch {
      // Playback errors are non-critical
    }
  })();
}

/**
 * Unload all preloaded sounds. Call on app teardown if needed.
 */
export async function unloadAllSoundEffects(): Promise<void> {
  const sounds = Array.from(loadedSounds.values());
  loadedSounds.clear();
  preloadPromise = null;
  await Promise.allSettled(sounds.map((s) => s.unloadAsync()));
}
