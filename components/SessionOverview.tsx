import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { summarizePersistentJobs } from '../lib/persistentJobSummary';
import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import {
  IconActivity as Activity,
  IconDatabaseFilled as Database,
  IconLayersIntersect as Layers3,
  IconTerminal2Filled as Terminal,
} from '@tabler/icons-react';

import type { ShellActivityJob as StudioJob } from '../lib/shellActivityJob';
import type { LogEntry, Workspace } from '../types';
import { cn } from '../lib/utils';
import { formatDate, formatTime } from '../lib/i18n';

interface SessionOverviewProps {
  workspaces: Workspace[];
  logs: LogEntry[];
  studioJobs: StudioJob[];
  visualGroupsCount: number;
  imagesCount: number;
  selectedJobId?: string | null;
  onInspectJob?: (jobId: string) => void;
  variant?: 'sidebar' | 'drawer';
}

function getJobTone(job: StudioJob) {
  switch (job.status) {
    case 'completed':
      return 'text-[color:var(--wb-success)]  border-emerald-500/2 bg-emerald-500/10';
    case 'cancelled':
      return 'text-[color:var(--wb-ink)] border-[color:var(--wb-border)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]';
    case 'failed':
      return 'text-[color:var(--wb-danger)]  border-rose-500/2 bg-rose-500/10';
    case 'needs_review':
      return 'text-[color:var(--wb-warning)]  border-amber-500/2 bg-amber-500/10';
    default:
      return 'text-accent-ink border-accent-500/2 bg-accent-500/10';
  }
}

const statusItems = [
  { value: 'all', label: 'All statuses' },
  ...['queued', 'running', 'needs_review', 'completed', 'failed', 'cancelled'].map((value) => ({
    value,
    label: value.replaceAll('_', ' '),
  })),
];

