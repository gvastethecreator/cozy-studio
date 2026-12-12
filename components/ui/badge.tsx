import type { ComponentProps } from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger';

/** The shared badge surface also fits a button or a non-React editor token via data-slot="badge". */
export function Badge({
  tone = 'neutral',
  ...props
}: ComponentProps<'span'> & { tone?: BadgeTone }) {
  return <span data-slot="badge" data-tone={tone} {...props} />;
}
