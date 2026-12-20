import { Combobox } from '@/components/ui/combobox';
import { useState, type ReactNode } from 'react';
import { useT } from '../../lib/i18n';

export interface StyleFilterOption {
  value: string;
  label: string;
  description?: string;
  count?: string;
  icon?: ReactNode;
}

function searchableText(text: string) {
  return text
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

export function StyleFilterCombobox({
  label,
  value,
  options,
  onChange,
  className = '',
}: {
  label: string;
  value: string | null;
  options: readonly StyleFilterOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);
  return (
    <div
      className={`style-filter-combobox ${className}`}
      data-tooltip-off
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLInputElement) setOpen(true);
      }}
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <Combobox
        open={open}
        onOpenChange={setOpen}
        aria-label={label}
        value={value}
        onValueChange={(next) => {
          if (next !== null) onChange(next);
        }}
        options={[...options]}
        leading={selected?.icon}
        placeholder={selected?.label ?? label}
        filter={(option, query) => {
          const text = searchableText(
            `${option.label} ${option.description ?? ''} ${option.value}`,
          );
          return searchableText(query)
            .trim()
            .split(/\s+/)
            .every((term) => text.includes(term));
        }}
        renderOption={(option) => {
          const item = options.find((row) => row.value === option.value);
          return (
            <div className="flex min-w-0 items-center gap-2">
              {item?.icon}
              <span className="min-w-0 flex-1">
                {option.label}
                {option.description && (
                  <small className="block text-muted-foreground">{option.description}</small>
                )}
              </span>
              {item?.count && <small className="text-muted-foreground">{item.count}</small>}
            </div>
          );
        }}
        emptyLabel={t('styleCatalog.noMatches')}
        className="w-full [&_[data-slot=combobox-clear]]:hidden [&_input]:outline-none!"
        popupClassName="max-h-80 [&_[role=option]]:font-normal!"
      />
    </div>
  );
}
