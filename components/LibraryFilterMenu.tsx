import React, { createContext, use, useState } from 'react';
import { IconChevronDown, IconFilter } from '@tabler/icons-react';
import Tooltip from './StudioTooltip';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { useT } from '../lib/i18n';

/** What every filter menu says at its foot: how many images show, and how to undo its choice. */
export interface LibraryFilterResult {
  /** Images that match now. `null` while Studio counts them. */
  count: number | null;
  /** Keeps the active filters as a smart collection. Missing while nothing is filtered. */
  onSave?: () => void;
  /** Why these filters cannot be a collection. Save stays visible, and says it. */
  saveBlocked?: string;
}

/** Set inside the narrow panel, where every filter is a row that unfolds instead of a menu. */
const StackedFilters = createContext(false);

/**
 * One named filter of the Library toolbar. The key shows the filter's name or its choice; the menu
 * stays open while you choose, and its foot counts the images that match.
 */
export function LibraryFilterMenu({
  title,
  value = title,
  mark,
  icon,
  tip = title,
  active,
  disabled = false,
  open,
  onOpenChange,
  headerActions,
  className = '',
  children,
  result,
  onClear,
}: {
  title: string;
  /** The text of the key: the name of the filter, or what it filters by. */
  value?: string;
  /** Before the text of the key: a color or an emoji of the choice. */
  mark?: React.ReactNode;
  icon: React.ReactNode;
  tip?: string;
  active: boolean;
  disabled?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  headerActions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
  result: LibraryFilterResult;
  onClear: () => void;
}) {
  const { t } = useT();
  if (use(StackedFilters))
    return (
      <details
        // One name, so opening a filter folds the one before.
        name="library-filters"
        className="library-filter-section"
        open={open && !disabled}
        onToggle={(event) => onOpenChange(event.currentTarget.open)}
      >
        <summary aria-disabled={disabled || undefined} data-tooltip={disabled ? tip : undefined}>
          <span aria-hidden="true">{icon}</span>
          <span>{title}</span>
          {value !== title && (
            <strong data-active={active || undefined}>
              {mark}
              <span className="truncate">{value.replace(`${title} · `, '')}</span>
            </strong>
          )}
          <IconChevronDown aria-hidden="true" className="library-filter-chevron" />
        </summary>
        {open && !disabled && (
          <div className={`library-filter-section-body ${className}`}>
            {children}
            {(headerActions || active) && (
              <div className="library-filter-section-foot">
                {active && (
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    className="mr-auto"
                    onClick={onClear}
                  >
                    {t('library.filters.clear')}
                  </Button>
                )}
                {headerActions}
              </div>
            )}
          </div>
        )}
      </details>
    );
  return (
    <Popover open={open && !disabled} onOpenChange={(next) => !disabled && onOpenChange(next)}>
      <Tooltip content={tip} position="bottom">
        <PopoverTrigger
          render={<Button variant="ghost" size="sm" />}
          type="button"
          disabled={disabled}
          aria-label={value.startsWith(title) ? value : `${title}: ${value}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="library-tool library-filter-key"
          data-active={active ? '' : undefined}
        >
          {mark}
          <span className="library-filter-value">{value}</span>
          <IconChevronDown aria-hidden="true" className="library-filter-chevron" />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="bottom"
        align="start"
        initialFocus="content"
        className={`organization-toolbar-menu library-filter-menu ${className}`}
        aria-label={title}
      >
        <header className="library-filter-header">
          <span aria-hidden="true">{icon}</span>
          <h3>{title}</h3>
          {headerActions}
        </header>
        {children}
        <LibraryFilterFoot
          result={
            result.onSave
              ? {
                  ...result,
                  onSave: () => {
                    onOpenChange(false);
                    result.onSave?.();
                  },
                }
              : result
          }
          onClear={active ? onClear : undefined}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Every filter behind one key, for a narrow toolbar. */
export function LibraryFilterPanel({
  activeCount,
  children,
  result,
  onClear,
}: {
  activeCount: number;
  children: React.ReactNode;
  result: LibraryFilterResult;
  onClear: () => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const title = t('library.tools.filter');
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={title} position="bottom">
        <PopoverTrigger
          render={<Button variant="ghost" size="sm" />}
          type="button"
          aria-label={
            activeCount > 0 ? t('library.filters.activeCount', { count: activeCount }) : title
          }
          aria-haspopup="dialog"
          aria-expanded={open}
          className="library-tool library-icon-key"
          data-active={activeCount > 0 ? '' : undefined}
        >
          <IconFilter size={18} aria-hidden="true" />
          {activeCount > 0 && <span className="library-filter-badge">{activeCount}</span>}
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="bottom"
        align="end"
        initialFocus="content"
        className="organization-toolbar-menu library-filter-menu library-filter-panel"
        aria-label={title}
      >
        <StackedFilters value={true}>
          <div className="library-filter-sections">{children}</div>
        </StackedFilters>
        <LibraryFilterFoot result={result} onClear={activeCount > 0 ? onClear : undefined} />
      </PopoverContent>
    </Popover>
  );
}

function LibraryFilterFoot({
  result,
  onClear,
}: {
  result: LibraryFilterResult;
  onClear?: () => void;
}) {
  const { t } = useT();
  // The last count stays, dimmed, while the next one loads: the foot never blinks.
  const [last, setLast] = useState(result.count);
  if (result.count !== null && result.count !== last) setLast(result.count);
  return (
    <footer className="library-filter-foot">
      <strong role="status" data-stale={result.count === null || undefined}>
        {last === null ? '…' : t('library.organize.imageCount', { count: last })}
      </strong>
      {onClear && (
        <Button variant="ghost" size="sm" type="button" onClick={onClear}>
          {t('library.filters.clear')}
        </Button>
      )}
      {result.onSave && (
        <Tooltip content={result.saveBlocked ?? t('library.filters.saveTip')} position="bottom">
          <Button
            variant="secondary"
            size="sm"
            type="button"
            aria-disabled={result.saveBlocked ? true : undefined}
            onClick={result.saveBlocked ? undefined : result.onSave}
          >
            {t('library.filters.save')}
          </Button>
        </Tooltip>
      )}
    </footer>
  );
}
