import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import {
  Overlay,
  OverlayTrigger,
  OverlayClose,
  OverlayBackdrop,
  OverlayContent,
  OverlayHeader,
  OverlayFooter,
  OverlayTitle,
  OverlayDescription,
} from '@/components/ui/overlay';
import { cn } from '@/lib/utils';

const dialogContentVariants = cva('', {
  variants: {
    variant: {
      default: '',
      // A step above the page's dialogs: a lit top edge, a deeper drop under the overlay
      // shadow and, in dark, a lighter surface step; light keeps the white floating surface.
      elevated:
        'bg-(--floating-background) shadow-[var(--edge-highlight),var(--shadow-overlay),var(--shadow-elevated)] backdrop-blur-(--floating-blur) dark:bg-[color-mix(in_oklab,var(--floating-background),var(--foreground)_6%)]',
      bare: 'bg-background shadow-none',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

/** `role="alertdialog"` asks for an explicit choice: outside presses do not close it. */
function Dialog({ ...props }: React.ComponentProps<typeof Overlay>) {
  return <Overlay {...props} />;
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof OverlayTrigger>) {
  return <OverlayTrigger data-name="dialog-trigger" {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof OverlayClose>) {
  return <OverlayClose data-name="dialog-close" {...props} />;
}

function DialogOverlay({ ...props }: React.ComponentProps<typeof OverlayBackdrop>) {
  return <OverlayBackdrop data-name="dialog-overlay" {...props} />;
}

type DialogContentProps = Omit<React.ComponentProps<typeof OverlayContent>, 'variant'> &
  VariantProps<typeof dialogContentVariants>;

function DialogContent({
  showCloseButton,
  variant = 'default',
  className,
  ...props
}: DialogContentProps) {
  return (
    <OverlayContent
      showCloseButton={showCloseButton}
      data-name="dialog-content"
      data-appearance={variant}
      // The panel carries the theme's edge in the floating tone, so an installed dialog matches the
      // stage.
      className={
        typeof className === 'function'
          ? (state) =>
              cn(
                'border border-(--floating-border)',
                dialogContentVariants({ variant }),
                className(state),
              )
          : cn('border border-(--floating-border)', dialogContentVariants({ variant }), className)
      }
      {...props}
    />
  );
}

function DialogHeader(props: React.ComponentProps<typeof OverlayHeader>) {
  return <OverlayHeader data-slot="dialog-header" {...props} />;
}

function DialogFooter(props: React.ComponentProps<typeof OverlayFooter>) {
  return <OverlayFooter data-slot="dialog-footer" {...props} />;
}

function DialogTitle(props: React.ComponentProps<typeof OverlayTitle>) {
  return <OverlayTitle data-name="dialog-title" {...props} />;
}

function DialogDescription(props: React.ComponentProps<typeof OverlayDescription>) {
  return <OverlayDescription data-name="dialog-description" {...props} />;
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogTitle,
  DialogTrigger,
  dialogContentVariants,
};
