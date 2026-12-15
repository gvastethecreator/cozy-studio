import type { MessageKey } from './i18n/en';

/** Accent palette names (from `useTheme`) and the dictionary key of each display name. */
export const ACCENT_LABELS: Readonly<Partial<Record<string, MessageKey>>> = {
  Violet: 'workspaces.accent.violet',
  Apricot: 'settings.appearance.apricot',
  Stone: 'settings.appearance.stone',
  Rose: 'workspaces.accent.rose',
  Orange: 'workspaces.accent.orange',
  Amber: 'workspaces.accent.amber',
  Green: 'workspaces.accent.green',
  Cyan: 'workspaces.accent.cyan',
  Blue: 'workspaces.accent.blue',
};
