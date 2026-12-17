// The small visual controls of a workflow dock. Each one shows its value without words; the name
// and the explanation are in the tooltip.
import React from 'react';
import { IconMinus as Minus, IconPlus as Plus } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useT } from '../../../lib/i18n';

const ARROWS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowDown: -1,
  ArrowRight: 1,
  ArrowUp: 1,
};

/** Arrow keys move the choice and the focus, like a native radio group. */
function moveChoice<T extends string>(
  event: React.KeyboardEvent<HTMLElement>,
  ids: readonly T[],
  current: T | null,
  onChange: (id: T) => void,
) {
  const step = ARROWS[event.key];
  if (!step || !ids.length) return;
  event.preventDefault();
  const from = current ? ids.indexOf(current) : -1;
  const next = ids[(from + step + ids.length) % ids.length]!;
  onChange(next);
  event.currentTarget.querySelector<HTMLElement>(`[data-choice="${next}"]`)?.focus();
}

export interface DockChoice<T extends string> {
  id: T;
  label: string;
  /** A picture of the result, made from the person's own image when that is free. */
  image?: string | null;
  /** Shown while there is no picture. */
  glyph?: React.ReactNode;
}

/** The main choice: pictures with one word. */
export function ChoiceTiles<T extends string>({
  label,
  value,
  changed = false,
  choices,
  onChange,
}: {
  label: string;
  /** The choice the values started from. */
  value: T | null;
  /** A value was moved away from the choice. */
  changed?: boolean;
  choices: readonly DockChoice<T>[];
  onChange: (id: T) => void;
}) {
  const ids = choices.map((choice) => choice.id);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="dock-tiles"
      onKeyDown={(event) => moveChoice(event, ids, value, onChange)}
    >
      {choices.map((choice, index) => {
        const selected = choice.id === value;
        return (
          <button
            key={choice.id}
            type="button"
            role="radio"
            aria-checked={selected}
            data-choice={choice.id}
            data-changed={(selected && changed) || undefined}
            tabIndex={selected || (!value && index === 0) ? 0 : -1}
            className="dock-tile"
            onClick={() => onChange(choice.id)}
          >
            <span className="dock-tile-picture" aria-hidden="true">
              {choice.image ? <img src={choice.image} alt="" draggable={false} /> : choice.glyph}
            </span>
            <span className="dock-tile-label">{choice.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Colors with one press, and any color at the end. */
export function ColorSwatches({
  label,
  anyLabel,
  value,
  colors,
  onChange,
}: {
  label: string;
  anyLabel: string;
  value: string;
  colors: readonly { color: string; label: string }[];
  onChange: (color: string) => void;
}) {
  const known = colors.some((item) => item.color === value);
  const ids = colors.map((item) => item.color);
  return (
    <div className="dock-swatches" role="group" aria-label={label}>
      <div
        role="radiogroup"
        aria-label={label}
        className="contents"
        onKeyDown={(event) => moveChoice(event, ids, known ? value : null, onChange)}
      >
        {colors.map((item, index) => (
          <button
            key={item.color}
            type="button"
            role="radio"
            aria-checked={item.color === value}
            aria-label={item.label}
            data-tooltip={item.label}
            data-choice={item.color}
            tabIndex={item.color === value || (!known && index === 0) ? 0 : -1}
            className="dock-swatch"
            style={{ '--swatch': item.color } as React.CSSProperties}
            onClick={() => onChange(item.color)}
          />
        ))}
      </div>
      <label
        className="dock-swatch dock-swatch-any"
        data-selected={!known || undefined}
        data-tooltip={anyLabel}
        style={{ '--swatch': value } as React.CSSProperties}
      >
        <input
          type="color"
          aria-label={anyLabel}
          value={value}
          onChange={(event) => onChange(event.target.value.toLowerCase())}
        />
      </label>
    </div>
  );
}

/** Two to four pictures in one well. */
export function IconChoice<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  choices: readonly { id: T; label: string; icon: React.ReactNode }[];
  onChange: (id: T) => void;
}) {
  const ids = choices.map((choice) => choice.id);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="dock-icon-choice"
      onKeyDown={(event) => moveChoice(event, ids, value, onChange)}
    >
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          role="radio"
          aria-checked={choice.id === value}
          aria-label={choice.label}
          data-tooltip={choice.label}
          data-choice={choice.id}
          tabIndex={choice.id === value ? 0 : -1}
          onClick={() => onChange(choice.id)}
        >
          {choice.icon}
        </button>
      ))}
    </div>
  );
}

/** Words or numbers in one well, for values that have no picture. */
export function TextChoice<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  choices: readonly { id: T; label: string; disabled?: boolean }[];
  onChange: (id: T) => void;
}) {
  const ids = choices.filter((choice) => !choice.disabled).map((choice) => choice.id);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="dock-text-choice"
      onKeyDown={(event) => moveChoice(event, ids, value, onChange)}
    >
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          role="radio"
          aria-checked={choice.id === value}
          disabled={choice.disabled}
          data-choice={choice.id}
          tabIndex={choice.id === value ? 0 : -1}
          onClick={() => onChange(choice.id)}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

/** A quantity as bars. The name of the level is its tooltip. */
export function LevelBars({
  label,
  levels,
  value,
  onChange,
  showValue = false,
}: {
  label: string;
  /** One name per level, from the smallest. */
  levels: readonly string[];
  value: number;
  onChange: (value: number) => void;
  showValue?: boolean;
}) {
  const last = levels.length - 1;
  const set = (next: number) => onChange(Math.min(last, Math.max(0, next)));
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={value}
      aria-valuetext={levels[value]}
      data-tooltip={`${label} · ${levels[value]}`}
      className="dock-levels"
      onClick={(event) => {
        const bars = [...event.currentTarget.querySelectorAll('[data-level]')];
        const at = bars.findIndex((bar) => event.clientX <= bar.getBoundingClientRect().right + 2);
        set(at < 0 ? last : at);
      }}
      onKeyDown={(event) => {
        const step = ARROWS[event.key];
        if (!step && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        set(event.key === 'Home' ? 0 : event.key === 'End' ? last : value + step!);
      }}
    >
      <span className="dock-levels-bars" aria-hidden="true">
        {levels.map((name, index) => (
          <span
            key={name}
            data-level={index}
            data-on={index <= value || undefined}
            style={{ height: `${Math.round(((index + 1) / levels.length) * 100)}%` }}
          />
        ))}
      </span>
      {showValue ? (
        <span className="dock-levels-value" aria-hidden="true">
          {levels[value]}
        </span>
      ) : null}
    </div>
  );
}

/** One thing that is on or off. */
export function IconSwitch({
  label,
  hint,
  pressed,
  onChange,
  children,
}: {
  label: string;
  hint?: string;
  pressed: boolean;
  onChange: (pressed: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      data-tooltip={hint ?? label}
      className="dock-icon-switch"
      onClick={() => onChange(!pressed)}
    >
      {children}
    </button>
  );
}

/** A small whole number, with the cost or the meaning in the tooltip. */
export function Stepper({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const { t } = useT();
  return (
    <div className="dock-stepper" role="group" aria-label={label}>
      <span className="dock-stepper-label" data-tooltip={hint}>
        {label}
      </span>
      <span className="dock-stepper-keys">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t('dock.stepper.less')}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          <Minus aria-hidden="true" />
        </Button>
        <output aria-live="polite">{value}</output>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t('dock.stepper.more')}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          <Plus aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}
