import * as React from 'react';
import { IconX as X } from '@tabler/icons-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** A dialog that is open while it is mounted: `close` plays the exit, then `onClosed` unmounts it. */
export function useTaskDialog(onClosed: () => void) {
  const [open, setOpen] = React.useState(true);
  return { open, close: () => setOpen(false), onClosed };
}

const WIDTHS = {
  sm: 'sm:max-w-[27.5rem]',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-[55rem]',
  full: 'h-[90dvh] w-[94vw] max-w-none sm:max-w-none',
} as const;

type TaskAction = Pick<ButtonProps, 'variant' | 'disabled' | 'status' | 'pendingLabel'> & {
  label: React.ReactNode;
  /** Leave it out to submit the form (`onSubmit`). */
  onClick?: () => void;
};

/**
 * The one frame of a task: title and close above, the content, and one main action below. Only the
 * content scrolls, so the title and the action never leave the view.
 */
export function TaskDialog({
  dialog,
  title,
  tooltip,
  hint,
  aside,
  size = 'sm',
  busy = false,
  closeLabel,
  closeOnOutsidePress,
  start,
  cancel,
  action,
  footer,
  onSubmit,
  className,
  bodyClassName,
  children,
  ...props
}: Omit<React.ComponentProps<typeof DialogContent>, 'title' | 'children' | 'onSubmit'> & {
  dialog: { open: boolean; close: () => void; onClosed?: () => void };
  title: string;
  /** More about the task, on its title. */
  tooltip?: string;
  /** One line below the title: what the task changes. */
  hint?: React.ReactNode;
  /** Controls beside the title. */
  aside?: React.ReactNode;
  size?: keyof typeof WIDTHS;
  /** Work that must finish: it holds the dialog open. */
  busy?: boolean;
  /** What the cross does, when it is not a plain close. */
  closeLabel?: string;
  closeOnOutsidePress?: boolean;
  /** Left side of the footer: a count, or a secondary action. */
  start?: React.ReactNode;
  /** Text of the way out; `null` when the changes are already saved. */
  cancel?: string | null;
  action?: TaskAction;
  /** In place of Cancel and the main action. */
  footer?: React.ReactNode;
  onSubmit?: () => void;
  bodyClassName?: string;
  children?: React.ReactNode;
}) {
  const close = () => {
    if (!busy) dialog.close();
  };
  const { label, onClick, ...actionProps } = action ?? {};
  const closeText = closeLabel ?? t('settings.chrome.close');
  const Frame = onSubmit ? 'form' : 'div';
  return (
    <Dialog
      open={dialog.open}
      closeOnOutsidePress={closeOnOutsidePress}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) dialog.onClosed?.();
      }}
    >
      <DialogContent
        showCloseButton={false}
        // A dialog opened from a card must not click the card.
        onClick={(event) => event.stopPropagation()}
        className={cn('gap-0 overflow-hidden p-0', WIDTHS[size], className)}
        {...props}
      >
        <Frame
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          onSubmit={
            onSubmit
              ? (event: React.FormEvent) => {
                  event.preventDefault();
                  onSubmit();
                }
              : undefined
          }
        >
          <header className="flex flex-wrap items-start gap-x-3 gap-y-2 py-4 pr-3 pl-5">
            <div className="min-w-0 flex-1">
              <DialogTitle
                data-tooltip={tooltip}
                className="w-fit [font-family:var(--app-heading-font-family)] text-[1.0625rem] pt-1 leading-6 wrap-anywhere"
              >
                {title}
              </DialogTitle>
              {hint ? <DialogDescription className="text-xs">{hint}</DialogDescription> : null}
            </div>
            {aside ? (
              // Its own line on a phone, so the title and the cross stay together.
              <div className="order-last w-full sm:order-none sm:w-auto">{aside}</div>
            ) : null}
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={closeText}
              data-tooltip={closeText}
              disabled={busy}
              onClick={close}
              className="text-[color:var(--wb-muted)]"
            >
              <X aria-hidden="true" />
            </Button>
          </header>
          <div
            className={cn(
              'custom-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5 text-[0.8125rem]',
              bodyClassName,
            )}
          >
            {children}
          </div>
          {footer || action || start ? (
            <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[color:var(--wb-line)] py-3 pr-4 pl-5">
              <div className="min-w-0 text-xs text-[color:var(--wb-muted)]">{start}</div>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {footer}
                {action && cancel !== null ? (
                  <Button variant="ghost" type="button" disabled={busy} onClick={close}>
                    {cancel ?? t('confirm.cancel')}
                  </Button>
                ) : null}
                {action ? (
                  <Button type={onClick ? 'button' : 'submit'} onClick={onClick} {...actionProps}>
                    {label}
                  </Button>
                ) : null}
              </div>
            </footer>
          ) : null}
        </Frame>
      </DialogContent>
    </Dialog>
  );
}
