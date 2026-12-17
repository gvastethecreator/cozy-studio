import React, { useId } from 'react';

import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/select';
import { useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';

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
