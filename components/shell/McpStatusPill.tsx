import { useState } from 'react';
import { IconRobot } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { StudioMcpHealthStatus } from '../../packages/shared/src/studioMcp';
import { formatDateTime, useT } from '../../lib/i18n';
import {
  MCP_ACCESS_LABELS,
  type McpStatusTone,
  type StatusBarMcpSummary,
} from '../../lib/statusBarProjection';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { cn } from '../../lib/utils';
import { WidgetHeader, WidgetNotice, WidgetRow, WidgetRows } from './widgetParts';

/** The server counts calls over this window. */
const RECENT_MINUTES = 10;

const DOTS: Record<Exclude<McpStatusTone, 'hidden'>, string> = {
  idle: 'bg-[color:var(--wb-muted)] opacity-75',
  active: 'bg-[color:var(--wb-success)]',
  blocked: 'bg-[color:var(--wb-warning)]',
  error: 'bg-[color:var(--wb-danger)]',
};

/** The MCP agent in the status bar: what it may do, its last call and why one was refused. */
export function McpStatusPill({
  status,
  summary,
  compact,
}: {
  status: StudioMcpHealthStatus | null | undefined;
  summary: StatusBarMcpSummary;
  /** The bar shows only the icon, so a tooltip names it. */
  compact: boolean;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  if (summary.tone === 'hidden' || !status) return null;
  const called = status.lastCallAt ? new Date(status.lastCallAt) : null;
  const today = called?.toDateString() === new Date().toDateString();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" />}
        type="button"
        aria-expanded={open}
        aria-label={t('statusBar.mcp.ariaLabel', { label: summary.label })}
        data-tooltip={compact && !open ? summary.label : undefined}
        className="studio-status-item"
      >
        <span className="relative mr-0.5 grid shrink-0 place-items-center">
          <IconRobot aria-hidden="true" className="size-3.5" />
          <span
            aria-hidden="true"
            className={cn(
              'absolute -right-1 -bottom-0.5 size-[7px] rounded-full ring-2 ring-[color:var(--studio-chrome)]',
              DOTS[summary.tone],
            )}
          />
        </span>
        <span data-fit="labels">{summary.label}</span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        className="w-88 max-w-[92vw] p-3 text-xs"
        aria-label={t('statusBar.mcp.title')}
      >
        <WidgetHeader
          icon={<IconRobot aria-hidden="true" className="size-5" />}
          title={t('statusBar.mcp.title')}
        >
          <span
            aria-hidden="true"
            className={cn('size-1.5 shrink-0 rounded-full', DOTS[summary.tone])}
          />
          <span className="truncate">{t(`statusBar.mcp.state.${summary.tone}`)}</span>
        </WidgetHeader>
        {summary.problem ? (
          <WidgetNotice tone={summary.tone === 'error' ? 'danger' : 'warning'}>
            {summary.problem}
          </WidgetNotice>
        ) : null}
        <WidgetRows>
          <WidgetRow label={t('statusBar.mcp.access')}>
            {t(MCP_ACCESS_LABELS[status.access])}
          </WidgetRow>
          {status.client ? (
            <WidgetRow label={t('statusBar.mcp.client')} className="truncate" title={status.client}>
              {status.client}
            </WidgetRow>
          ) : null}
          <WidgetRow label={t('statusBar.mcp.lastCall')}>
            {called ? (
              <>
                {status.lastTool ? (
                  <span className="block [overflow-wrap:anywhere]">{status.lastTool}</span>
                ) : null}
                <span
                  className={cn('tabular-nums', status.lastTool && 'text-[color:var(--wb-muted)]')}
                >
                  {formatDateTime(called, {
                    ...(today ? {} : { day: 'numeric', month: 'short' }),
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </>
            ) : (
              t('statusBar.mcp.noCalls')
            )}
          </WidgetRow>
          {called ? (
            <WidgetRow
              label={t('statusBar.mcp.calls')}
              note={t('statusBar.mcp.callsNote', { count: RECENT_MINUTES })}
              className="tabular-nums"
            >
              {[
                t('statusBar.mcp.recentCount', { count: status.recentCallCount }),
                status.recentDenials > 0
                  ? t('statusBar.mcp.denied', { count: status.recentDenials })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </WidgetRow>
          ) : null}
        </WidgetRows>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={() => {
            setOpen(false);
            openStudioSettings('maintenance', 'agentAccess');
          }}
        >
          {t('statusBar.mcp.settings')}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
