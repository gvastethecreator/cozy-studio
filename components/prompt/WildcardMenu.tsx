import { createPortal } from 'react-dom';
import { IconFolderOpen as FolderOpen, IconTemplate as LayoutTemplate } from '@tabler/icons-react';
import { floatingPanelClass } from '@/components/ui/floating-styles';
import { usePortalContainer } from '@/lib/portal-container';
import { t } from '../../lib/i18n';
import type { WildcardKeyword, WildcardListSummary } from '../../services/studio-api/wildcards';

export type WildcardMenuItem =
  | { kind: 'list'; list: WildcardListSummary }
  | { kind: 'keyword'; keyword: WildcardKeyword };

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
 * The `@` menu: lists, then keywords (`value · list`). It never takes focus; the editor keeps the
 * caret and drives it with ↑, ↓, Enter, Tab and Esc.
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
  const firstKeyword = items.findIndex((item) => item.kind === 'keyword');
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
          {items.map((item, index) => (
            <div
              key={
                item.kind === 'list' ? item.list.id : `${item.keyword.list}=${item.keyword.value}`
              }
            >
              {index === 0 && item.kind === 'list' ? (
                <div className="wildcard-menu-group" aria-hidden="true">
                  {t('wildcards.menu.lists')}
                </div>
              ) : null}
              {index === firstKeyword ? (
                <div className="wildcard-menu-group" aria-hidden="true">
                  {t('wildcards.menu.keywords')}
                </div>
              ) : null}
              <div
                role="option"
                id={wildcardOptionId(id, index)}
                aria-selected={index === activeIndex}
                className="wildcard-menu-option"
                onMouseEnter={() => onHover(index)}
                onClick={(event) => onPick(index, event.altKey)}
              >
                {item.kind === 'list' ? (
                  <>
                    {item.list.kind === 'template' ? (
                      <LayoutTemplate width={13} height={13} aria-hidden="true" />
                    ) : null}
                    <span className="wildcard-menu-main">{item.list.path}</span>
                    <span className="wildcard-menu-meta">{item.list.entryCount}</span>
                  </>
                ) : (
                  <>
                    <span className="wildcard-menu-main">{item.keyword.value}</span>
                    <span className="wildcard-menu-meta">{item.keyword.path}</span>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>,
    container,
  );
}