export const SessionOverview: React.FC<SessionOverviewProps> = ({
  workspaces,
  logs,
  studioJobs,
  visualGroupsCount,
  imagesCount,
  selectedJobId,
  onInspectJob,
  variant = 'sidebar',
}) => {
  const isDrawer = variant === 'drawer';
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const search = query.trim().toLocaleLowerCase();
  const recentJobs = isDrawer
    ? studioJobs.filter(
        (job) =>
          (status === 'all' || job.status === status) &&
          [
            job.id,
            job.originalPrompt,
            job.kind,
            job.providerId,
            job.execution?.model,
            workspaces.find((workspace) => workspace.id === job.workspaceId)?.name,
          ].some((value) => value?.toLocaleLowerCase().includes(search)),
      )
    : studioJobs.slice(0, 6);
  const recentLogs = logs.slice(0, isDrawer ? 80 : 30);
  const jobSummary = summarizePersistentJobs(studioJobs);
  const activeJobCount = jobSummary.queued + jobSummary.running;

  const sectionTitleClass = isDrawer
    ? 'text-[11px] font-semibold text-[color:var(--wb-muted)] tracking-normal'
    : 'text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] tracking-normal';

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="mb-3 flex items-center gap-2">
          <Layers3 width={14} height={14} className="text-accent-400" />
          <h3 className={sectionTitleClass}>{isDrawer ? 'Jobs' : 'Recent Jobs'}</h3>
        </div>
        {isDrawer && (
          <div className="mb-3 space-y-2">
            <Input
              type="search"
              placeholder="Search jobs"
              aria-label="Search jobs"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div className="flex items-center gap-2 text-xs">
              Status
              <Select<string>
                modal={false}
                value={status}
                onValueChange={(next: string | null) => setStatus(next ?? 'all')}
                items={statusItems}
              >
                <SelectTrigger aria-label="Filter jobs by status" className="min-w-0 flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  {statusItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-[color:var(--wb-muted)]" role="status">
              {recentJobs.length} of {studioJobs.length} jobs
            </p>
          </div>
        )}
        <div className="space-y-2">
          {recentJobs.length > 0 ? (
            recentJobs.map((job) => {
              const tone = getJobTone(job);
              const isSelected = selectedJobId === job.id;
              const content = (
                <>
                  <div className="mb-1 flex items-center justify-between gap-3">
                    <span
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal',
                        tone,
                      )}
                    >
                      {job.status}
                    </span>
                    <span className="text-[length:var(--wbp-label)] tracking-normal text-[color:var(--wb-dim)]">
                      {formatTime(job.createdAt, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="line-clamp-2 text-[length:var(--wbp-label)] leading-relaxed text-[color:var(--wb-ink)]">
                    {job.originalPrompt}
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
                    <span>{job.kind.replace('_', ' ')}</span>
                    {job.execution?.model ? <span>{job.execution.model}</span> : null}
                  </div>
                </>
              );

              if (!onInspectJob) {
                return (
                  <div
                    key={job.id}
                    className={cn(
                      'rounded-[var(--wb-radius)] border px-3 py-2.5',
                      isSelected
                        ? 'border-[color:var(--control-edge)] bg-accent-tint'
                        : 'border-[color:var(--wb-line)] bg-[color:var(--wb-well)]',
                    )}
                  >
                    {content}
                  </div>
                );
              }

              return (
                <Button
                  variant="ghost"
                  type="button"
                  key={job.id}
                  aria-pressed={isSelected}
                  onClick={() => onInspectJob(job.id)}
                  className={cn(
                    'block h-auto w-full whitespace-normal rounded-[var(--wb-radius)] border px-3 py-2.5 text-left transition-colors',
                    isSelected
                      ? 'border-[color:var(--control-edge)] bg-accent-tint'
                      : 'border-[color:var(--wb-line)] bg-[color:var(--wb-well)] hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]',
                  )}
                >
                  {content}
                </Button>
              );
            })
          ) : (
            <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3 py-4 text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
              {studioJobs.length ? 'No matching jobs.' : 'No backend jobs yet.'}
            </div>
          )}
        </div>
      </div>

      <details className="space-y-4">
        <summary className="cursor-pointer text-sm">Workspace activity and logs</summary>
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Activity width={14} height={14} className="text-accent-400" />
            <h3 className={sectionTitleClass}>Session Metrics</h3>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] p-3">
              <span className="block text-[length:var(--wbp-label)] tracking-normal text-[color:var(--wb-dim)]">
                Groups
              </span>
              <span className="text-lg font-semibold text-[color:var(--wb-ink)]">
                {visualGroupsCount}
              </span>
            </div>
            <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] p-3">
              <span className="block text-[length:var(--wbp-label)] tracking-normal text-[color:var(--wb-dim)]">
                Images
              </span>
              <span className="text-lg font-semibold text-[color:var(--wb-ink)]">
                {imagesCount}
              </span>
            </div>
            <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] p-3">
              <span className="block text-[length:var(--wbp-label)] tracking-normal text-[color:var(--wb-dim)]">
                Active Jobs
              </span>
              <span className="text-lg font-semibold text-accent-ink">{activeJobCount}</span>
            </div>
          </div>
        </div>

        <div>
          <div className="mb-3 flex items-center gap-2">
            <Database width={14} height={14} className="text-accent-400" />
            <h3 className={sectionTitleClass}>Workspaces</h3>
          </div>
          <div className="space-y-2">
            {workspaces.length > 0 ? (
              workspaces.slice(0, isDrawer ? 12 : 8).map((workspace) => (
                <div
                  key={workspace.id}
                  className="flex items-center justify-between rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-3 py-2"
                >
                  <span className="min-w-0 truncate text-[length:var(--wbp-label)] font-mono text-[color:var(--wb-ink)]">
                    {workspace.name || workspace.id.slice(0, 8)}
                  </span>
                  <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
                    {formatDate(workspace.createdAt)}
                  </span>
                </div>
              ))
            ) : (
              <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3 py-4 text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                No workspaces yet.
              </div>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1">
          <div className="mb-3 flex items-center gap-2">
            <Terminal width={14} height={14} className="text-accent-400" />
            <h3 className={sectionTitleClass}>Recent Activity</h3>
          </div>
          <div className="custom-scrollbar max-h-110 space-y-1.5 overflow-y-auto rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 font-mono text-[length:var(--wbp-label)] leading-relaxed">
            {recentLogs.length > 0 ? (
              recentLogs.map((log) => (
                <div key={log.id} className="flex gap-2">
                  <span className="shrink-0 select-none text-[color:var(--wb-dim)]">
                    {formatTime(log.timestamp, { hour12: false })}
                  </span>
                  <span className="wrap-break-word text-[color:var(--wb-muted)]">
                    {log.message}
                  </span>
                </div>
              ))
            ) : (
              <span className="italic text-[color:var(--wb-dim)]">No recent activity</span>
            )}
          </div>
        </div>
      </details>
    </div>
  );
};
