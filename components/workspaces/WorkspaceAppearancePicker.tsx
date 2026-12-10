import React from 'react';
import { IconX as Xmark } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  WORKSPACE_ACCENT_SPECS,
  validateWorkspaceEmoji,
  type WorkspaceAccent,
} from '../../packages/shared/src/workspaceContracts';
import { cn } from '../../lib/utils';
import Tooltip from '../StudioTooltip';

const WORKSPACE_EMOJIS = [
  '🎨',
  '✨',
  '📁',
  '🚀',
  '📷',
  '🎬',
  '🌿',
  '🔥',
  '💎',
  '🦊',
  '🏙️',
  '🌙',
] as const;

export interface WorkspaceAppearancePickerProps {
  accent?: WorkspaceAccent | null;
  emoji?: string | null;
  onChange: (patch: { accent?: WorkspaceAccent | null; emoji?: string | null }) => void;
}

/**
 * Fixed 12-color swatch grid (6x2) plus emoji picker for customizing one Workspace.
 */
export function WorkspaceAppearancePicker({
  accent = null,
  emoji = null,
  onChange,
}: WorkspaceAppearancePickerProps) {
  const [draft, setDraft] = React.useState<{
    base: string | null;
    value: string;
    error: string | null;
  } | null>(null);

  const activeDraft = draft && draft.base === emoji ? draft : null;
  const customEmoji = activeDraft ? activeDraft.value : (emoji ?? '');
  const emojiError = activeDraft?.error ?? null;

  const applyCustomEmoji = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setDraft({ base: emoji, value: raw, error: null });
      if (emoji !== null) onChange({ emoji: null });
      return;
    }
    try {
      const valid = validateWorkspaceEmoji(trimmed);
      setDraft({ base: emoji, value: raw, error: null });
      onChange({ emoji: valid });
    } catch {
      setDraft({ base: emoji, value: raw, error: 'Choose one emoji.' });
    }
  };

  return (
    <div className="workspace-appearance-picker flex flex-col gap-3">
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            Color
          </span>
          {accent ? (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => onChange({ accent: null })}
              aria-label="Clear workspace color"
              className="h-6 px-1.5 text-[11px] text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            >
              <Xmark width={12} height={12} />
              Clear
            </Button>
          ) : null}
        </div>
        <div role="group" aria-label="Workspace color" className="grid grid-cols-6 gap-1.5">
          {WORKSPACE_ACCENT_SPECS.map((spec) => {
            const selected = accent === spec.id;
            return (
              <Tooltip key={spec.id} content={spec.label} position="top">
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  aria-label={`${spec.label} workspace color`}
                  aria-pressed={selected}
                  onClick={() => onChange({ accent: selected ? null : spec.id })}
                  className={cn(
                    'flex size-10 items-center justify-center rounded-[var(--wb-radius)] border border-transparent transition-[transform,background-color,box-shadow]',
                    selected
                      ? 'bg-accent-tint'
                      : 'hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-5 items-center justify-center rounded-full shadow-xs',
                      selected &&
                        'ring-2 ring-[color:var(--wb-ink)] ring-offset-2 ring-offset-[color:var(--wb-popover)]',
                    )}
                    style={{ backgroundColor: `var(--ws-${spec.id})` }}
                  />
                </Button>
              </Tooltip>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            Emoji
          </span>
          {emoji ? (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => {
                setDraft(null);
                onChange({ emoji: null });
              }}
              aria-label="Clear workspace emoji"
              className="h-6 px-1.5 text-[11px] text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            >
              <Xmark width={12} height={12} />
              Clear
            </Button>
          ) : null}
        </div>
        <div role="group" aria-label="Workspace emoji" className="grid grid-cols-6 gap-1">
          {WORKSPACE_EMOJIS.map((item) => {
            const selected = emoji === item;
            return (
              <Button
                key={item}
                variant="ghost"
                size="icon"
                type="button"
                aria-label={`Emoji ${item}`}
                aria-pressed={selected}
                onClick={() => onChange({ emoji: selected ? null : item })}
                className={cn(
                  'flex size-9 items-center justify-center rounded-[var(--wb-radius)] text-base transition-colors',
                  selected
                    ? 'bg-accent-tint'
                    : 'hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]',
                )}
              >
                {item}
              </Button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Input
            value={customEmoji}
            onChange={(event) => applyCustomEmoji(event.target.value)}
            aria-label="Custom workspace emoji"
            placeholder="Any emoji…"
            maxLength={16}
            className="h-9 min-w-0 flex-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 text-sm text-[color:var(--wb-ink)]"
          />
          {emojiError ? (
            <span role="alert" className="text-[11px] text-[color:var(--wb-danger)]">
              {emojiError}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
