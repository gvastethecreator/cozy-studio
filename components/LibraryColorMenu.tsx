import React, { useState } from 'react';
import { IconPalette as Palette } from '@tabler/icons-react';
import { LibraryFilterMenu, type LibraryFilterResult } from './LibraryFilterMenu';
import { formatNumber, useT } from '../lib/i18n';
import {
  CATALOG_COLORS,
  CATALOG_COLOR_SWATCHES,
  type CatalogColorName,
} from '../packages/shared/src';

function Swatch({ color }: { color: CatalogColorName }) {
  return (
    <span
      aria-hidden="true"
      className="library-color-swatch"
      style={{ background: CATALOG_COLOR_SWATCHES[color] }}
    />
  );
}

/**
 * Filters the Library by a named color. Studio reads each image's palette on this computer the
 * first time a color filter or color sort needs it; `pending` counts the images still to read.
 */
export function LibraryColorMenu({
  color,
  pending,
  result,
  onColorChange,
}: {
  color: CatalogColorName | null;
  pending: number;
  result: LibraryFilterResult;
  onColorChange: (color: CatalogColorName | null) => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const title = t('library.color.title');
  return (
    <LibraryFilterMenu
      title={title}
      value={color ? t(`library.color.name.${color}`) : title}
      mark={color && <Swatch color={color} />}
      icon={<Palette size={18} />}
      tip={t('library.color.tooltip')}
      active={color !== null}
      open={open}
      onOpenChange={setOpen}
      result={result}
      onClear={() => onColorChange(null)}
    >
      <div className="library-color-options" role="group" aria-label={title}>
        {CATALOG_COLORS.map((name) => (
          <button
            key={name}
            type="button"
            role="menuitemradio"
            aria-checked={color === name}
            onClick={() => onColorChange(color === name ? null : name)}
          >
            <Swatch color={name} />
            <span className="min-w-0 truncate">{t(`library.color.name.${name}`)}</span>
          </button>
        ))}
      </div>
      {pending > 0 && (
        <p role="status" className="library-color-status">
          {t('library.color.reading', { count: formatNumber(pending) })}
        </p>
      )}
    </LibraryFilterMenu>
  );
}
