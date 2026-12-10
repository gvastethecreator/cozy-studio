import type { LibraryGrowthReport } from '../../../packages/shared/src/storageMaintenance';
import type { SqliteDatabase } from './storageAudit';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Monday 00:00 UTC of the week that holds `date`, as YYYY-MM-DD. */
function weekStartOf(date: Date): string {
  const day = (date.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - day);
  return monday.toISOString().slice(0, 10);
}

/** Read-only weekly counts of Library images for the health dashboard; empty weeks count 0. */
export function readLibraryGrowth(
  db: Pick<SqliteDatabase, 'query'>,
  { weeks = 12, now = new Date() }: { weeks?: number; now?: Date } = {},
): LibraryGrowthReport {
  const lastWeek = weekStartOf(now);
  const firstWeek = new Date(Date.parse(`${lastWeek}T00:00:00Z`) - (weeks - 1) * 7 * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const rows = db
    .query(
      `SELECT date(created_at, '-6 days', 'weekday 1') AS weekStart, COUNT(*) AS count
       FROM catalog_images
       WHERE is_deleted = 0 AND created_at >= ?
       GROUP BY weekStart`,
    )
    .all(`${firstWeek}T00:00:00.000Z`) as { weekStart: string | null; count: number }[];
  const counts = new Map(rows.map((row) => [row.weekStart, Number(row.count)]));
  return {
    weeks: Array.from({ length: weeks }, (_, index) => {
      const weekStart = new Date(Date.parse(`${firstWeek}T00:00:00Z`) + index * 7 * DAY_MS)
        .toISOString()
        .slice(0, 10);
      return { weekStart, count: counts.get(weekStart) ?? 0 };
    }),
  };
}
