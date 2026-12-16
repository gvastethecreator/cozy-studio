import type { ReactNode } from 'react';
import { IconAlertTriangleFilled, IconSettings } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// The parts every status bar panel is built from: ComfyUI, usage, the agent and Studio itself.

/** What the panel is and how it is: icon tile, title and one quiet state line. */
export function WidgetHeader({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  /** The state line: a dot and one word, with what belongs to it. */
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_7%,transparent)] text-[color:var(--wb-ink)] shadow-[var(--shadow-raised)]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className="block truncate text-sm font-semibold text-[color:var(--wb-ink)]"
          title={title}
        >
          {title}
        </span>
        <span
          role="status"
          className="flex min-w-0 items-center gap-1.5 text-[color:var(--wb-muted)]"
        >
          {children}
        </span>
      </span>
      {action}
    </div>
  );
}

/** The gear at the header's end. */
export function WidgetSettingsButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="self-start"
      aria-label={label}
      data-tooltip={label}
      onClick={onClick}
    >
      <IconSettings aria-hidden="true" />
    </Button>
  );
}

/** Aligned label and value rows. */
export function WidgetRows({ children }: { children: ReactNode }) {
  return (
    <dl className="comfy-fade m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_5%,transparent)] px-3 py-2.5">
      {children}
    </dl>
  );
}

export function WidgetRow({
  label,
  children,
  className,
  title,
  note,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
  /** The whole value, for one that can be cut. */
  title?: string;
  /** What the row means, as a tooltip. */
  note?: string;
}) {
  return (
    <>
      <dt className="text-[color:var(--wb-muted)]" data-tooltip={note}>
        {label}
      </dt>
      <dd
        className={cn('m-0 min-w-0 text-[color:var(--wb-ink)]', className)}
        title={title}
        data-tooltip={note}
      >
        {children}
      </dd>
    </>
  );
}

/** The reason something is wrong; the fix goes beside or below it. */
export function WidgetNotice({
  tone,
  children,
  alert = false,
}: {
  tone: 'warning' | 'danger';
  children: ReactNode;
  alert?: boolean;
}) {
  return (
    <div
      role={alert ? 'alert' : undefined}
      className={cn(
        'comfy-fade flex items-start gap-2 rounded-[var(--wb-radius)] px-3 py-2.5 text-[color:var(--wb-ink)]',
        tone === 'danger'
          ? 'bg-[color-mix(in_srgb,var(--wb-danger)_12%,transparent)]'
          : 'bg-[color-mix(in_srgb,var(--wb-warning)_14%,transparent)]',
      )}
    >
      <IconAlertTriangleFilled
        aria-hidden="true"
        className={cn(
          'mt-px size-3.5 shrink-0',
          tone === 'danger' ? 'text-[color:var(--wb-danger)]' : 'text-[color:var(--wb-warning)]',
        )}
      />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}
