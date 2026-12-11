import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  IconArrowsShuffle as Shuffle,
  IconCursorText as TextIcon,
  IconLayoutList as ListIcon,
  IconPin as Pin,
} from '@tabler/icons-react';
import { floatingPanelClass } from '@/components/ui/floating-styles';
import { usePortalContainer } from '@/lib/portal-container';
import { t } from '../../lib/i18n';
import type { WildcardToken } from '../../packages/shared/src/wildcards/types';
import { getWildcardList } from '../../services/studio-api/wildcards';
import type { WildcardListIndexEntry } from '../../services/studio-api/wildcards';

const WIDTH = 260;
const SAMPLE_COUNT = 5;

/**
 * A chip's actions: pin one of its samples, go back to random, turn a pinned chip into text, or open
 * the list in the browser.
 */
export function WildcardChipPopover({
  token,
  list,
  rect,
  onPin,
  onRandom,
  onText,
  onOpenList,
  onClose,
}: {
  token: WildcardToken;
  list: WildcardListIndexEntry | null;
  rect: DOMRect;
  onPin: (value: string) => void;
  onRandom: () => void;
  onText: () => void;
  /** Opens the list in the wildcard browser; absent when the list is missing. */
  onOpenList?: () => void;
  onClose: () => void;
}) {
  const container = usePortalContainer() ?? document.body;
  const [samples, setSamples] = useState<string[] | null>(null);
  const listId = list?.id ?? null;
  useEffect(() => {
    if (!listId) return;
    let live = true;
    getWildcardList(listId, { limit: SAMPLE_COUNT })
      .then((page) => live && setSamples(page.entries.map((entry) => entry.text)))
      .catch(() => live && setSamples([]));
    return () => {
      live = false;
    };
  }, [listId]);
  useEffect(() => {
    const close = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest?.('[data-wildcard-chip-popover]')) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', escape);
    };
  }, [onClose]);
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8));
  return createPortal(
    <div
      className={`wildcard-chip-popover ${floatingPanelClass}`}
      style={{ position: 'fixed', left, top: rect.bottom + 6, width: WIDTH }}
      role="dialog"
      aria-label={t('wildcards.chip.dialog', { list: token.path })}
      data-wildcard-chip-popover
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="wildcard-chip-head">
        <span className="wildcard-chip-title">{list?.title ?? token.path}</span>
        <span className="wildcard-menu-meta">
          {list ? `${list.source} · ${list.entryCount}` : t('wildcards.chip.missing')}
        </span>
      </div>
      {samples?.length ? (
        <div className="wildcard-chip-samples" aria-label={t('wildcards.chip.pin')}>
          {samples.map((sample) => (
            <button
              key={sample}
              type="button"
              className="wildcard-menu-option"
              aria-pressed={token.value === sample}
              data-tooltip={t('wildcards.chip.pinTooltip')}
              onClick={() => onPin(sample)}
            >
              <Pin width={12} height={12} aria-hidden="true" />
              <span className="wildcard-menu-main">{sample}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="wildcard-chip-actions">
        {token.value !== null ? (
          <button type="button" className="wildcard-chip-action" onClick={onRandom}>
            <Shuffle width={13} height={13} aria-hidden="true" />
            {t('wildcards.chip.random')}
          </button>
        ) : null}
        {token.value !== null ? (
          <button type="button" className="wildcard-chip-action" onClick={onText}>
            <TextIcon width={13} height={13} aria-hidden="true" />
            {t('wildcards.chip.text')}
          </button>
        ) : null}
        {onOpenList ? (
          <button
            type="button"
            className="wildcard-chip-action"
            data-tooltip={t('wildcards.chip.openListTooltip')}
            onClick={onOpenList}
          >
            <ListIcon width={13} height={13} aria-hidden="true" />
            {t('wildcards.chip.openList')}
          </button>
        ) : null}
      </div>
    </div>,
    container,
  );
}
