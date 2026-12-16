import { useMemo, useState } from 'react';
import { formatPercent, useT } from '../../../../../lib/i18n';
import {
  contrastRatio,
  formatOklch,
  hexToRgb,
  paletteWarmth,
  rgbToOklch,
} from '../../../lib/measure/color';
import type { MeasuredImage, VisualAnalysis } from '../../../types';
import { MeasuredBadge } from './MeasuredBadge';

type CopyFormat = 'HEX' | 'RGB' | 'OKLCH';
const FORMATS: CopyFormat[] = ['HEX', 'RGB', 'OKLCH'];

export interface PaletteChartProps {
  measured?: MeasuredImage;
  agentPalette?: VisualAnalysis['palette'];
  /** Agent confidence, 0–100, for the estimated fallback. */
  confidence?: number;
  /** Inside a card that already names the palette and shows its badge: no own header. */
  bare?: boolean;
}

function safeRgb(hex: string) {
  try {
    return hexToRgb(hex);
  } catch {
    return null;
  }
}

function colorText(hex: string, format: CopyFormat): string {
  const rgb = safeRgb(hex);
  if (!rgb || format === 'HEX') return hex.toLowerCase();
  if (format === 'RGB') return `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
  return formatOklch(rgbToOklch(rgb));
}

function pct(value: number) {
  return formatPercent(value, { maximumFractionDigits: value >= 10 ? 0 : 1 });
}

export function PaletteChart({
  measured,
  agentPalette,
  confidence,
  bare = false,
}: PaletteChartProps) {
  const { t } = useT();
  const [format, setFormat] = useState<CopyFormat>('HEX');
  const [copied, setCopied] = useState<string | null>(null);
  const isMeasured = Boolean(measured?.palette.length);

  // Measured data hides the agent's coverage/weight: it is only an estimate of the same thing.
  const swatches = useMemo(() => {
    if (measured?.palette.length) {
      return measured.palette.map((item) => ({
        hex: item.hex,
        share: item.area_pct,
        role: undefined as string | undefined,
      }));
    }
    return (agentPalette ?? []).map((item) => ({
      hex: item.hex,
      share: item.coverage,
      role: item.role,
    }));
  }, [measured, agentPalette]);

  const pairs = useMemo(() => {
    const top = swatches.slice(0, 3);
    const out: { a: string; b: string; ratio: number }[] = [];
    for (let i = 0; i < top.length; i += 1) {
      for (let j = i + 1; j < top.length; j += 1) {
        const first = safeRgb(top[i].hex);
        const second = safeRgb(top[j].hex);
        if (first && second) {
          out.push({ a: top[i].hex, b: top[j].hex, ratio: contrastRatio(first, second) });
        }
      }
    }
    return out;
  }, [swatches]);

  const warm = useMemo(() => {
    if (!isMeasured || !measured) return null;
    try {
      return paletteWarmth(measured.palette);
    } catch {
      return null;
    }
  }, [isMeasured, measured]);

  if (!swatches.length) return null;

  const total = swatches.reduce((sum, item) => sum + (item.share || 0), 0) || 1;
  const copy = (hex: string) => {
    void navigator.clipboard?.writeText(colorText(hex, format));
    setCopied(hex);
    window.setTimeout(() => setCopied((current) => (current === hex ? null : current)), 1200);
  };
  const warmLabel =
    warm === null
      ? ''
      : Math.abs(warm) < 0.1
        ? t('promptWizard.sheet.palette.neutral')
        : warm > 0
          ? t('promptWizard.sheet.palette.warm')
          : t('promptWizard.sheet.palette.cool');

  return (
    <section className="space-y-3" data-testid="palette-chart">
      {!bare && (
        <header className="flex items-center justify-between gap-2">
          <h5 className="text-xs font-bold text-app-text">{t('promptWizard.sheet.palette')}</h5>
          <MeasuredBadge kind={isMeasured ? 'measured' : 'estimated'} confidence={confidence} />
        </header>
      )}

      <div
        role="img"
        aria-label={t('promptWizard.sheet.palette.areaBar')}
        className="flex h-6 overflow-hidden rounded-md border border-app-line"
      >
        {swatches.map((item) => (
          <div
            key={item.hex + item.share}
            style={{ width: `${((item.share || 0) / total) * 100}%`, backgroundColor: item.hex }}
            title={`${item.hex} · ${pct(item.share || 0)}`}
          />
        ))}
      </div>

      <div className="flex items-center gap-1 text-2xs text-app-muted">
        <span>{t('promptWizard.sheet.palette.formatLabel')}</span>
        {FORMATS.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={format === item}
            onClick={() => setFormat(item)}
            className={`rounded px-1.5 py-0.5 font-semibold ${
              format === item ? 'bg-app-inset text-app-text' : 'text-app-muted hover:text-app-text'
            }`}
          >
            {item}
          </button>
        ))}
      </div>

      <ul className="grid grid-cols-2 gap-1.5">
        {swatches.map((item) => (
          <li key={item.hex + item.share}>
            <button
              type="button"
              onClick={() => copy(item.hex)}
              aria-label={t('promptWizard.sheet.palette.copy', { format, hex: item.hex })}
              className="flex w-full items-center gap-2 rounded-md border border-app-line bg-app-inset px-1.5 py-1 text-left hover:border-app-accent"
            >
              <span
                className="h-5 w-5 shrink-0 rounded border border-app-line"
                style={{ backgroundColor: item.hex }}
              />
              <span className="min-w-0 flex-1">
                <span className="block break-all font-mono text-2xs leading-tight text-app-text">
                  {copied === item.hex
                    ? t('promptWizard.sheet.palette.copied')
                    : colorText(item.hex, format)}
                </span>
                <span className="block text-2xs text-app-muted">
                  {pct(item.share || 0)}
                  {item.role ? ` · ${item.role}` : ''}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      {pairs.length > 0 && (
        <div>
          <p className="mb-1 text-2xs font-semibold text-app-muted">
            {t('promptWizard.sheet.palette.contrast')}
          </p>
          <ul className="space-y-1">
            {pairs.map((pair) => (
              <li key={pair.a + pair.b} className="flex items-center gap-2 text-2xs">
                <span className="flex">
                  <span
                    className="h-3.5 w-3.5 rounded-l border border-app-line"
                    style={{ backgroundColor: pair.a }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-r border border-app-line"
                    style={{ backgroundColor: pair.b }}
                  />
                </span>
                <span className="font-mono text-app-text">{pair.ratio.toFixed(1)}:1</span>
                <span className={pair.ratio >= 4.5 ? 'text-app-success' : 'text-app-muted'}>
                  {pair.ratio >= 4.5
                    ? t('promptWizard.sheet.palette.contrastPass')
                    : t('promptWizard.sheet.palette.contrastFail')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {warm !== null && (
        <div data-testid="warmth">
          <div className="mb-1 flex justify-between text-2xs text-app-muted">
            <span>{t('promptWizard.sheet.palette.cool')}</span>
            <span className="font-semibold text-app-text">
              {t('promptWizard.sheet.palette.warmth')}: {warmLabel}
            </span>
            <span>{t('promptWizard.sheet.palette.warm')}</span>
          </div>
          <div className="relative h-2 rounded-full bg-gradient-to-r from-sky-500 via-zinc-400 to-orange-500">
            <span
              className="absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-app-surface bg-app-text"
              style={{ left: `${((warm + 1) / 2) * 100}%` }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
