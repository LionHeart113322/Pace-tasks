import { Audio, type AVPlaybackStatus } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';

const CUSTOM_SOUND_DIRECTORY = `${FileSystem.documentDirectory ?? ''}notification-sounds`;
const CUSTOM_SOUND_URI = `${CUSTOM_SOUND_DIRECTORY}/custom-notification.mp3`;

let activeSound: Audio.Sound | null = null;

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

export async function persistCustomNotificationSound(sourceUri: string): Promise<string> {
  if (!FileSystem.documentDirectory) {
    return sourceUri;
  }

  await FileSystem.makeDirectoryAsync(CUSTOM_SOUND_DIRECTORY, { intermediates: true });
  await FileSystem.deleteAsync(CUSTOM_SOUND_URI, { idempotent: true });
  await FileSystem.copyAsync({
    from: sourceUri,
    to: CUSTOM_SOUND_URI,
  });

  return CUSTOM_SOUND_URI;
}

export async function removePersistedNotificationSound(soundUri: string | undefined): Promise<void> {
  if (!soundUri || !FileSystem.documentDirectory) {
    return;
  }

  if (!soundUri.startsWith(FileSystem.documentDirectory)) {
    return;
  }

  try {
    await FileSystem.deleteAsync(soundUri, { idempotent: true });
  } catch {
    // The file may have already been removed or be inaccessible.
  }
}

export async function playNotificationSoundFromUri(soundUri: string): Promise<boolean> {
  try {
    await unloadActiveSound();
    const { sound } = await Audio.Sound.createAsync({ uri: soundUri }, { shouldPlay: true });

    activeSound = sound;
    sound.setOnPlaybackStatusUpdate((status: AVPlaybackStatus) => {
      if (!status.isLoaded || !status.didJustFinish) {
        return;
      }

      void unloadActiveSound();
    });

    return true;
  } catch {
    return false;
  }
}
