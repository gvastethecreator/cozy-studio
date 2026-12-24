import { useId, useState, type ReactNode, type Ref } from 'react';
import { IconChevronDown as Chevron } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useT } from '../../lib/i18n';
import type { SettingsRowId } from '../../lib/settingsSchema';
import { SettingsListRow } from './SettingsLayout';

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
  flat = false,
}: {
  id: string;
  labelledBy: string;
  open: boolean;
  children: ReactNode;
  regionRef?: Ref<HTMLDivElement>;
  /** Settings of the item, lined up with its name: no well, so their controls keep their tone. */
  flat?: boolean;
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
        <div
          className={cn(
            'mb-2 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-(--space-3) text-xs leading-relaxed [&>:first-child]:border-t-0 [&>:first-child]:pt-0',
            flat
              ? 'settings-row-details-flat'
              : 'rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] p-(--space-3)',
          )}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function RowMark({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="settings-provider-row-icon">
      {children}
    </span>
  );
}

/** A list row with more behind its arrow. */
export function UnfoldingRow({
  mark,
  name,
  badge,
  state,
  action,
  startOpen = false,
  row,
  children,
}: {
  mark: ReactNode;
  name: string;
  badge?: ReactNode;
  state: ReactNode;
  action?: ReactNode;
  startOpen?: boolean;
  /** The setting it is, for the search and for links. */
  row?: SettingsRowId;
  children: ReactNode;
}) {
  const { t } = useT();
  const nameId = useId();
  const detailsId = useId();
  const [open, setOpen] = useState(startOpen);
  const [wasStartOpen, setWasStartOpen] = useState(startOpen);
  if (wasStartOpen !== startOpen) {
    setWasStartOpen(startOpen);
    if (startOpen) setOpen(true);
  }
  return (
    <SettingsListRow
      data-settings-row={row}
      mark={mark}
      name={<span id={nameId}>{name}</span>}
      badge={badge}
      detail={state}
      action={
        <>
          {action}
          <RowDetailsButton
            open={open}
            onOpenChange={setOpen}
            controls={detailsId}
            label={t('extensions.row.details', { name })}
          />
        </>
      }
    >
      <RowDetails id={detailsId} labelledBy={nameId} open={open}>
        {children}
      </RowDetails>
    </SettingsListRow>
  );
}

export type RowTone = 'ready' | 'busy' | 'warning' | 'muted' | 'accent' | 'danger';

const DOTS: Record<RowTone, string> = {
  ready: 'bg-[color:var(--wb-success)]',
  busy: 'bg-[color:var(--wb-warning)] animate-pulse motion-reduce:animate-none',
  warning: 'bg-[color:var(--wb-warning)]',
  muted: 'bg-[color:var(--wb-muted)] opacity-75',
  accent: 'bg-[color:var(--wb-accent)]',
  danger: 'bg-[color:var(--wb-danger)]',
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
