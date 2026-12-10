// Small dock controls shared by the step-based workflows (Parallax, Relight).
import React from 'react';
import { IconInfoCircle as InfoIcon } from '@tabler/icons-react';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';

export function StepHeading({
  index,
  hint,
  children,
}: {
  index: number;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <h4 className="flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className="inline-flex size-4 items-center justify-center rounded-full bg-[color:var(--wb-well)] font-mono text-[10px] text-[color:var(--wb-muted)]"
      >
        {index}
      </span>
      {children}
      {hint ? <Hint text={hint} /> : null}
    </h4>
  );
}

/** An info icon whose explanation shows in the Studio tooltip. */
export function Hint({ text }: { text: string }) {
  return (
    <span
      role="img"
      tabIndex={0}
      aria-label={text}
      data-tooltip={text}
      className="inline-flex shrink-0 cursor-help text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
    >
      <InfoIcon width={13} height={13} aria-hidden="true" />
    </span>
  );
}

export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; hint?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="create-option-row">
      <span className="create-option-label">{label}</span>
      <ToggleGroup
        aria-label={label}
        size="sm"
        required
        value={[value]}
        onValueChange={(next: string[]) => {
          if (next[0]) onChange(next[0] as T);
        }}
        className="create-option-segments"
      >
        {options.map((item) => (
          <Toggle
            key={item.value}
            value={item.value}
            data-tooltip={item.hint}
            className="h-7 min-w-0 px-2 text-xs"
          >
            {item.label}
          </Toggle>
        ))}
      </ToggleGroup>
    </div>
  );
}

export function Note({
  tone = 'muted',
  children,
}: {
  tone?: 'muted' | 'warn';
  children: React.ReactNode;
}) {
  return (
    <p
      role={tone === 'warn' ? 'status' : undefined}
      className={`text-[11px] leading-snug ${
        tone === 'warn' ? 'text-[color:var(--wb-warning)]' : 'text-[color:var(--wb-muted)]'
      }`}
    >
      {children}
    </p>
  );
}

export function ExperimentalBadge({ label, hint }: { label: string; hint: string }) {
  return (
    <span
      tabIndex={0}
      data-tooltip={hint}
      className="inline-flex shrink-0 cursor-help rounded-full border border-[color:var(--wb-warning)] px-1.5 text-[10px] font-medium text-[color:var(--wb-warning)]"
    >
      {label}
    </span>
  );
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
