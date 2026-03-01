import { useMemo } from 'react';
import { useColorScheme } from 'react-native';

import { useAppStore } from '../store/AppStore';
import type { ThemePreference } from '../types/models';

export type ThemeMode = 'light' | 'dark';

export type ThemeColors = {
  background: string;
  surface: string;
  surfaceSoft: string;
  textPrimary: string;
  textSecondary: string;
  textOnAccent: string;
  textOnDanger: string;
  accent: string;
  accentSoft: string;
  danger: string;
  dangerSoft: string;
  border: string;
  borderStrong: string;
  shadow: string;
  overlay: string;
  tabBar: string;
  tabActiveBg: string;
  tabActiveFg: string;
  tabInactiveFg: string;
};

export const lightColors: ThemeColors = {
  background: '#F5F7F6',
  surface: '#FFFFFF',
  surfaceSoft: '#EEF3F1',
  textPrimary: '#1E2A2A',
  textSecondary: '#5C6B68',
  textOnAccent: '#FFFFFF',
  textOnDanger: '#FFFFFF',
  accent: '#0D8A6A',
  accentSoft: '#BFE6D7',
  danger: '#D65757',
  dangerSoft: '#F3D2D2',
  border: '#DCE4E2',
  borderStrong: '#DCE4E2',
  shadow: '#20322E',
  overlay: 'rgba(32, 50, 46, 0.35)',
  tabBar: '#FFFFFF',
  tabActiveBg: '#E8F1EE',
  tabActiveFg: '#1E2A2A',
  tabInactiveFg: '#5C6B68',
};

export const darkColors: ThemeColors = {
  background: '#13161A',
  surface: '#1A1E24',
  surfaceSoft: '#232934',
  textPrimary: '#E6EBF1',
  textSecondary: '#A8B1BE',
  textOnAccent: '#0D1D33',
  textOnDanger: '#2A1212',
  accent: '#6C97C6',
  accentSoft: '#233245',
  danger: '#D68B8B',
  dangerSoft: '#3E2626',
  border: '#313847',
  borderStrong: '#3B4353',
  shadow: '#000000',
  overlay: 'rgba(0, 0, 0, 0.5)',
  tabBar: '#1E232C',
  tabActiveBg: '#2A3342',
  tabActiveFg: '#E6EBF1',
  tabInactiveFg: '#9DA8B6',
};

export function resolveThemeMode(preference: ThemePreference, systemScheme: 'light' | 'dark' | null | undefined): ThemeMode {
  if (preference === 'light' || preference === 'dark') {
    return preference;
  }

  return systemScheme === 'dark' ? 'dark' : 'light';
}

export function useAppTheme(): {
  colors: ThemeColors;
  themeMode: ThemeMode;
  themePreference: ThemePreference;
  setThemePreference: (nextPreference: ThemePreference) => void;
} {
  const { state, setThemePreference } = useAppStore();
  const systemScheme = useColorScheme();

  const themeMode = useMemo(
    () => resolveThemeMode(state.settings.themePreference, systemScheme),
    [state.settings.themePreference, systemScheme]
  );
  const activeColors = themeMode === 'dark' ? darkColors : lightColors;

  return {
    colors: activeColors,
    themeMode,
    themePreference: state.settings.themePreference,
    setThemePreference,
  };
}

export const spacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 22,
  xl: 30,
};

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
