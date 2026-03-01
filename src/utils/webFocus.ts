import { useEffect } from 'react';
import { Platform } from 'react-native';

type BlurCapableElement = {
  blur?: () => void;
};

type DocumentLike = {
  activeElement?: BlurCapableElement | null;
};

export function blurActiveElementOnWeb(): void {
  if (Platform.OS !== 'web') {
    return;
  }

  const documentLike = (globalThis as { document?: DocumentLike }).document;
  const activeElement = documentLike?.activeElement;
  if (activeElement && typeof activeElement.blur === 'function') {
    activeElement.blur();
  }
}

export function useBlurActiveElementOnWeb(visible: boolean): void {
  useEffect(() => {
    if (!visible) {
      return;
    }
    blurActiveElementOnWeb();
  }, [visible]);
}
