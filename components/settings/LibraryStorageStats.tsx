import { Button } from '@/components/ui/button';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconDatabaseFilled as Database,
  IconFolderFilled as Folder,
  IconPhotoFilled as FileImage,
  IconRefresh as RefreshCw,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StorageMaintenanceAuditReport } from '../../packages/shared/src/storageMaintenance';
import { getStorageMaintenanceAudit } from '../../services/studio-api/maintenance';
import { formatBytes } from '../../lib/i18n';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import Tooltip from '../StudioTooltip';

const DIRECTORY_LABELS: Record<string, string> = {
  outputs: 'Generated Outputs',
  thumbnails: 'Thumbnails',
  references: 'References',
  logs: 'Server Logs',
  toolingLogs: 'Tooling Logs',
  transcripts: 'Transcripts',
};

function formatDirectoryLabel(key: string): string {
  const known = DIRECTORY_LABELS[key];
  if (known) return known;
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function truncatePathMiddle(filePath: string, maxLength = 38): string {
  if (filePath.length <= maxLength) return filePath;
  const separator = filePath.includes('\\') ? '\\' : '/';
  const parts = filePath.split(separator).filter(Boolean);
  if (parts.length >= 2) {
    const tail = parts.slice(-2).join(separator);
    if (tail.length + 4 <= maxLength) {
      return `…${separator}${tail}`;
    }
  }
  const headLen = Math.max(8, Math.floor((maxLength - 1) * 0.35));
  const tailLen = Math.max(12, maxLength - headLen - 1);
  return `${filePath.slice(0, headLen)}…${filePath.slice(-tailLen)}`;
}

export function LibraryStorageStats() {
  const [audit, setAudit] = useState<StorageMaintenanceAuditReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  const loadAudit = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const report = await getStorageMaintenanceAudit();
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setAudit(report);
    } catch (err) {
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load library storage statistics.');
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadAudit();
    return () => {
      mountedRef.current = false;
    };
  }, [loadAudit]);

  const directoryEntries = useMemo(() => {
    if (!audit) return [];
    return Object.entries(audit.directories).sort(([keyA, statsA], [keyB, statsB]) => {
      if (statsB.bytes !== statsA.bytes) return statsB.bytes - statsA.bytes;
      return formatDirectoryLabel(keyA).localeCompare(formatDirectoryLabel(keyB));
    });
  }, [audit]);

  const totalDirectoryBytes = useMemo(
    () => directoryEntries.reduce((total, [, stats]) => total + stats.bytes, 0),
    [directoryEntries],
  );

  const totalDirectoryFiles = useMemo(
    () => directoryEntries.reduce((total, [, stats]) => total + stats.files, 0),
    [directoryEntries],
  );

  const walShmBytes = (audit?.database.walBytes ?? 0) + (audit?.database.shmBytes ?? 0);

  return (
    <section
      className="mb-(--space-4) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-(--space-4) text-[color:var(--wb-ink)]"
      data-testid="library-storage-stats"
      aria-label="Library storage statistics"
    >
      <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
        <div className="flex min-w-0 items-center gap-(--space-2)">
          <Database width={15} height={15} className="shrink-0 text-[color:var(--wb-muted)]" />
          <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
            Library Storage
          </span>
          {audit ? (
            <span className="rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] px-(--space-2) py-0.5 font-mono text-[11px] font-medium text-[color:var(--wb-muted)] tabular-nums">
              {formatBytes(totalDirectoryBytes + audit.database.bytes + walShmBytes)} total
            </span>
          ) : null}
        </div>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={() => void loadAudit()}
          disabled={isLoading}
          aria-label="Refresh Stats"
          className="h-8 shrink-0 gap-1.5 px-(--space-3) text-xs"
        >
          <RefreshCw width={13} height={13} className={isLoading ? 'animate-spin' : undefined} />
          Refresh Stats
        </Button>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-(--space-3) flex flex-wrap items-center justify-between gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-(--space-3) py-(--space-2) text-xs text-[color:var(--wb-danger)]"
        >
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => void loadAudit()}
            disabled={isLoading}
            className="h-7 shrink-0 px-(--space-2) text-xs"
          >
            Retry
          </Button>
        </div>
      ) : null}

      {isLoading && !audit ? (
        <div
          role="status"
          className="mt-(--space-3) flex items-center gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-(--space-3) py-(--space-4) text-xs text-[color:var(--wb-muted)]"
        >
          <LoaderCircle size={14} className="animate-spin shrink-0" />
          <span>Scanning SQLite database and library folders…</span>
        </div>
      ) : null}

      {audit ? (
        <div className="mt-(--space-3) space-y-(--space-3)">
          <div className="grid gap-(--space-2) sm:grid-cols-3">
            <div className="min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-(--space-3)">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[color:var(--wb-muted)]">
                <Database width={12} height={12} className="shrink-0" />
                <span>SQLite Database</span>
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-[color:var(--wb-ink)] tabular-nums">
                {audit.database.formattedBytes}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[color:var(--wb-muted)] tabular-nums">
                WAL + SHM: {formatBytes(walShmBytes)}
              </div>
              <div className="mt-1.5 min-w-0">
                <Tooltip content={audit.dbPath} position="top">
                  <span
                    tabIndex={0}
                    className="inline-block max-w-full cursor-default truncate rounded font-mono text-[10px] text-[color:var(--wb-muted)] underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--wb-accent)]"
                  >
                    {truncatePathMiddle(audit.dbPath)}
                  </span>
                </Tooltip>
              </div>
            </div>

            <div className="min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-(--space-3)">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[color:var(--wb-muted)]">
                <FileImage width={12} height={12} className="shrink-0" />
                <span>Catalog Images</span>
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-[color:var(--wb-ink)] tabular-nums">
                {audit.catalog.rows.toLocaleString()}
              </div>
              {audit.catalog.missingThumbnails > 0 ? (
                <div
                  className="mt-1 inline-flex items-center gap-1 rounded bg-[color-mix(in_srgb,var(--wb-warning)_14%,transparent)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wb-warning)]"
                  data-testid="library-missing-thumbnails-warning"
                >
                  <AlertTriangle width={12} height={12} className="shrink-0" />
                  <span className="tabular-nums">
                    {audit.catalog.missingThumbnails.toLocaleString()} missing thumbnail
                    {audit.catalog.missingThumbnails === 1 ? '' : 's'}
                  </span>
                </div>
              ) : (
                <div className="mt-0.5 text-[11px] text-[color:var(--wb-muted)]">
                  All thumbnails present
                </div>
              )}
            </div>

            <div className="min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-(--space-3)">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[color:var(--wb-muted)]">
                <Folder width={12} height={12} className="shrink-0" />
                <span>Folder Storage</span>
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-[color:var(--wb-ink)] tabular-nums">
                {formatBytes(totalDirectoryBytes)}
              </div>
              <div className="mt-0.5 text-[11px] text-[color:var(--wb-muted)] tabular-nums">
                {totalDirectoryFiles.toLocaleString()} files across {directoryEntries.length}{' '}
                folders
              </div>
              <div className="mt-1 font-mono text-[10px] text-[color:var(--wb-muted)] tabular-nums">
                {(audit.counts.jobs ?? 0).toLocaleString()} jobs ·{' '}
                {(audit.counts.assets ?? 0).toLocaleString()} assets
              </div>
            </div>
          </div>

          <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-(--space-3)">
            <div className="mb-(--space-3) flex flex-wrap items-center justify-between gap-(--space-2)">
              <span className="text-[11px] font-semibold text-[color:var(--wb-muted)]">
                Library Folders
              </span>
              <Tooltip content={audit.libraryDir} position="top">
                <span
                  tabIndex={0}
                  className="max-w-full cursor-default truncate rounded font-mono text-[10px] text-[color:var(--wb-muted)] underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--wb-accent)]"
                >
                  {truncatePathMiddle(audit.libraryDir, 44)}
                </span>
              </Tooltip>
            </div>

            {directoryEntries.length > 0 ? (
              <div className="space-y-(--space-3)">
                {directoryEntries.map(([key, stats]) => {
                  const sharePct =
                    totalDirectoryBytes > 0 ? (stats.bytes / totalDirectoryBytes) * 100 : 0;
                  const barWidth = stats.bytes > 0 ? Math.max(sharePct, 1.5) : 0;
                  const label = formatDirectoryLabel(key);
                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-(--space-2) text-xs">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <Folder
                            width={13}
                            height={13}
                            className="shrink-0 text-[color:var(--wb-muted)]"
                          />
                          <span className="truncate font-medium text-[color:var(--wb-ink)]">
                            {label}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-(--space-3) tabular-nums">
                          <span className="text-[11px] text-[color:var(--wb-muted)]">
                            {stats.files.toLocaleString()} files
                          </span>
                          <span className="min-w-[68px] text-right font-mono font-semibold text-[color:var(--wb-ink)]">
                            {stats.formattedBytes}
                          </span>
                        </div>
                      </div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--wb-ink)_12%,transparent)]"
                        role="progressbar"
                        aria-label={`${label} disk usage`}
                        aria-valuenow={Math.round(sharePct)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <div
                          className="h-full rounded-full bg-[color:var(--wb-accent)] transition-[width] duration-300"
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs text-[color:var(--wb-muted)]">
                No library directories reported.
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
