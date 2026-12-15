import * as React from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { selectTriggerVariants } from '@/components/ui/select';
import { AppIcon } from '@/components/theme/icon-library';
import { cn } from '@/lib/utils';
import { getRatioOrientation, RATIO_ORIENTATION_LABELS } from '../utils/imageGenSizing';
import type { RatioOrientation } from '../utils/imageGenSizing';
import { RatioGlyph } from './RatioGlyph';
import { t } from '../lib/i18n';
import type { MessageKey } from '../lib/i18n/en';

export interface RatioPickerOption {
  ratio: string;
  /** Short name shown in the tooltip, for example "Wide". */
  label?: string;
  /** Pixel size shown in the tooltip, for example "1536x864". */
  size?: string;
}

/** Names of the standard ratios (utils/imageGenSizing); other providers keep their own label. */
const RATIO_NAME_KEYS: Partial<Record<string, MessageKey>> = {
  '21:9': 'ratio.name.ultrawide',
  '16:9': 'ratio.name.wide',
  '4:3': 'ratio.name.classic',
  '3:2': 'ratio.name.landscape',
  '5:4': 'ratio.name.frame',
  '1:1': 'ratio.name.square',
  '4:5': 'ratio.name.portraitFrame',
  '2:3': 'ratio.name.portrait',
  '3:4': 'ratio.name.classicPortrait',
  '9:16': 'ratio.name.vertical',
  '4:1': 'ratio.name.panorama',
  '8:1': 'ratio.name.ultraPanorama',
  '1:4': 'ratio.name.tall',
  '1:8': 'ratio.name.ultraTall',
};

const GROUP_ORDER: RatioOrientation[] = ['landscape', 'square', 'portrait'];

function sortGroup(options: RatioPickerOption[]) {
  const wideness = (option: RatioPickerOption) => {
    const [w = 1, h = 1] = option.ratio.split(':').map(Number);
    return w / h;
  };
  // Widest first, so the shapes read as a progression toward the square.
  return [...options].sort((a, b) => wideness(b) - wideness(a));
}

/**
 * A ratio picker: a popover grid of tiles, each showing the true shape of its ratio, in three
 * groups (Landscape, Square, Portrait). The chosen tile takes the accent tint. Names and pixel
 * sizes live in tooltips.
 */
export function RatioPicker({
  value,
  ratios,
  onValueChange,
  onPreview,
  open,
  onOpenChange,
  disabled,
  triggerRef,
  'aria-label': ariaLabel,
  className,
  side = 'bottom',
  align = 'start',
  variant = 'default',
  size = 'default',
  children,
}: {
  value: string;
  ratios: readonly RatioPickerOption[];
  onValueChange: (ratio: string) => void;
  /** Called with a ratio while a tile is hovered or focused, and with null when it leaves. */
  onPreview?: (ratio: string | null) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  triggerRef?: React.Ref<HTMLButtonElement>;
  'aria-label'?: string;
  /** Classes for the trigger button. */
  className?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  variant?: 'default' | 'outline' | 'ghost';
  size?: 'sm' | 'default' | 'lg';
  /** Replaces the default trigger content (the glyph and the ratio). */
  children?: React.ReactNode;
}) {
  const [innerOpen, setInnerOpen] = React.useState(false);
  const isOpen = open ?? innerOpen;
  const setOpen = (next: boolean) => {
    if (open === undefined) setInnerOpen(next);
    onOpenChange?.(next);
    if (!next) onPreview?.(null);
  };
  const groups = GROUP_ORDER.map((group) => ({
    group,
    options: sortGroup(ratios.filter((option) => getRatioOrientation(option.ratio) === group)),
  })).filter((entry) => entry.options.length > 0);

  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<button type="button" ref={triggerRef} />}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className={cn(selectTriggerVariants({ variant, size }), 'min-w-0', className)}
      >
        {children ?? (
          <>
            <RatioGlyph ratio={value} maxWidth={20} maxHeight={16} />
            <span className="min-w-0 flex-1 truncate text-start tabular-nums">{value}</span>
          </>
        )}
        <AppIcon
          name="chevron-down"
          className={cn(
            'ms-auto size-4 shrink-0 text-muted-foreground transition-transform duration-(--motion-spring-duration) ease-(--motion-spring) motion-reduce:transition-none',
            isOpen && 'rotate-180',
          )}
        />
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={align}
        aria-label={ariaLabel ?? t('library.sort.ratio')}
        className="w-[min(92vw,21rem)] gap-3 p-3"
      >
        <div
          role="radiogroup"
          aria-label={ariaLabel ?? t('library.sort.ratio')}
          className="grid gap-3"
        >
          {groups.map(({ group, options }) => (
            <div key={group} role="presentation" className="grid gap-1.5">
              <span className="px-1 text-[13px] font-semibold text-muted-foreground">
                {RATIO_ORIENTATION_LABELS[group]}
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {options.map((option) => {
                  const selected = option.ratio === value;
                  const nameKey = RATIO_NAME_KEYS[option.ratio];
                  const tip = [nameKey ? t(nameKey) : option.label, option.size?.replace('x', '×')]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <button
                      key={option.ratio}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={tip ? `${option.ratio}, ${tip}` : option.ratio}
                      data-tooltip={tip || undefined}
                      data-selected={selected ? '' : undefined}
                      onPointerEnter={() => onPreview?.(option.ratio)}
                      onPointerLeave={() => onPreview?.(null)}
                      onFocus={() => onPreview?.(option.ratio)}
                      onBlur={() => onPreview?.(null)}
                      onClick={() => {
                        onValueChange(option.ratio);
                        setOpen(false);
                      }}
                      className={cn(
                        'flex min-h-[4.25rem] flex-col items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[15px] tabular-nums text-muted-foreground outline-hidden transition-[background-color,color] duration-(--motion-duration-fast) ease-(--motion-ease-out) hover:bg-foreground/7 hover:text-foreground focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-focus-ring motion-reduce:transition-none',
                        selected &&
                          'bg-accent-tint font-semibold text-foreground hover:bg-accent-tint',
                      )}
                    >
                      <RatioGlyph ratio={option.ratio} maxWidth={30} maxHeight={26} />
                      <span>{option.ratio}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
