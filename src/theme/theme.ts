import { Platform } from 'react-native';

export const colors = {
  background: '#F5F7F6',
  surface: '#FFFFFF',
  surfaceSoft: '#EEF3F1',
  textPrimary: '#1E2A2A',
  textSecondary: '#5C6B68',
  accent: '#0D8A6A',
  accentSoft: '#BFE6D7',
  danger: '#D65757',
  border: '#DCE4E2',
  shadow: '#20322E',
};

export const spacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 22,
  xl: 30,
};

export function resolveFontFamily(font: string | undefined): string {
  if (font && font.trim().length > 0) {
    return font;
  }

  if (Platform.OS === 'android') {
    return 'sans-serif';
  }

  return 'System';
}

export function fontWeightFamily(baseFontFamily: string, variant: 'regular' | 'semiBold' | 'bold'): string {
  if (baseFontFamily.startsWith('Nunito_')) {
    if (variant === 'semiBold') {
      return 'Nunito_600SemiBold';
    }
    if (variant === 'bold') {
      return 'Nunito_700Bold';
    }
    return 'Nunito_500Medium';
  }

  return baseFontFamily;
}

export const radii = {
  card: 20,
  pill: 999,
  input: 14,
};
