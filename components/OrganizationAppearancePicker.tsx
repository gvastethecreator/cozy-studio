import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import React from 'react';
import { useT } from '../lib/i18n';

const COLORS = [
  '#e879a0',
  '#f59e0b',
  '#eab308',
  '#4ade80',
  '#2dd4bf',
  '#38bdf8',
  '#818cf8',
  '#c084fc',
  '#fb7185',
  '#94a3b8',
];
const EMOJIS = [
  '📁',
  '⭐',
  '❤️',
  '🎨',
  '🧑',
  '🦊',
  '🌿',
  '🌈',
  '🔥',
  '✨',
  '🎮',
  '👾',
  '🏰',
  '🏙️',
  '🚀',
  '📷',
  '🎬',
  '💡',
  '💎',
  '🛠️',
  '📦',
  '✅',
  '🎯',
  '🌙',
];

export function TagColorPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const { t } = useT();
  const isCustomColor = Boolean(value && !COLORS.includes(value));
  return (
    <div className="organization-color-picker" aria-label={t('library.picker.tagColor')}>
      {COLORS.map((color) => (
        <Button
          variant="ghost"
          size="icon-xs"
          key={color}
          type="button"
          className="organization-color-swatch"
          aria-label={t('library.picker.color', { color })}
          aria-pressed={value === color}
          style={{ backgroundColor: color }}
          onClick={() => onChange(color)}
        />
      ))}
      <label
        className="organization-custom-color"
        data-active={isCustomColor ? 'true' : undefined}
        title={t('library.picker.customColor')}
      >
        <span className="sr-only">{t('library.picker.customTagColor')}</span>
        <Input
          type="color"
          className="organization-custom-color-input"
          aria-label={t('library.picker.customTagColor')}
          value={value ?? '#818cf8'}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <Button
        variant="ghost"
        size="icon-xs"
        type="button"
        className="organization-color-clear"
        aria-label={t('library.picker.clearTagColor')}
        onClick={() => onChange(null)}
      >
        ×
      </Button>
    </div>
  );
}

export function CollectionEmojiPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const { t } = useT();
  return (
    <div className="organization-emoji-picker">
      <div
        className="organization-emoji-grid"
        role="group"
        aria-label={t('library.picker.collectionEmoji')}
      >
        {EMOJIS.map((emoji) => (
          <Button
            variant="ghost"
            size="icon-sm"
            key={emoji}
            type="button"
            aria-label={t('library.picker.emoji', { emoji })}
            aria-pressed={value === emoji}
            onClick={() => onChange(emoji)}
          >
            {emoji}
          </Button>
        ))}
      </div>
      <label className="flex min-w-0 items-center gap-2 text-xs">
        <span className="shrink-0 text-[color:var(--wb-muted)]">
          {t('library.picker.customEmoji')}
        </span>
        <Input
          className="studio-well min-w-0 flex-1"
          aria-label={t('library.picker.customCollectionEmoji')}
          value={value ?? ''}
          maxLength={32}
          onChange={(event) => onChange(event.target.value || null)}
        />
      </label>
    </div>
  );
}
