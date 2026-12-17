// The small visual controls of a workflow dock. Each one shows its value without words; the name
// and the explanation are in the tooltip.
import React, { useEffect, useRef } from 'react';
import { InputNumberField } from '@/components/ui/number-field';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Slider } from '@/components/ui/Slider';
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
  /** What the choice does, in the tooltip. */
  hint?: string;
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
  const tiles = useRef<HTMLDivElement>(null);
  // A choice outside the visible part of the row comes into view, without moving the page.
  useEffect(() => {
    const scroll = tiles.current?.closest('.workflow-dock-scroll');
    const tile = tiles.current?.querySelector('[aria-checked="true"]');
    if (!scroll || !tile) return;
    const view = scroll.getBoundingClientRect();
    const box = tile.getBoundingClientRect();
    if (box.left < view.left || box.right > view.right)
      scroll.scrollLeft += box.left - view.left - (view.width - box.width) / 2;
  }, [value]);
  return (
    <div
      ref={tiles}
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
            data-tooltip={choice.hint}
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
    <div className="dock-stepper">
      <span className="dock-stepper-label" data-tooltip={hint}>
        {label}
      </span>
      <InputNumberField
        size="sm"
        className="dock-number"
        aria-label={label}
        decrementAriaLabel={t('dock.stepper.less')}
        incrementAriaLabel={t('dock.stepper.more')}
        value={value}
        min={min}
        max={max}
        onValueChange={(next) => onChange(Math.round(next))}
      />
    </div>
  );
}

/** A number between two ends: drag for the feel, type for the exact value. */
export function RangeField({
  label,
  inputLabel = label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  inputLabel?: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const { t } = useT();
  const set = (next: number) => {
    if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, Math.round(next))));
  };
  return (
    <div className="dock-range">
      <Slider aria-label={label} min={min} max={max} step={1} value={value} onValueChange={set} />
      <InputNumberField
        size="sm"
        className="dock-number"
        aria-label={inputLabel}
        decrementAriaLabel={t('dock.stepper.less')}
        incrementAriaLabel={t('dock.stepper.more')}
        value={value}
        min={min}
        max={max}
        suffix={unit}
        onValueChange={set}
      />
    </div>
  );
}

/** One of several words, when the words are too long to stand side by side. */
export function OptionList<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <Select<string>
      value={value}
      onValueChange={(next: string | null) => {
        if (next !== null) onChange(next as T);
      }}
      items={options.map((option) => ({ value: option.id, label: option.label }))}
      modal={false}
    >
      <SelectTrigger size="sm" aria-label={label} className="w-full min-w-0">
        <span className="min-w-0 flex-1 truncate text-left">
          {options.find((option) => option.id === value)?.label}
        </span>
      </SelectTrigger>
      <SelectContent align="end">
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
