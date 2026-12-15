import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import React, { useId, useRef, useState } from 'react';
import { IconColorPicker as Pipette } from '@tabler/icons-react';

import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import { t } from '../../lib/i18n';

interface ControlDropdownProps {
  title?: string;
  icon: React.ReactNode;
  label: string;
  options: string[];
  onSelect: (v: string) => void;
}

export const ControlDropdown: React.FC<ControlDropdownProps> = ({
  title,
  icon,
  label,
  options,
  onSelect,
}) => {
  const labelId = useId();
  useT();
  const shownLabel = recipeOptionLabel(label);

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {title && (
        <span
          id={labelId}
          className="pl-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]"
        >
          {title}
        </span>
      )}
      <Select<string>
        value={label}
        onValueChange={(value: string | null) => {
          if (value !== null) onSelect(value);
        }}
        items={options.map((value) => ({ value, label: recipeOptionLabel(value) }))}
        modal={false}
      >
        <SelectTrigger
          aria-labelledby={title ? labelId : undefined}
          aria-label={title ? undefined : shownLabel}
          data-tooltip={shownLabel}
          className="w-full min-w-0 gap-2"
        >
          <span className="shrink-0 text-muted-foreground">{icon}</span>
          <span className="min-w-0 flex-1 truncate text-left">{shownLabel}</span>
        </SelectTrigger>
        <SelectContent align="start" className="min-w-[190px] max-h-60">
          {options.map((opt) => (
            <SelectItem key={opt} value={opt}>
              {recipeOptionLabel(opt)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};

export const MinimalColorPicker: React.FC<{ color: string; onChange: (c: string) => void }> = ({
  color,
  onChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const nativePickerRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  return (
    <div className="relative">
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger
          render={<Button variant="ghost" />}
          ref={triggerRef}
          type="button"
          style={{ backgroundColor: color }}
          aria-label={t('recipe.colorPicker.open')}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-controls={popoverId}
          className="group relative flex h-10 w-12 items-center justify-center overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] transition-[border-color,scale] hover:border-[color:var(--wb-border)] studio-pressable"
        >
          <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-10 mix-blend-overlay" />
          <Pipette
            width={14}
            height={14}
            className="text-[color:var(--wb-ink)] drop-shadow-md opacity-0 group-hover:opacity-100 transition-opacity"
          />
        </PopoverTrigger>
        <PopoverContent
          id={popoverId}
          align="start"
          aria-label={t('recipe.colorPicker.title')}
          className="recipe-control-popover min-w-[200px] p-3"
        >
          <Button
            variant="ghost"
            type="button"
            data-dropdown-item
            onClick={() => nativePickerRef.current?.click()}
            className="flex h-8 w-full items-center justify-center gap-2 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <Pipette width={12} height={12} /> {t('recipe.colorPicker.custom')}
          </Button>
          <Input
            ref={nativePickerRef}
            type="color"
            value={color}
            onChange={(e) => onChange(e.target.value)}
            aria-label={t('recipe.colorPicker.pickCustom')}
            className="pointer-events-none absolute opacity-0"
          />
        </PopoverContent>
      </Popover>
    </div>
  );
};
