import * as React from 'react';
import { IconArrowBackUp as Undo, IconX as Xmark } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import Tooltip from '../StudioTooltip';

/**
 * Adapted from the customUI registry recipe `batch-actions-bar`: a bar that rises with a selection
 * and acts on every selected record. After an action that changes or removes records it stays up
 * with an Undo, so the way back sits where the action was. Studio's version uses icon keys with
 * tooltips, Studio's Button and icon set, and leaves the noun to the caller.
 *
 * Entry rises and scales in; exit fades. Reduced motion drops the movement. While nothing is
 * selected and no Undo is offered, the bar is `inert`, so it leaves the tab order.
 */

export type BatchAction = {
  id: string;
  /** Tooltip and accessible name. */
  label: string;
  icon: React.ReactNode;
  /** A destructive action is the last one, in the destructive tone. */
  destructive?: boolean;
  disabled?: boolean;
};

/** The result of the last action and its way back. */
export type BatchNotice = { message: string; onUndo?: () => void };

export interface BatchActionsBarProps {
  /** Number of selected records. The bar rises when it is above zero. */
  count: number;
  /** The count with its noun, such as "12 images". */
  countLabel: string;
  actions: BatchAction[];
  onAction: (id: string) => void;
  onClear: () => void;
  clearLabel: string;
  undoLabel: string;
  /** Shown in place of the actions, with Undo, after an action that changed records. */
  notice?: BatchNotice | null;
  /** A short status, such as loading the selected entries; it disables the actions. */
  busyMessage?: string | null;
  /** Extra keys after the actions, such as an overflow menu. */
  extra?: React.ReactNode;
  /** Called when the bar sinks while focus is inside it, so the page can take focus back. */
  onReturnFocus?: () => void;
  ariaLabel: string;
  className?: string;
}

export function BatchActionsBar({
  count,
  countLabel,
  actions,
  onAction,
  onClear,
  clearLabel,
  undoLabel,
  notice,
  busyMessage,
  extra,
  onReturnFocus,
  ariaLabel,
  className,
}: BatchActionsBarProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const open = count > 0 || Boolean(notice);
  const regular = actions.filter((action) => !action.destructive);
  const destructive = actions.filter((action) => action.destructive);

  // The selection can clear before an async action publishes its Undo. Follow
  // the replacement only if the user hasn't moved to another control meanwhile.
  const returnedTo = React.useRef<Element | null>(null);
  const hadNotice = React.useRef(false);
  React.useLayoutEffect(() => {
    const previous = hadNotice.current;
    hadNotice.current = Boolean(notice);
    const root = rootRef.current;
    const active = document.activeElement;
    const returned = returnedTo.current;
    returnedTo.current = null;
    if (!root || (active !== document.body && active !== returned && !root.contains(active)))
      return;
    if (notice?.onUndo) root.querySelector<HTMLElement>('[data-batch-undo]')?.focus();
    else if (previous || (!open && root.contains(active))) {
      onReturnFocus?.();
      returnedTo.current = document.activeElement;
    }
  }, [notice, open, onReturnFocus]);

  const renderAction = (action: BatchAction) => (
    <Tooltip key={action.id} content={action.label} position="top">
      <Button
        type="button"
        variant={action.destructive ? 'destructive' : 'ghost'}
        size="icon"
        aria-label={action.label}
        disabled={action.disabled || Boolean(busyMessage)}
        onClick={() => onAction(action.id)}
      >
        {action.icon}
      </Button>
    </Tooltip>
  );

  return (
    <div className={['batch-actions-bar-frame', className].filter(Boolean).join(' ')}>
      <div
        ref={rootRef}
        role="region"
        aria-label={ariaLabel}
        data-slot="batch-actions-bar"
        onKeyDown={(event) => {
          // An empty Library has no grid to handle the shortcut.
          if (notice && event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            onClear();
          }
        }}
        data-state={open ? 'open' : 'closed'}
        inert={!open}
        className="batch-actions-bar"
      >
        {notice ? (
          <>
            <p role="status" className="batch-actions-bar-message">
              {notice.message}
            </p>
            {notice.onUndo ? (
              <Button type="button" variant="secondary" data-batch-undo="" onClick={notice.onUndo}>
                <Undo width={16} height={16} />
                {undoLabel}
              </Button>
            ) : null}
            <Tooltip content={clearLabel} position="top">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={clearLabel}
                onClick={onClear}
              >
                <Xmark width={16} height={16} />
              </Button>
            </Tooltip>
          </>
        ) : (
          <>
            <div className="batch-actions-bar-count">
              <span aria-live="polite">{busyMessage ?? countLabel}</span>
              <Tooltip content={clearLabel} position="top">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={clearLabel}
                  onClick={onClear}
                >
                  <Xmark width={16} height={16} />
                </Button>
              </Tooltip>
            </div>
            <div className="batch-actions-bar-actions" role="toolbar" aria-label={ariaLabel}>
              {regular.map(renderAction)}
              {extra}
              {destructive.length > 0 ? <span className="batch-actions-bar-divider" /> : null}
              {destructive.map(renderAction)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
