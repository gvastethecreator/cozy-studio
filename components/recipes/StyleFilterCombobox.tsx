import { Input } from '@/components/ui/input';
import { Check, NavArrowDown } from 'iconoir-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [popup, setPopup] = useState({ above: false, maxHeight: 320 });
  const selected = options.find((option) => option.value === value);
  const terms = searchableText(query).trim().split(/\s+/);
  const matches = open
    ? options.filter((option) => {
        const text = searchableText(`${option.label} ${option.description ?? ''} ${option.value}`);
        return terms.every((term) => text.includes(term));
      })
    : [];
  const visibleActiveIndex = Math.min(activeIndex, matches.length - 1);
  const active = matches[visibleActiveIndex];

  useEffect(() => {
    const option = activeOption.current;
    const scroller = option?.parentElement?.parentElement;
    if (!open || !option || !scroller) return;
    const bounds = scroller.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.top < bounds.top) scroller.scrollTop -= bounds.top - row.top;
    if (row.bottom > bounds.bottom) scroller.scrollTop += row.bottom - bounds.bottom;
  }, [open, visibleActiveIndex]);

  useLayoutEffect(() => {
    const node = anchor.current;
    if (!open || !node) return;
    const surface = node.closest('[data-style-catalog-root], [data-style-browser-root]');
    const viewport = window.visualViewport;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      const boundary = surface?.getBoundingClientRect();
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const top = boundary?.height ? Math.max(boundary.top, viewportTop) : viewportTop;
      const bottom = boundary?.height ? Math.min(boundary.bottom, viewportBottom) : viewportBottom;
      const below = bottom - rect.bottom - 8;
      const above = rect.top - top - 8;
      const placeAbove = below < 180 && above > below;
      setPopup({
        above: placeAbove,
        maxHeight: Math.max(32, Math.min(320, placeAbove ? above : below)),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (surface) observer.observe(surface);
    window.addEventListener('resize', measure);
    viewport?.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      viewport?.removeEventListener('resize', measure);
    };
  }, [open]);

  const show = () => {
    setQuery('');
    setActiveIndex(
      Math.max(
        0,
        options.findIndex((option) => option.value === value),
      ),
    );
    setOpen(true);
  };
  const choose = (option: StyleFilterOption) => {
    setOpen(false);
    onChange(option.value);
  };

  return (
    <div className={`style-filter-combobox ${className}`} ref={anchor}>
      <div
        className="style-filter-field"
        onClick={() => {
          input.current?.focus();
          if (!open) show();
        }}
      >
        {selected?.icon && <span className="shrink-0 pl-2">{selected.icon}</span>}
        <Input
          ref={input}
          role="combobox"
          aria-label={label}
          data-tooltip-off
          aria-autocomplete="list"
          aria-controls={open ? listId : undefined}
          aria-expanded={open}
          aria-activedescendant={active ? `${listId}-${visibleActiveIndex}` : undefined}
          value={open ? query : (selected?.label ?? '')}
          placeholder={open ? 'Type to filter…' : label}
          onFocus={show}
          onBlur={() => setOpen(false)}
          onChange={(event) => {
            setOpen(true);
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDownCapture={(event) => {
            if (event.nativeEvent.isComposing) return;
            switch (event.key) {
              case 'Escape':
                if (!open) return;
                setOpen(false);
                break;
              case 'ArrowDown':
              case 'ArrowUp':
                if (!open) show();
                else if (matches.length) {
                  const step = event.key === 'ArrowDown' ? 1 : -1;
                  setActiveIndex((visibleActiveIndex + step + matches.length) % matches.length);
                }
                break;
              case 'Enter':
                if (!open) return;
                if (active) choose(active);
                break;
              default:
                return;
            }
            event.preventDefault();
            event.stopPropagation();
          }}
        />
        <NavArrowDown width={14} height={14} aria-hidden="true" />
      </div>
      {open && (
        <div
          className="style-filter-popup"
          data-placement={popup.above ? 'above' : 'below'}
          style={{ maxHeight: popup.maxHeight }}
        >
          <ul id={listId} role="listbox" aria-label={label}>
            {matches.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                ref={index === visibleActiveIndex ? activeOption : undefined}
                role="option"
                aria-selected={option.value === value}
                data-active={index === visibleActiveIndex}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
              >
                {option.icon}
                <span>
                  {option.label}
                  {option.description && <small>{option.description}</small>}
                </span>
                {option.count && <small>{option.count}</small>}
                {option.value === value && <Check width={13} height={13} aria-hidden="true" />}
              </li>
            ))}
          </ul>
          {matches.length === 0 && <p role="status">{t('styleCatalog.noMatches')}</p>}
        </div>
      )}
    </div>
  );
}
