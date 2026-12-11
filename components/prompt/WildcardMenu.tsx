import { createPortal } from 'react-dom';
import {
  IconFolderOpen as FolderOpen,
  IconLayoutList as Browse,
  IconPalette as Palette,
  IconPuzzle as Puzzle,
  IconStarFilled as Star,
  IconTemplate as LayoutTemplate,
} from '@tabler/icons-react';
import { floatingPanelClass } from '@/components/ui/floating-styles';
import { usePortalContainer } from '@/lib/portal-container';
import { t } from '../../lib/i18n';
import type { WildcardKeyword, WildcardListSummary } from '../../services/studio-api/wildcards';

export type WildcardMenuItem =
  | { kind: 'list'; list: WildcardListSummary; group: 'styles' | 'lists' }
  | { kind: 'keyword'; keyword: WildcardKeyword }
  | { kind: 'browse' };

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
      : 'browse';
}

/** Lists of a pack or an extension carry a small mark; the tooltip names the source. */
function SourceMark({ list }: { list: WildcardListSummary }) {
  if (list.favorite) return <Star width={11} height={11} aria-hidden="true" />;
  if (list.sourceKind === 'pack') return <Palette width={12} height={12} aria-hidden="true" />;
  if (list.sourceKind === 'extension') return <Puzzle width={12} height={12} aria-hidden="true" />;
  return null;
}

const MENU_WIDTH = 300;
const MENU_MAX_HEIGHT = 320;

export function wildcardOptionId(menuId: string, index: number) {
  return `${menuId}-option-${index}`;
}

/** Fixed position under the caret, flipped above it near the bottom of the window. */
function menuStyle(rect: DOMRect): React.CSSProperties {
  const below = rect.bottom + 6;
  const fitsBelow = below + MENU_MAX_HEIGHT < window.innerHeight - 8;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8));
  return fitsBelow
    ? { position: 'fixed', left, top: below, width: MENU_WIDTH }
    : { position: 'fixed', left, bottom: window.innerHeight - rect.top + 6, width: MENU_WIDTH };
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
  onOpenFolder,
}: {
  id: string;
  rect: DOMRect;
  items: WildcardMenuItem[];
  activeIndex: number;
  /** No list exists yet: the menu offers the folder instead of results. */
  empty: boolean;
  onPick: (index: number, plain: boolean) => void;
  onHover: (index: number) => void;
  onOpenFolder: () => void;
}) {
  const container = usePortalContainer() ?? document.body;
  const keep = (event: React.MouseEvent) => event.preventDefault();
  return createPortal(
    <div
      className={`wildcard-menu ${floatingPanelClass}`}
      style={menuStyle(rect)}
      onMouseDown={keep}
      data-wildcard-menu
    >
      {empty ? (
        <button type="button" className="wildcard-menu-empty" onClick={onOpenFolder}>
          <FolderOpen width={14} height={14} aria-hidden="true" />
          <span>{t('wildcards.menu.openFolder')}</span>
        </button>
      ) : (
        <div role="listbox" id={id} aria-label={t('wildcards.menu.label')}>
          {items.map((item, index) => {
            const group = groupOf(item);
            const showGroup =
              group !== null && (index === 0 || groupOf(items[index - 1]!) !== group);
            return (
              <div key={itemKey(item)}>
                {showGroup ? (
                  <div className="wildcard-menu-group" aria-hidden="true">
                    {t(GROUP_LABEL[group])}
                  </div>
                ) : null}
                <div
                  role="option"
                  id={wildcardOptionId(id, index)}
                  aria-selected={index === activeIndex}
                  className={`wildcard-menu-option${item.kind === 'browse' ? ' is-browse' : ''}`}
                  data-tooltip={
                    item.kind === 'list'
                      ? t('wildcards.menu.from', { source: item.list.source })
                      : item.kind === 'keyword' && item.keyword.template
                        ? t('wildcards.menu.templateTooltip')
                        : undefined
                  }
                  onMouseEnter={() => onHover(index)}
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
                  ) : (
                    <>
                      <Browse width={13} height={13} aria-hidden="true" />
                      <span className="wildcard-menu-main">{t('wildcards.menu.browse')}</span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>,
    container,
  );
}
