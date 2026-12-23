import type { LibraryGrowthReport } from '../../packages/shared/src';
import { useT } from '../../lib/i18n';

/**
 * The small charts of Settings > Maintenance. A tick counts images and a bar measures space. Each
 * chart sits beside its value as text, and names its parts on hover.
 */

export type ChartTone = 'first' | 'second' | 'third' | 'fourth' | 'warning' | 'empty';

export interface ChartPart {
  key: string;
  value: number;
  tone: ChartTone;
  tip: string;
}

const TICKS = 28;

/** A tick is a fixed share of the total; a part above zero lights at least one. */
function splitTicks(values: readonly number[]) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);
  const shares = values.map((value) =>
    value > 0 ? Math.max(1, Math.round((value * TICKS) / total)) : 0,
  );
  const rest = TICKS - shares.reduce((sum, share) => sum + share, 0);
  shares[shares.indexOf(Math.max(...shares))]! += rest;
  return shares;
}

export function TickChart({ label, parts }: { label: string; parts: readonly ChartPart[] }) {
  const shares = splitTicks(parts.map((part) => part.value));
  const ticks = parts.flatMap((part, index) =>
    Array.from({ length: shares[index]! }, () => part as ChartPart | null),
  );
  while (ticks.length < TICKS) ticks.push(null);
  return (
    <span role="img" aria-label={label} className="health-ticks">
      {ticks.map((part, index) => (
        <i key={index} data-tone={part?.tone ?? 'empty'} data-tooltip={part?.tip} />
      ))}
    </span>
  );
}

/** Shares of one amount. `limit` draws what is left of it, with a mark at its end. */
export function BarChart({
  label,
  parts,
  limit,
  size = 'sm',
}: {
  label: string;
  parts: readonly ChartPart[];
  limit?: number;
  size?: 'sm' | 'md';
}) {
  const used = parts.reduce((sum, part) => sum + part.value, 0);
  const whole = Math.max(used, limit ?? 0);
  return (
    <span
      role="img"
      aria-label={label}
      className="health-bar"
      data-size={size}
      data-limit={limit ? '' : undefined}
    >
      {parts.map((part) =>
        part.value > 0 ? (
          <i
            key={part.key}
            data-tone={part.tone}
            data-tooltip={part.tip}
            style={{ flexGrow: part.value / whole }}
          />
        ) : null,
      )}
      {used < whole ? <i style={{ flexGrow: 1 - used / whole }} /> : null}
    </span>
  );
}

/** New images per week. Only the best week and this week print their number; hover names each. */
export function GrowthChart({ weeks }: { weeks: LibraryGrowthReport['weeks'] }) {
  const { t, formatDateTime, formatNumber } = useT();
  const max = Math.max(0, ...weeks.map((week) => week.count));
  const best = weeks.findLastIndex((week) => week.count === max);
  const current = weeks.length - 1;
  const date = (weekStart: string) =>
    formatDateTime(`${weekStart}T00:00:00Z`, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return (
    <>
      <ol className="health-weeks">
        {weeks.map((week, index) => {
          const tip = t('settings.health.week', {
            week: date(week.weekStart),
            count: week.count,
          });
          return (
            <li key={week.weekStart} data-tooltip={tip}>
              <b className="sr-only">{tip}</b>
              {week.count > 0 && (index === best || index === current) ? (
                <span aria-hidden="true">{formatNumber(week.count)}</span>
              ) : null}
              <i
                data-tone={index === current ? 'first' : 'second'}
                style={{ height: week.count ? Math.max(2, (week.count / max) * 30) : 0 }}
              />
            </li>
          );
        })}
      </ol>
      {weeks[0] ? (
        <div className="health-axis" aria-hidden="true">
          <span>{date(weeks[0].weekStart)}</span>
          <span>{t('settings.health.thisWeek')}</span>
        </div>
      ) : null}
    </>
  );
}
