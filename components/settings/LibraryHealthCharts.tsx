import type { ReactNode } from 'react';
import { IconAlertTriangleFilled as AlertTriangle } from '@tabler/icons-react';
import type {
  CatalogImageSummary,
  CatalogWorkspaceSummary,
  LibraryGrowthReport,
  StorageMaintenanceAuditReport,
} from '../../packages/shared/src';
import { resolveCatalogEntryThumbnailUrl } from '../../lib/studioCatalogImageAdapter';
import { useT } from '../../lib/i18n';
import type { MessageKey } from '../../lib/i18n/en';

/** Library charts for the Maintenance health dashboard. One hue, Studio tokens, values as text. */

const BAR_TRACK = 'bg-[color-mix(in_srgb,var(--wb-ink)_10%,transparent)]';
const BAR_FILL = 'bg-[color:var(--wb-accent)]';
const MAX_WORKSPACE_ROWS = 6;
const RECENT_LIMIT = 12;

const STORAGE_KIND_LABELS: Record<string, MessageKey> = {
  outputs: 'settings.health.storage.outputs',
  thumbnails: 'settings.health.storage.thumbnails',
  references: 'settings.health.storage.references',
  logs: 'settings.health.storage.logs',
  toolingLogs: 'settings.health.storage.toolingLogs',
  transcripts: 'settings.health.storage.transcripts',
};

function ChartCard({
  title,
  summary,
  children,
}: {
  title: string;
  summary?: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className="flex min-w-0 flex-col gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-(--space-3)">
      <figcaption className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-(--space-2) gap-y-0.5">
        <span className="text-xs font-semibold text-[color:var(--wb-ink)]">{title}</span>
        {summary ? (
          <span className="font-mono text-2xs text-[color:var(--wb-muted)] tabular-nums">
            {summary}
          </span>
        ) : null}
      </figcaption>
      {children}
    </figure>
  );
}

function ChartEmpty({ children }: { children: ReactNode }) {
  return <p className="text-2xs leading-snug text-[color:var(--wb-muted)]">{children}</p>;
}

