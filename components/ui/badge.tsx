import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * Compact status label: one line, 10 px semibold text, even side padding, 20 px tall. The shape
 * lives here; a caller passes only its tone (border, background and text color) in `className`.
 */
export function Badge({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="badge"
      className={cn(
        'inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] px-2 text-[10px] leading-none font-semibold tracking-normal whitespace-nowrap text-[color:var(--wb-muted)]',
        className,
      )}
      {...props}
    />
  );
}
