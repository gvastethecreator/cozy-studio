import React, { useState } from 'react';
import { IconCheck, IconPalette as Palette } from '@tabler/icons-react';
import Tooltip from './StudioTooltip';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { formatNumber, useT } from '../lib/i18n';
import {
  CATALOG_COLORS,
  CATALOG_COLOR_SWATCHES,
  type CatalogColorName,
} from '../packages/shared/src';

/**
 * Filters the Library by a named color. Studio reads each image's palette on this computer the
 * first time a color filter or color sort needs it; `pending` counts the images still to read.
 */
export function LibraryColorMenu({
  color,
  pending,
  onColorChange,
}: {
  color: CatalogColorName | null;
  pending: number;
  onColorChange: (color: CatalogColorName | null) => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const title = t('library.color.title');
  const choose = (next: CatalogColorName | null) => {
    onColorChange(next);
    setOpen(false);
  };
  return (
    <div className="relative">
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip content={t('library.color.tooltip')} position="bottom">
          <PopoverTrigger
            render={<Button variant="ghost" size="sm" />}
            type="button"
            className="library-tool"
            data-active={color ? '' : undefined}
            aria-label={
              color ? t('library.color.active', { color: t(`library.color.name.${color}`) }) : title
            }
            aria-haspopup="dialog"
            aria-expanded={open}
          >
            {color ? (
              <span
                aria-hidden="true"
                className="library-color-swatch"
                style={{ background: CATALOG_COLOR_SWATCHES[color] }}
              />
            ) : (
              <Palette width={16} height={16} />
            )}
            <span className={color ? 'library-tool-value max-w-28 truncate' : 'library-tool-label'}>
              {color ? t(`library.color.name.${color}`) : title}
            </span>
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent
          side="bottom"
          align="start"
          className="organization-toolbar-menu library-color-menu"
          aria-label={title}
        >
          <div className="organization-scroll" role="group" aria-label={title}>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={color === null}
              onClick={() => choose(null)}
            >
              <span aria-hidden="true" className="library-color-swatch" data-all="true" />
              <span className="min-w-0 flex-1 truncate">{t('library.color.all')}</span>
              {color === null && <IconCheck aria-hidden="true" className="size-4 shrink-0" />}
            </button>
            {CATALOG_COLORS.map((name) => (
              <button
                key={name}
                type="button"
                role="menuitemradio"
                aria-checked={color === name}
                onClick={() => choose(name)}
              >
                <span
                  aria-hidden="true"
                  className="library-color-swatch"
                  style={{ background: CATALOG_COLOR_SWATCHES[name] }}
                />
                <span className="min-w-0 flex-1 truncate">{t(`library.color.name.${name}`)}</span>
                {color === name && <IconCheck aria-hidden="true" className="size-4 shrink-0" />}
              </button>
            ))}
          </div>
          <p role="status" className="library-color-status">
            {pending > 0
              ? t('library.color.reading', { count: formatNumber(pending) })
              : t('library.color.hint')}
          </p>
        </PopoverContent>
      </Popover>
    </div>
  );
}
