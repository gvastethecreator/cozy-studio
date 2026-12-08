import * as React from 'react';
import { Separator as SeparatorPrimitive } from '@ui-sdk/react/separator';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

/**
 * Instrument separator: a hairline inside a panel, a stronger rule, or an `etched` groove (a dark
 * line over a lit one) that reads as cut into the surface. A `label` sits in the middle of the line.
 */
const separatorVariants = cva('shrink-0', {
  variants: {
    variant: {
      default: 'bg-border/50',
      strong: 'bg-border',
      // The well color cuts the groove; a lit line under it catches the light.
      etched:
        'bg-well data-[orientation=horizontal]:shadow-[0_var(--border-size)_0_color-mix(in_oklab,var(--foreground)_calc(7%*var(--border-strength)),transparent)] data-[orientation=vertical]:shadow-[var(--border-size)_0_0_color-mix(in_oklab,var(--foreground)_calc(7%*var(--border-strength)),transparent)]',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

type SeparatorProps = React.ComponentProps<typeof SeparatorPrimitive> &
  VariantProps<typeof separatorVariants> & {
    /** Hides the line from assistive tech when it only decorates. */
    decorative?: boolean;
    /** Text in the middle of a horizontal line, such as a group name. */
    label?: React.ReactNode;
  };

/** The line draws at the theme's Border width; its color is the border at Border strength. */
const lineClass =
  'data-[orientation=horizontal]:h-(--border-size) data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-(--border-size)';

function Separator({
  className,
  orientation = 'horizontal',
  decorative = true,
  variant = 'default',
  label,
  ...props
}: SeparatorProps) {
  if (label != null && orientation === 'horizontal') {
    return (
      <div
        data-slot="separator"
        data-variant={variant}
        data-orientation="horizontal"
        role={decorative ? 'none' : 'separator'}
        aria-orientation={decorative ? undefined : 'horizontal'}
        className={cn('flex w-full items-center gap-3', className)}
        {...(props as React.ComponentProps<'div'>)}
      >
        <span
          aria-hidden="true"
          data-orientation="horizontal"
          className={cn(separatorVariants({ variant }), lineClass, 'flex-1')}
        />
        <span
          data-slot="separator-label"
          className="shrink-0 text-xs font-medium text-muted-foreground"
        >
          {label}
        </span>
        <span
          aria-hidden="true"
          data-orientation="horizontal"
          className={cn(separatorVariants({ variant }), lineClass, 'flex-1')}
        />
      </div>
    );
  }

  return (
    <SeparatorPrimitive
      data-variant={variant}
      orientation={orientation}
      decorative={decorative}
      className={cn(separatorVariants({ variant }), lineClass, className)}
      {...props}
    />
  );
}

export { Separator, separatorVariants };
