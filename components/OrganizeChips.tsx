import { IconPlus as Plus, IconX as X } from '@tabler/icons-react';
import type { CSSProperties, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * A tag or a collection as one switch for the whole selection. In some of the images, the chip adds
 * the rest and its cross takes it from them.
 */
export function OrganizeChip({
  mark,
  color,
  name,
  held,
  total,
  removeLabel,
  disabled,
  onToggle,
  onRemove,
  ...control
}: {
  mark?: ReactNode;
  color?: string | null;
  name: string;
  /** How many of the selected images have it. */
  held: number;
  total: number;
  removeLabel: string;
  /** A save is running. The chip keeps the focus and ignores the click. */
  disabled: boolean;
  onToggle: () => void;
  onRemove: () => void;
  role?: 'checkbox';
  'aria-label': string;
}) {
  const state = held === total ? 'all' : held ? 'some' : 'none';
  return (
    <span className="organize-chip" data-state={state}>
      <button
        type="button"
        aria-disabled={disabled}
        onClick={disabled ? undefined : onToggle}
        {...(control.role
          ? { 'aria-checked': state === 'some' ? 'mixed' : state === 'all' }
          : { 'data-tooltip': control['aria-label'] })}
        {...control}
      >
        {color ? (
          <span
            aria-hidden="true"
            className="organize-chip-dot"
            style={{ '--chip-color': color } as CSSProperties}
          />
        ) : (
          mark
        )}
        <span className="wrap-anywhere">{name}</span>
        {held && total > 1 ? (
          <span className="organize-chip-count">
            {held}/{total}
          </span>
        ) : null}
      </button>
      {state === 'some' ? (
        <button
          type="button"
          className="organize-chip-remove"
          aria-disabled={disabled}
          aria-label={removeLabel}
          data-tooltip={removeLabel}
          onClick={disabled ? undefined : onRemove}
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

/** The last chip of a row: type a name, then Enter or its plus. */
export function NewChipForm({
  submitLabel,
  busy,
  canSubmit,
  onSubmit,
  ...input
}: Omit<React.ComponentProps<typeof Input>, 'onSubmit'> & {
  submitLabel: string;
  busy: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
}) {
  return (
    <form
      className="organize-chip organize-chip-new"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <Button
        type="submit"
        variant="ghost"
        size="icon-xs"
        disabled={busy || !canSubmit}
        aria-label={submitLabel}
        data-tooltip={submitLabel}
      >
        <Plus aria-hidden="true" />
      </Button>
      <Input readOnly={busy} {...input} />
    </form>
  );
}