/** Labeled horizontal bars; the value is always printed, so color never carries it alone. */
function BarList({
  rows,
}: {
  rows: readonly { key: string; label: string; value: number; valueText: string; tip: string }[];
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="grid min-w-0 gap-(--space-2)">
      {rows.map((row) => {
        const width = row.value > 0 ? Math.max((row.value / max) * 100, 2) : 0;
        return (
          <li
            key={row.key}
            className="grid min-w-0 gap-1"
            data-tooltip={row.tip}
            tabIndex={0}
            aria-label={row.tip}
          >
            <span className="flex min-w-0 items-baseline justify-between gap-(--space-2) text-2xs">
              <span className="truncate text-[color:var(--wb-ink)]">{row.label}</span>
              <span className="shrink-0 font-mono text-[color:var(--wb-muted)] tabular-nums">
                {row.valueText}
              </span>
            </span>
            <span aria-hidden="true" className={`block h-2 w-full rounded-full ${BAR_TRACK}`}>
              <span
                className={`block h-full rounded-full ${BAR_FILL}`}
                style={{ width: `${width}%` }}
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function WorkspaceImagesChart({
  summaries,
  workspaceNames,
}: {
  summaries: readonly CatalogWorkspaceSummary[] | null;
  workspaceNames: ReadonlyMap<string, string>;
}) {
  const { t, formatNumber } = useT();
  const sorted = [...(summaries ?? [])].sort((a, b) => b.imageCount - a.imageCount);
  const total = sorted.reduce((sum, item) => sum + item.imageCount, 0);
  const shown = sorted.slice(0, MAX_WORKSPACE_ROWS);
  const rest = sorted.slice(MAX_WORKSPACE_ROWS);
  const restCount = rest.reduce((sum, item) => sum + item.imageCount, 0);
  const rows = [
    ...shown.map((item) => {
      const name = workspaceNames.get(item.workspaceId) ?? item.workspaceId;
      return {
        key: item.workspaceId,
        label: name,
        value: item.imageCount,
        valueText: formatNumber(item.imageCount),
        tip: t('settings.health.chart.workspaceTip', { name, count: item.imageCount }),
      };
    }),
    ...(rest.length > 0
      ? [
          {
            key: '__other',
            label: t('settings.health.chart.otherWorkspaces', { count: rest.length }),
            value: restCount,
            valueText: formatNumber(restCount),
            tip: t('settings.health.chart.otherWorkspaces', { count: rest.length }),
          },
        ]
      : []),
  ];
  return (
    <ChartCard
      title={t('settings.health.chart.workspaces')}
      summary={summaries ? t('settings.health.chart.imagesTotal', { count: total }) : null}
    >
      {rows.length > 0 ? (
        <BarList rows={rows} />
      ) : (
        <ChartEmpty>
          {summaries ? t('settings.health.chart.noImages') : t('settings.health.chart.notLoaded')}
        </ChartEmpty>
      )}
    </ChartCard>
  );
}

export function StorageByKindChart({ audit }: { audit: StorageMaintenanceAuditReport | null }) {
  const { t, formatBytes } = useT();
  const rows = audit
    ? [
        ...Object.entries(audit.directories).map(([key, stats]) => {
          const label = STORAGE_KIND_LABELS[key] ? t(STORAGE_KIND_LABELS[key]) : key;
          return {
            key,
            label,
            value: stats.bytes,
            valueText: formatBytes(stats.bytes),
            tip: t('settings.health.chart.storageTip', {
              name: label,
              size: formatBytes(stats.bytes),
              count: stats.files,
            }),
          };
        }),
        {
          key: '__database',
          label: t('settings.health.storage.database'),
          value: audit.database.bytes + audit.database.walBytes + audit.database.shmBytes,
          valueText: formatBytes(
            audit.database.bytes + audit.database.walBytes + audit.database.shmBytes,
          ),
          tip: t('settings.health.storage.database'),
        },
      ].sort((a, b) => b.value - a.value)
    : [];
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <ChartCard
      title={t('settings.health.chart.storage')}
      summary={audit ? formatBytes(total) : null}
    >
      {rows.length > 0 ? (
        <BarList rows={rows} />
      ) : (
        <ChartEmpty>{t('settings.health.chart.needsCheck')}</ChartEmpty>
      )}
    </ChartCard>
  );
}

export function LibraryGrowthChart({ growth }: { growth: LibraryGrowthReport | null }) {
  const { t, formatDateTime } = useT();
  const weeks = growth?.weeks ?? [];
  const total = weeks.reduce((sum, week) => sum + week.count, 0);
  const max = Math.max(1, ...weeks.map((week) => week.count));
  const weekLabel = (weekStart: string) =>
    formatDateTime(`${weekStart}T00:00:00Z`, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return (
    <ChartCard
      title={t('settings.health.chart.growth')}
      summary={
        growth
          ? t('settings.health.chart.growthTotal', { count: total, weeks: weeks.length })
          : null
      }
    >
      {weeks.length > 0 ? (
        <div className="grid min-w-0 gap-1">
          <div className="flex h-24 min-w-0 items-end gap-[2px] border-b border-[color:var(--wb-line)]">
            {weeks.map((week) => {
              const tip = t('settings.health.chart.growthTip', {
                week: weekLabel(week.weekStart),
                count: week.count,
              });
              return (
                <span
                  key={week.weekStart}
                  role="img"
                  tabIndex={0}
                  aria-label={tip}
                  data-tooltip={tip}
                  className="flex h-full min-w-0 flex-1 items-end rounded-t-[4px] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] focus-visible:outline-2 focus-visible:outline-[color:var(--wb-accent)]"
                >
                  <span
                    className={`block w-full rounded-t-[4px] ${BAR_FILL}`}
                    style={{
                      height: week.count > 0 ? `${Math.max((week.count / max) * 100, 3)}%` : 0,
                    }}
                  />
                </span>
              );
            })}
          </div>
          <div className="flex justify-between font-mono text-2xs text-[color:var(--wb-muted)]">
            <span>{weekLabel(weeks[0]!.weekStart)}</span>
            <span>{weekLabel(weeks[weeks.length - 1]!.weekStart)}</span>
          </div>
        </div>
      ) : (
        <ChartEmpty>{t('settings.health.chart.notLoaded')}</ChartEmpty>
      )}
    </ChartCard>
  );
}

export function ThumbnailCoverageChart({ audit }: { audit: StorageMaintenanceAuditReport | null }) {
  const { t, formatNumber, formatPercent } = useT();
  const rows = audit?.catalog.rows ?? 0;
  const missing = audit?.catalog.missingThumbnails ?? 0;
  const covered = Math.max(0, rows - missing);
  const percent = rows > 0 ? Math.floor((covered / rows) * 100) : 100;
  return (
    <ChartCard title={t('settings.health.chart.coverage')}>
      {audit ? (
        <div className="grid min-w-0 gap-(--space-2)">
          <span className="font-mono text-2xl font-semibold text-[color:var(--wb-ink)] tabular-nums">
            {formatPercent(percent)}
          </span>
          <span
            role="meter"
            aria-label={t('settings.health.chart.coverage')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className={`block h-2 w-full rounded-full ${BAR_TRACK}`}
          >
            <span
              className={`block h-full rounded-full ${BAR_FILL}`}
              style={{ width: `${percent}%` }}
            />
          </span>
          <span className="text-2xs text-[color:var(--wb-muted)]">
            {t('settings.health.chart.coverageDetail', {
              covered: formatNumber(covered),
              count: rows,
            })}
          </span>
          {missing > 0 ? (
            <span className="inline-flex items-center gap-1 text-2xs font-medium text-[color:var(--wb-warning)]">
              <AlertTriangle width={12} height={12} aria-hidden="true" />
              {t('settings.health.chart.coverageMissing', { count: missing })}
            </span>
          ) : null}
        </div>
      ) : (
        <ChartEmpty>{t('settings.health.chart.needsCheck')}</ChartEmpty>
      )}
    </ChartCard>
  );
}

export function RecentThumbnailStrip({
  summaries,
  workspaceNames,
}: {
  summaries: readonly CatalogWorkspaceSummary[] | null;
  workspaceNames: ReadonlyMap<string, string>;
}) {
  const { t, formatDateTime } = useT();
  const seen = new Set<string>();
  const images: Array<{ image: CatalogImageSummary; workspaceId: string }> = [];
  for (const summary of summaries ?? []) {
    for (const image of [
      ...(summary.recentImages ?? []),
      ...(summary.lastImage ? [summary.lastImage] : []),
    ]) {
      if (seen.has(image.id)) continue;
      seen.add(image.id);
      images.push({ image, workspaceId: summary.workspaceId });
    }
  }
  images.sort((a, b) => String(b.image.createdAt).localeCompare(String(a.image.createdAt)));
  const recent = images.slice(0, RECENT_LIMIT);
  return (
    <ChartCard title={t('settings.health.chart.recent')}>
      {recent.length > 0 ? (
        <ul className="flex min-w-0 gap-1.5 overflow-x-auto pb-1">
          {recent.map(({ image, workspaceId }) => {
            const tip = t('settings.health.chart.recentTip', {
              name: workspaceNames.get(workspaceId) ?? workspaceId,
              date: formatDateTime(image.createdAt, { dateStyle: 'medium' }),
            });
            return (
              <li key={image.id} className="shrink-0" data-tooltip={tip}>
                <img
                  src={resolveCatalogEntryThumbnailUrl(image, 160)}
                  alt={tip}
                  loading="lazy"
                  draggable={false}
                  className="size-16 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] object-cover"
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <ChartEmpty>
          {summaries ? t('settings.health.chart.noImages') : t('settings.health.chart.notLoaded')}
        </ChartEmpty>
      )}
    </ChartCard>
  );
}
