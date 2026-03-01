import type React from 'react';

import {
  BoltSlashIcon,
  BugAntIcon,
  ExclamationTriangleIcon,
  FireIcon,
  GiftIcon,
  HandRaisedIcon,
  HeartIcon,
  LightBulbIcon,
  MusicalNoteIcon,
  NoSymbolIcon,
  RocketLaunchIcon,
  ShieldExclamationIcon,
  SparklesIcon,
  StarIcon,
  StopCircleIcon,
  SunIcon,
  TrashIcon,
  TrophyIcon,
  WrenchIcon,
  XCircleIcon,
} from 'react-native-heroicons/outline';

import type { ChallengeIconId, HighlightIconId } from '../types/models';

type HeroIconComponent = React.ComponentType<{ color?: string; size?: number; strokeWidth?: number }>;

export type ReflectionIconOption<TId extends string> = {
  id: TId;
  label: string;
  Icon: HeroIconComponent;
};

export const HIGHLIGHT_ICON_OPTIONS: Array<ReflectionIconOption<HighlightIconId>> = [
  { id: 'sparkles', label: 'Sparkles', Icon: SparklesIcon },
  { id: 'star', label: 'Star', Icon: StarIcon },
  { id: 'trophy', label: 'Trophy', Icon: TrophyIcon },
  { id: 'heart', label: 'Heart', Icon: HeartIcon },
  { id: 'sun', label: 'Sun', Icon: SunIcon },
  { id: 'lightbulb', label: 'Idea', Icon: LightBulbIcon },
  { id: 'rocket', label: 'Launch', Icon: RocketLaunchIcon },
  { id: 'music', label: 'Music', Icon: MusicalNoteIcon },
  { id: 'gift', label: 'Gift', Icon: GiftIcon },
  { id: 'fire', label: 'Fire', Icon: FireIcon },
];

export const CHALLENGE_ICON_OPTIONS: Array<ReflectionIconOption<ChallengeIconId>> = [
  { id: 'exclamation-triangle', label: 'Warning', Icon: ExclamationTriangleIcon },
  { id: 'x-circle', label: 'Nope', Icon: XCircleIcon },
  { id: 'bug', label: 'Bug', Icon: BugAntIcon },
  { id: 'shield-exclamation', label: 'Alert', Icon: ShieldExclamationIcon },
  { id: 'hand-raised', label: 'Pause', Icon: HandRaisedIcon },
  { id: 'no-symbol', label: 'Blocked', Icon: NoSymbolIcon },
  { id: 'stop-circle', label: 'Stop', Icon: StopCircleIcon },
  { id: 'trash', label: 'Trash', Icon: TrashIcon },
  { id: 'wrench', label: 'Fix', Icon: WrenchIcon },
  { id: 'bolt-slash', label: 'Low energy', Icon: BoltSlashIcon },
];

export function getHighlightIconOption(id: HighlightIconId): ReflectionIconOption<HighlightIconId> {
  return HIGHLIGHT_ICON_OPTIONS.find((option) => option.id === id) ?? HIGHLIGHT_ICON_OPTIONS[0];
}

export function getChallengeIconOption(id: ChallengeIconId): ReflectionIconOption<ChallengeIconId> {
  return CHALLENGE_ICON_OPTIONS.find((option) => option.id === id) ?? CHALLENGE_ICON_OPTIONS[0];
}
