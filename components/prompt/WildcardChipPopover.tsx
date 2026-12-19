import { useEffect, useState } from 'react';
import {
  IconArrowsShuffle as Shuffle,
  IconAt as At,
  IconCursorText as TextIcon,
  IconLayoutListFilled as ListIcon,
  IconPinFilled as Pin,
  IconTemplate as Template,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { floatingPanelClass } from '@/components/ui/floating-styles';
import { t } from '../../lib/i18n';
import { isPlainToken, parsePrompt, tokenLabel } from '../../packages/shared/src/wildcards/syntax';
import type { WildcardToken } from '../../packages/shared/src/wildcards/types';
import { getWildcardList } from '../../services/studio-api/wildcards';
import type { WildcardListIndexEntry } from '../../services/studio-api/wildcards';

import { wildcardPopupPosition } from './wildcardPopupPosition';

const SAMPLE_COUNT = 5;
const MAX_HEIGHT = 420;

/**
 * What a chip picks: the list's words first, then the written expression under Advanced. Only a
 * plain list can offer words, so every other expression opens on Advanced.
 */
export function WildcardChipPopover({
  token,
  list,
  rect,
  onEdit,
  onDismiss,
  onPin,
  onRandom,
  onText,
  onOpenList,
}: {
  token: WildcardToken;
  list: WildcardListIndexEntry | null;
  rect: DOMRect;
  onEdit: (value: string) => void;
  onDismiss: () => void;
  onPin: (value: string) => void;
  onRandom: () => void;
  onText: () => void;
  /** Opens the list in the wildcard browser; absent when the list is missing. */
  onOpenList?: () => void;
}) {
  const [expression, setExpression] = useState(token.raw);
  const parts = parsePrompt(expression);
  const preview = parts.length === 1 && parts[0]?.type === 'token' ? parts[0].token : null;
  const plain = isPlainToken(token);
  const template = list?.kind === 'template';
  const [samples, setSamples] = useState<string[] | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const listId = list?.id ?? null;
  useEffect(() => {
    if (!listId) return;
    let live = true;
    getWildcardList(listId, { limit: SAMPLE_COUNT })
      .then((page) => live && setSamples(page.entries.map((entry) => entry.text)))
      .catch(() => live && setSamples('failed'));
    return () => {
      live = false;
    };
  }, [listId, attempt]);
  const words = plain && list !== null;
  const pinned = token.value;
  // A pinned word stays in sight when it is not among the first ones.
  const choices =
    words && Array.isArray(samples)
      ? pinned !== null && !template && !samples.includes(pinned)
        ? [pinned, ...samples.slice(0, SAMPLE_COUNT - 1)]
        : samples
      : [];
  const title = plain ? (list?.title ?? token.path) : tokenLabel(token);
  const hint = token.reuse
    ? 'wildcards.chip.editReuse'
    : token.variable
      ? 'wildcards.chip.editVariable'
      : token.folder
        ? 'wildcards.chip.editFolder'
        : plain
          ? 'wildcards.chip.editPlain'
          : 'wildcards.chip.editCount';
  return (
    <div
      className={`wildcard-chip-popover ${floatingPanelClass}`}
      {...wildcardPopupPosition(rect, MAX_HEIGHT)}
      role="dialog"
      aria-label={t('wildcards.chip.dialog', { list: title })}
      data-wildcard-chip-popover
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onDismiss();
      }}
    >
      <div className="wildcard-chip-head">
        <At width={16} height={16} aria-hidden="true" />
        <span className="wildcard-chip-title" data-tooltip={title}>
          {title}
        </span>
        {plain && list ? (
          <span className="wildcard-menu-meta">
            {t('wildcards.chip.entries', { count: list.entryCount })}
          </span>
        ) : null}
      </div>
      {plain && !list ? (
        <p className="wildcard-chip-missing" role="alert">
          {t('wildcards.chip.unknown', { list: token.path })}
        </p>
      ) : null}
      {words ? (
        <div className="wildcard-chip-samples">
          <button
            type="button"
            autoFocus
            className="wildcard-menu-option"
            aria-pressed={pinned === null}
            onClick={pinned === null ? onDismiss : onRandom}
          >
            <Shuffle width={14} height={14} aria-hidden="true" />
            <span className="wildcard-menu-main">{t('wildcards.chip.random')}</span>
            <span className="wildcard-menu-meta">{t('wildcards.chip.randomNote')}</span>
          </button>
          {samples === null ? (
            <p role="status" className="wildcard-menu-group">
              {t('wildcards.manage.loading')}
            </p>
          ) : samples === 'failed' ? (
            <div
              role="alert"
              className="flex items-center gap-2 px-2 py-1 text-xs text-[color:var(--wb-danger)]"
            >
              <span>{t('wildcards.browser.entriesFailed')}</span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => {
                  setSamples(null);
                  setAttempt((value) => value + 1);
                }}
              >
                {t('wildcards.browser.retry')}
              </Button>
            </div>
          ) : (
            <div className="wildcard-menu-group">
              {t(template ? 'wildcards.browser.editTemplate' : 'wildcards.chip.pin')}
            </div>
          )}
          {choices.map((sample) => (
            <button
              key={sample}
              type="button"
              className="wildcard-menu-option"
              aria-pressed={pinned === sample}
              onClick={() => onPin(sample)}
            >
              {template ? (
                <Template width={14} height={14} aria-hidden="true" />
              ) : (
                <Pin width={14} height={14} aria-hidden="true" />
              )}
              <span className="wildcard-menu-main" data-tooltip={sample}>
                {sample}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {onOpenList || pinned !== null ? (
        <div className="wildcard-chip-actions">
          {onOpenList ? (
            <button type="button" className="wildcard-chip-action" onClick={onOpenList}>
              <ListIcon width={14} height={14} aria-hidden="true" />
              <span>{t('wildcards.chip.openList')}</span>
            </button>
          ) : null}
          {pinned !== null ? (
            <button type="button" className="wildcard-chip-action" onClick={onText}>
              <TextIcon width={14} height={14} aria-hidden="true" />
              <span>{t('wildcards.chip.text')}</span>
            </button>
          ) : null}
        </div>
      ) : null}
      <details className="studio-disclosure wildcard-chip-advanced" open={!words}>
        <summary>{t('wildcards.chip.advanced')}</summary>
        <div className="wildcard-chip-edit">
          <div className="wildcard-chip-field">
            <Input
              autoFocus={!words}
              value={expression}
              aria-label={t('wildcards.chip.expression')}
              aria-invalid={!preview}
              spellCheck={false}
              onChange={(event) => setExpression(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                if (preview) onEdit(expression);
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!preview || expression === token.raw}
              onClick={() => onEdit(expression)}
            >
              {t('wildcards.chip.apply')}
            </Button>
          </div>
          <p role="status" data-invalid={!preview || undefined}>
            {preview ? t(hint) : t('wildcards.chip.invalid')}
          </p>
        </div>
      </details>
    </div>
  );
}
