import { useMemo } from 'react';
import { useT } from '../../../../../lib/i18n';
import { deltaEOk, hexToRgb } from '../../../lib/measure/color';
import type { MeasuredImage } from '../../../types';

/** Reference colors shown, largest area first. */
const MAX_BARS = 5;
/** The bar is full at this ΔE (OKLab); about 0.02 is a just-visible difference. */
const FULL_BAR_DELTA_E = 0.2;

export type DeltaLevel = 'match' | 'close' | 'visible' | 'far';

export function deltaLevel(deltaE: number): DeltaLevel {
  if (deltaE < 0.03) return 'match';
  if (deltaE < 0.08) return 'close';
  if (deltaE < 0.16) return 'visible';
  return 'far';
}

const LEVEL_CLASS: Record<DeltaLevel, string> = {
  match: 'bg-app-success',
  close: 'bg-app-accent',
  visible: 'bg-app-warning',
  far: 'bg-app-danger',
};

export interface PaletteDelta {
  from: string;
  to: string;
  areaPct: number;
  deltaE: number;
}

/**
 * Each reference color against the closest color of the result, and the area-weighted mean.
 * Pure: the same colors always give the same bars.
 */
export function comparePalettes(
  reference: MeasuredImage['palette'],
  result: MeasuredImage['palette'],
): { rows: PaletteDelta[]; overall: number } {
  const colors = result.flatMap((item) => {
    try {
      return [{ hex: item.hex, rgb: hexToRgb(item.hex) }];
    } catch {
      return [];
    }
  });
  const rows: PaletteDelta[] = [];
  for (const item of reference) {
    if (!colors.length) break;
    let rgb;
    try {
      rgb = hexToRgb(item.hex);
    } catch {
      continue;
    }
    let best = colors[0];
    let bestDelta = Infinity;
    for (const candidate of colors) {
      const delta = deltaEOk(rgb, candidate.rgb);
      if (delta < bestDelta) {
        best = candidate;
        bestDelta = delta;
      }
    }
    rows.push({ from: item.hex, to: best.hex, areaPct: item.area_pct, deltaE: bestDelta });
  }
  const area = rows.reduce((sum, row) => sum + row.areaPct, 0);
  const overall = area ? rows.reduce((sum, row) => sum + row.deltaE * row.areaPct, 0) / area : 0;
  return { rows: rows.slice(0, MAX_BARS), overall };
}

export interface CompareDeltaBarsProps {
  reference?: MeasuredImage;
  result?: MeasuredImage;
  /** `loading` and `failed` say why there are no bars yet. */
  state: 'loading' | 'ready' | 'failed';
}

/** Bars of ΔE (OKLab) between the reference palette and the result palette. */
export function CompareDeltaBars({ reference, result, state }: CompareDeltaBarsProps) {
  const { t } = useT();
  const compared = useMemo(
    () =>
      reference?.palette.length && result?.palette.length
        ? comparePalettes(reference.palette, result.palette)
        : null,
    [reference, result],
  );
  const level = (deltaE: number) => t(`promptWizard.compare.bars.level.${deltaLevel(deltaE)}`);
  let body;
  if (state === 'loading') body = t('promptWizard.compare.bars.loading');
  else if (state === 'failed' || !result?.palette.length)
    body = t('promptWizard.compare.bars.failed');
  else if (!compared) body = t('promptWizard.compare.bars.noReference');
  if (body || !compared)
    return (
      <p role="status" className="text-xs text-app-muted">
        {body}
      </p>
    );
  return (
    <figure className="space-y-2">
      <figcaption className="text-xs">
        <span className="font-semibold text-app-text">{t('promptWizard.compare.bars.title')}</span>
        <span className="mt-0.5 block text-app-muted">{t('promptWizard.compare.bars.hint')}</span>
      </figcaption>
      <ul className="space-y-1.5" data-testid="compare-delta-bars">
        {compared.rows.map((row) => (
          <li
            key={row.from}
            className="flex min-w-0 items-center gap-2 text-xs"
            aria-label={t('promptWizard.compare.bars.row', {
              from: row.from,
              to: row.to,
              value: row.deltaE.toFixed(3),
              level: level(row.deltaE),
            })}
          >
            <span className="flex shrink-0 items-center" aria-hidden="true">
              <span
                className="size-5 rounded-l-md border border-app-line"
                style={{ background: row.from }}
              />
              <span
                className="size-5 rounded-r-md border border-l-0 border-app-line"
                style={{ background: row.to }}
              />
            </span>
            <span
              className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-app-inset"
              aria-hidden="true"
            >
              <span
                className={`block h-full rounded-full ${LEVEL_CLASS[deltaLevel(row.deltaE)]}`}
                style={{
                  width: `${Math.max(2, Math.min(100, (row.deltaE / FULL_BAR_DELTA_E) * 100))}%`,
                }}
              />
            </span>
            <span
              className="w-28 shrink-0 whitespace-nowrap text-right font-mono text-app-text"
              aria-hidden="true"
            >
              {row.deltaE.toFixed(3)} · {level(row.deltaE)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-app-muted" data-testid="compare-delta-overall">
        {t('promptWizard.compare.bars.total', {
          value: compared.overall.toFixed(3),
          level: level(compared.overall),
        })}
      </p>
    </figure>
  );
}
