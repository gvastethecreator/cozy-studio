import { useEffect, useState } from 'react';
import {
  IconArrowsShuffle as Shuffle,
  IconCursorText as TextIcon,
  IconLayoutList as ListIcon,
  IconPin as Pin,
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

/** Edit a complete expression. Only a plain list can offer individual samples. */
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
  const title = plain ? (list?.title ?? token.path) : tokenLabel(token);
  const hint = token.reuse
    ? 'wildcards.chip.editReuse'
    : token.variable
      ? 'wildcards.chip.editVariable'
      : token.folder
        ? 'wildcards.chip.editFolder'
        : 'wildcards.chip.editCount';
  return (
    <div
      className={`wildcard-chip-popover ${floatingPanelClass}`}
      {...wildcardPopupPosition(rect)}
      role="dialog"
      aria-label={t('wildcards.chip.dialog', { list: title })}
      data-wildcard-chip-popover
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onDismiss();
      }}
    >
      <div className="wildcard-chip-head">
        <span className="wildcard-chip-title">{title}</span>
        {plain ? (
          <span className="wildcard-menu-meta">
            {list ? `${list.source} · ${list.entryCount}` : t('wildcards.chip.missing')}
          </span>
        ) : null}
      </div>
      <div className="wildcard-chip-edit">
        <Input
          autoFocus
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
        {!plain ? <p>{t(hint)}</p> : null}
        <div>
          <span className="wildcard-menu-main" role="status">
            {preview ? tokenLabel(preview) : t('wildcards.chip.invalid')}
          </span>
          <Button type="button" size="sm" disabled={!preview} onClick={() => onEdit(expression)}>
            {t('wildcards.chip.apply')}
          </Button>
        </div>
      </div>
      {samples?.length ? (
        <div
          className="wildcard-chip-samples"
          aria-label={t(template ? 'wildcards.menu.templateTooltip' : 'wildcards.chip.pin')}
        >
          {samples.map((sample) => (
            <button
              key={sample}
              type="button"
              className="wildcard-menu-option"
              aria-pressed={token.value === sample}
              data-tooltip={t(
                template ? 'wildcards.menu.templateTooltip' : 'wildcards.chip.pinTooltip',
              )}
              onClick={() => onPin(sample)}
            >
              {template ? (
                <Template width={12} height={12} aria-hidden="true" />
              ) : (
                <Pin width={12} height={12} aria-hidden="true" />
              )}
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
    </div>
  );
}
