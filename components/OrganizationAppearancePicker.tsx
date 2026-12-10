import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import React, { useState } from 'react';
import { TAG_COLOR_PALETTE, TAG_PALETTE_COLUMNS } from '../packages/shared/src/catalogTags';
import { useT } from '../lib/i18n';
import { tagInk } from '../lib/tagColor';

const COLORS: readonly string[] = TAG_COLOR_PALETTE;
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
  const selected = value?.toLowerCase() ?? null;
  const isCustomColor = Boolean(selected && !COLORS.includes(selected));
  // What the user is typing in the hex field, until it loses focus.
  const [hex, setHex] = useState<string | null>(null);
  // The swatch grid is one Tab stop; the arrow keys move inside it.
  const [focusIndex, setFocusIndex] = useState(() => Math.max(0, COLORS.indexOf(selected ?? '')));
  const pick = (color: string | null) => {
    setHex(null);
    onChange(color);
  };
  const moveFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -TAG_PALETTE_COLUMNS,
      ArrowDown: TAG_PALETTE_COLUMNS,
    };
    const next = focusIndex + (steps[event.key] ?? 0);
    if (!(event.key in steps)) return;
    event.preventDefault();
    event.currentTarget.querySelectorAll('button')[next]?.focus();
  };
  return (
    <div className="organization-color-picker">
      <div
        className="organization-color-grid"
        role="group"
        aria-label={t('library.picker.tagColor')}
        onKeyDown={moveFocus}
      >
        {COLORS.map((color, index) => (
          <Button
            variant="ghost"
            size="icon-xs"
            key={color}
            type="button"
            tabIndex={index === focusIndex ? 0 : -1}
            aria-label={t('library.picker.color', { color })}
            aria-pressed={selected === color}
            style={{ backgroundColor: color, color: tagInk(color) }}
            onFocus={() => setFocusIndex(index)}
            onClick={() => pick(color)}
          />
        ))}
      </div>
      <div className="organization-color-custom-row">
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
            value={selected ?? '#818cf8'}
            onChange={(event) => pick(event.target.value)}
          />
        </label>
        <Input
          className="studio-well organization-color-hex"
          aria-label={t('library.picker.hexColor')}
          aria-invalid={hex !== null && !/^#?[\da-f]{0,6}$/i.test(hex)}
          placeholder="#rrggbb"
          spellCheck={false}
          maxLength={7}
          value={hex ?? selected ?? ''}
          onChange={(event) => {
            const text = event.target.value.trim();
            setHex(text);
            const digits = /^#?([\da-f]{6})$/i.exec(text)?.[1];
            if (digits) onChange(`#${digits.toLowerCase()}`);
          }}
          onBlur={() => setHex(null)}
        />
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={t('library.picker.clearTagColor')}
          title={t('library.picker.clearTagColor')}
          onClick={() => pick(null)}
        >
          ×
        </Button>
      </div>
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
