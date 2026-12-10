import { useMemo } from 'react';
import { useT } from '../../../../../lib/i18n';
import type { MeasuredImage } from '../../../types';
import {
  comparePalettes,
  DELTA_LEVEL_CLASS,
  deltaLevel,
  FULL_BAR_DELTA_E,
} from './comparePalettes';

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
                className={`block h-full rounded-full ${DELTA_LEVEL_CLASS[deltaLevel(row.deltaE)]}`}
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
