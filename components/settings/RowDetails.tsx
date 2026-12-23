import type { ReactNode, Ref } from 'react';
import { IconChevronDown as Chevron } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// The unfolding part of a list row, the same for extensions and providers.

/** The arrow at the end of a row. `controls` is the id of its details. */
export function RowDetailsButton({
  open,
  onOpenChange,
  controls,
  label,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  controls: string;
  label: string;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      data-tooltip={label}
      onClick={() => onOpenChange(!open)}
    >
      <Chevron
        aria-hidden="true"
        className={cn(
          'transition-transform duration-200 motion-reduce:transition-none',
          open && 'rotate-180',
        )}
      />
    </Button>
  );
}

/** Unfolds softly under its row. Closed, its controls cannot take focus. */
export function RowDetails({
  id,
  labelledBy,
  open,
  children,
  regionRef,
}: {
  id: string;
  labelledBy: string;
  open: boolean;
  children: ReactNode;
  regionRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={regionRef}
      id={id}
      role="region"
      aria-labelledby={labelledBy}
      inert={!open}
      className="col-span-full grid min-w-0 transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none"
      style={{ gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0 }}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="mb-2 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-(--space-3) rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] p-(--space-3) text-xs leading-relaxed [&>:first-child]:border-t-0 [&>:first-child]:pt-0">
          {children}
        </div>
      </div>
    </div>
  );
}

export type RowTone = 'ready' | 'busy' | 'warning' | 'muted';

const DOTS: Record<RowTone, string> = {
  ready: 'bg-[color:var(--wb-success)]',
  busy: 'bg-[color:var(--wb-warning)] animate-pulse motion-reduce:animate-none',
  warning: 'bg-[color:var(--wb-warning)]',
  muted: 'bg-[color:var(--wb-muted)] opacity-75',
};

/** The state of a list row: a dot and the words that say the same. */
export function RowState({ tone, children }: { tone: RowTone | null; children: ReactNode }) {
  return (
    <span className="settings-provider-row-state">
      {tone ? (
        <span
          aria-hidden="true"
          className={cn('mt-[0.4375rem] size-1.5 shrink-0 rounded-full', DOTS[tone])}
        />
      ) : null}
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}

/** Label and value rows inside the details; each row is a `WidgetRow`. */
export function DetailFacts({ children }: { children: ReactNode }) {
  return (
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-4 gap-y-1.5">
      {children}
    </dl>
  );
}
