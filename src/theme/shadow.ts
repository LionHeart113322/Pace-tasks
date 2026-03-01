import { Platform, type ViewStyle } from 'react-native';

type ShadowSpec = {
  color: string;
  offsetY: number;
  blurRadius: number;
  opacity: number;
};

export function colorWithAlpha(color: string, alpha: number): string {
  const normalized = color.trim();
  const hex = normalized.replace('#', '');
  const clampedAlpha = Math.max(0, Math.min(1, alpha));

  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    const red = Number.parseInt(hex.slice(0, 2), 16);
    const green = Number.parseInt(hex.slice(2, 4), 16);
    const blue = Number.parseInt(hex.slice(4, 6), 16);
    return `rgba(${red}, ${green}, ${blue}, ${clampedAlpha})`;
  }

  if (/^rgba?\(/i.test(normalized)) {
    return normalized;
  }

  return normalized;
}

export function buildShadowStyle(spec: ShadowSpec): ViewStyle {
  if (Platform.OS === 'web') {
    return {
      boxShadow: `0px ${spec.offsetY}px ${spec.blurRadius}px ${colorWithAlpha(spec.color, spec.opacity)}`,
    } as ViewStyle;
  }

  return {
    shadowColor: spec.color,
    shadowOffset: { width: 0, height: spec.offsetY },
    shadowOpacity: spec.opacity,
    shadowRadius: spec.blurRadius,
  };
}
