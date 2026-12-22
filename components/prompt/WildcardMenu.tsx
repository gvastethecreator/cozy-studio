import { useLayoutEffect, useRef } from 'react';
import {
  IconFolderOpen as FolderOpen,
  IconLayoutList as Browse,
  IconPalette as Palette,
  IconPuzzle as Puzzle,
  IconStarFilled as Star,
  IconTemplate as LayoutTemplate,
} from '@tabler/icons-react';
import { floatingPanelClass } from '@/components/ui/floating-styles';
import { useExtensionTitle } from '../../lib/codeExtensionState';
import { t } from '../../lib/i18n';
import type { WildcardKeyword, WildcardListSummary } from '../../services/studio-api/wildcards';
import { wildcardOptionId } from './promptDom';
import { wildcardPopupPosition } from './wildcardPopupPosition';

export type WildcardMenuItem =
  | { kind: 'list'; list: WildcardListSummary; group: 'styles' | 'lists' }
  | { kind: 'keyword'; keyword: WildcardKeyword }
  | { kind: 'browse' }
  | { kind: 'folder' };

const GROUP_LABEL = {
  styles: 'wildcards.menu.forStyles',
  lists: 'wildcards.menu.lists',
  keyword: 'wildcards.menu.keywords',
} as const;

function groupOf(item: WildcardMenuItem) {
  return item.kind === 'list' ? item.group : item.kind === 'keyword' ? 'keyword' : null;
}

function itemKey(item: WildcardMenuItem) {
  return item.kind === 'list'
    ? item.list.id
    : item.kind === 'keyword'
      ? `${item.keyword.list}=${item.keyword.value}`
      : item.kind;
}

/** Lists of a pack or an extension carry a small mark; the tooltip names the source. */
function SourceMark({ list }: { list: WildcardListSummary }) {
  if (list.favorite) return <Star width={11} height={11} aria-hidden="true" />;
  if (list.sourceKind === 'pack') return <Palette width={12} height={12} aria-hidden="true" />;
  if (list.sourceKind === 'extension') return <Puzzle width={12} height={12} aria-hidden="true" />;
  return null;
}

/**
 * The `@` menu: lists for the applied styles, other lists, keywords (`value · list`), then the
 * browser. It never takes focus; the editor keeps the caret and drives it with ↑, ↓, Enter, Tab
 * and Esc.
 */
export function WildcardMenu({
  id,
  rect,
  items,
  activeIndex,
  empty,
  onPick,
  onHover,
}: {
  id: string;
  rect: DOMRect;
  items: WildcardMenuItem[];
  activeIndex: number;
  empty: boolean;
  onPick: (index: number, plain: boolean) => void;
  onHover: (index: number) => void;
}) {
  const extensionTitle = useExtensionTitle();
  const selected = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, empty]);
  const keep = (event: React.MouseEvent) => event.preventDefault();
  return (
    <div
      className={`wildcard-menu ${floatingPanelClass}`}
      {...wildcardPopupPosition(rect)}
      onMouseDown={keep}
      data-wildcard-menu
      // Beside the menu, so that it never covers the next options.
      data-tooltip-side="right"
    >
      {empty ? (
        <div role="status" className="wildcard-menu-group">
          {t('wildcards.browser.none')}
        </div>
      ) : null}
      <div role="listbox" id={id} aria-label={t('wildcards.menu.label')}>
        {items.map((item, index) => {
          const group = groupOf(item);
          const showGroup = group !== null && (index === 0 || groupOf(items[index - 1]!) !== group);
          return (
            <div key={itemKey(item)}>
              {showGroup ? (
                <div className="wildcard-menu-group" aria-hidden="true">
                  {t(GROUP_LABEL[group])}
                </div>
              ) : null}
              <div
                role="option"
                ref={index === activeIndex ? selected : null}
                id={wildcardOptionId(id, index)}
                aria-selected={index === activeIndex}
                className={`wildcard-menu-option${item.kind === 'folder' || (item.kind === 'browse' && !empty) ? ' is-secondary' : ''}`}
                data-tooltip-title={
                  item.kind === 'keyword'
                    ? item.keyword.value
                    : item.kind === 'list'
                      ? item.list.path
                      : undefined
                }
                data-tooltip={
                  item.kind === 'list'
                    ? // The user knows their own lists; a mark on the others asks where they come from.
                      item.list.sourceKind === 'user'
                      ? undefined
                      : t('wildcards.menu.from', {
                          source: extensionTitle(item.list.source, item.list.source),
                        })
                    : item.kind === 'keyword'
                      ? item.keyword.template
                        ? t('wildcards.menu.templateTooltip')
                        : item.keyword.path
                      : item.kind === 'folder'
                        ? t('wildcards.browser.openFolderTooltip')
                        : undefined
                }
                onMouseMove={() => onHover(index)}
                onClick={(event) => onPick(index, event.altKey)}
              >
                {item.kind === 'list' ? (
                  <>
                    {item.list.kind === 'template' ? (
                      <LayoutTemplate width={13} height={13} aria-hidden="true" />
                    ) : null}
                    <span className="wildcard-menu-main">{item.list.path}</span>
                    <SourceMark list={item.list} />
                    <span className="wildcard-menu-meta">{item.list.entryCount}</span>
                  </>
                ) : item.kind === 'keyword' ? (
                  <>
                    {item.keyword.template ? (
                      <LayoutTemplate width={13} height={13} aria-hidden="true" />
                    ) : null}
                    <span className="wildcard-menu-main">{item.keyword.value}</span>
                    <span className="wildcard-menu-meta">{item.keyword.path}</span>
                  </>
                ) : item.kind === 'folder' ? (
                  <>
                    <FolderOpen width={14} height={14} aria-hidden="true" />
                    <span className="wildcard-menu-main">{t('wildcards.browser.openFolder')}</span>
                  </>
                ) : (
                  <>
                    <Browse width={13} height={13} aria-hidden="true" />
                    <span className="wildcard-menu-main">
                      {t(empty ? 'wildcards.menu.firstList' : 'wildcards.menu.browse')}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
