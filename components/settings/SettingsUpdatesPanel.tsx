import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useId, useState } from 'react';
import { IconCoffee, IconFileText, IconRefresh } from '@tabler/icons-react';
import type {
  RepositoryUpdateChannel,
  RepositoryUpdateStatus,
} from '../../packages/shared/src/repositoryUpdates';
import { ConfirmationModal } from '../ConfirmationModal';
import { localizedServerText } from '../../lib/serverText';
import { formatDateTime, t, useT } from '../../lib/i18n';
import {
  useRepositoryUpdateStatus,
  type RepositoryUpdateAction,
} from '../../hooks/useRepositoryUpdateStatus';
import { WidgetHeader, WidgetNotice, WidgetRow, WidgetRows } from '../shell/widgetParts';
import { UpdateChangelogDialog } from '../shell/UpdateChangelogDialog';
import { useUpdateShowcase } from '../../hooks/useUpdateShowcase';
import { SettingsRow } from './SettingsLayout';

function useRepositoryUpdates() {
  const store = useRepositoryUpdateStatus();
  const [confirmation, setConfirmation] = useState<{
    action: 'update' | 'restart';
    status: RepositoryUpdateStatus;
  } | null>(null);
  const status = store.status;
  const updating = status?.phase === 'updating' || status?.phase === 'restarting';

  async function confirm() {
    if (!status || !confirmation) return;
    const { action, status: reviewedStatus } = confirmation;
    setConfirmation(null);
    if (action === 'update') {
      await store.apply(reviewedStatus.latestCommit!).catch(() => undefined);
    } else {
      await store.restart().catch(() => undefined);
    }
  }

  return {
    status,
    busy: store.busy,
    action: store.action,
    error: store.error,
    connectionError: store.connectionError,
    confirmation,
    setConfirmation,
    updating,
    check: () =>
      store
        .check()
        .then(() => undefined)
        .catch(() => undefined),
    confirm,
  };
}

type StateTone = 'muted' | 'accent' | 'success' | 'danger' | 'busy';

const DOTS: Record<StateTone, string> = {
  muted: 'bg-[color:var(--wb-muted)] opacity-75',
  accent: 'bg-[color:var(--wb-accent)]',
  success: 'bg-[color:var(--wb-success)]',
  danger: 'bg-[color:var(--wb-danger)]',
  busy: 'animate-pulse bg-[color:var(--wb-accent)] motion-reduce:animate-none',
};

/** The one line that says how Studio is. */
function updateState(
  status: RepositoryUpdateStatus | null,
  action: RepositoryUpdateAction,
  failed: boolean,
): { text: string; tone: StateTone } {
  if (status?.phase === 'updating' || action === 'applying')
    return {
      text: t(status?.source === 'release' ? 'updates.staging' : 'updates.updatingDeps'),
      tone: 'busy',
    };
  if (status?.phase === 'restarting' || action === 'restarting')
    return { text: t('updates.restarting'), tone: 'busy' };
  if (status?.phase === 'checking' || action === 'checking')
    return { text: t('updates.checking'), tone: 'busy' };
  if (failed) return { text: t('updates.state.failed'), tone: 'danger' };
  if (status?.behind) return { text: t('updates.statusAvailable'), tone: 'accent' };
  return status?.checkedAt
    ? { text: t('updates.state.current'), tone: 'success' }
    : { text: t('updates.state.unchecked'), tone: 'muted' };
}

/** What an update would install. */
function availableText(status: RepositoryUpdateStatus) {
  if (!status.behind) return status.checkedAt && !status.error ? t('updates.row.none') : '—';
  return status.channel === 'releases'
    ? `v${(status.latestVersion ?? '').replace(/^v/, '')}`
    : t('updates.row.commits', { count: status.behind });
}

function UpdateConfirmation({
  confirmation,
  setConfirmation,
  confirm,
}: Pick<ReturnType<typeof useRepositoryUpdates>, 'confirmation' | 'setConfirmation' | 'confirm'>) {
  return (
    <ConfirmationModal
      isOpen={confirmation !== null}
      title={
        confirmation?.action === 'update'
          ? t('updates.confirmUpdateTitle')
          : t('updates.confirmRestartTitle')
      }
      description={
        confirmation?.action === 'update'
          ? confirmation.status.source === 'release'
            ? t('updates.confirmRelease', { version: confirmation.status.latestVersion ?? '' })
            : confirmation.status.channel === 'releases'
              ? t('updates.confirmGitRelease', { version: confirmation.status.latestVersion ?? '' })
              : t('updates.confirmGitCommits')
          : t('updates.confirmRestartBody')
      }
      confirmLabel={
        confirmation?.action === 'update' ? t('updates.updateRestart') : t('updates.restartStudio')
      }
      tone="accent"
      onClose={() => setConfirmation(null)}
      onConfirm={confirm}
    />
  );
}

/** Settings → Version & help: what is installed, what is available and the one action for it. */
export function SettingsUpdatesPanel({
  onOpenNews,
  hasUnsavedChanges,
  channel,
  onChannelChange,
  disabled,
}: {
  onOpenNews?: () => void;
  hasUnsavedChanges: boolean;
  channel: RepositoryUpdateChannel;
  onChannelChange: (channel: RepositoryUpdateChannel) => void;
  disabled: boolean;
}) {
  useT();
  const {
    status,
    busy,
    action,
    error,
    connectionError,
    confirmation,
    setConfirmation,
    updating,
    check,
    confirm,
  } = useRepositoryUpdates();
  const noLauncherId = useId();
  const showcase = useUpdateShowcase(status?.showcase, status?.latestVersion ?? null);
  const [notes, setNotes] = useState<{
    open: boolean;
    status: RepositoryUpdateStatus;
    showcase: typeof showcase;
  } | null>(null);
  const hasNotes =
    status &&
    status.phase !== 'checking' &&
    (status.behind > 0 ||
      (status.currentVersion &&
        status.currentVersion === status.latestVersion &&
        (status.releaseNotes?.length || showcase)));

  const controlsDisabled = busy || updating || hasUnsavedChanges;
  const portable = status?.source === 'release';
  const problem =
    error ||
    (status?.error && localizedServerText(status.errorText, status.error)) ||
    connectionError;
  const state = updateState(status, action, Boolean(problem));
  const working = state.tone === 'busy';
  // The reason the buttons below are off; unsaved settings come first because Save is at hand.
  const reason = updating
    ? null
    : hasUnsavedChanges
      ? t('updates.saveFirst')
      : status?.blocker
        ? localizedServerText(status.blockerText, status.blocker)
        : null;
  const noLauncher = Boolean(status && !status.managedRestart && !reason && !updating);
  return (
    <>
      <SettingsRow id="studioUpdates" layout="stack">
        <section
          className="grid grid-cols-[minmax(0,1fr)] gap-(--space-3) text-xs"
          aria-label={t('updates.sectionLabel')}
        >
          <WidgetHeader
            icon={<IconCoffee aria-hidden="true" className="size-5" />}
            title="Cozy Studio"
            // After a failure the notice below has the button: one place to try again.
            action={
              problem && !updating ? null : (
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  disabled={controlsDisabled || status?.phase === 'checking'}
                  aria-label={t('updates.checkNow')}
                  data-tooltip={t('updates.checkNow')}
                  onClick={() => void check()}
                >
                  <IconRefresh
                    aria-hidden="true"
                    className={cn(working && 'animate-spin motion-reduce:animate-none')}
                  />
                  <span className="max-sm:sr-only">{t('updates.check')}</span>
                </Button>
              )
            }
          >
            <span
              aria-hidden="true"
              className={cn('size-2 shrink-0 rounded-full transition-colors', DOTS[state.tone])}
            />
            <span className="min-w-0">{state.text}</span>
          </WidgetHeader>
          {status ? (
            <WidgetRows>
              <WidgetRow label={t('updates.row.installed')}>
                {status.currentVersion ? `v${status.currentVersion.replace(/^v/, '')}` : null}
                {status.currentVersion && status.currentCommit ? ' ' : null}
                {status.currentCommit ? (
                  <code className="text-[11px] text-[color:var(--wb-muted)]">
                    {status.currentCommit.slice(0, 8)}
                  </code>
                ) : null}
              </WidgetRow>
              <WidgetRow
                label={t('updates.row.available')}
                className={status.behind ? 'font-semibold' : undefined}
              >
                {availableText(status)}
              </WidgetRow>
              <WidgetRow label={t('updates.row.checked')} className="tabular-nums">
                {status.checkedAt
                  ? formatDateTime(status.checkedAt, { dateStyle: 'medium', timeStyle: 'short' })
                  : t('updates.row.never')}
              </WidgetRow>
            </WidgetRows>
          ) : null}
          {!updating && problem ? (
            <WidgetNotice tone="danger" alert>
              <div className="flex flex-wrap items-center justify-between gap-x-(--space-3) gap-y-(--space-2)">
                <span className="min-w-0">{problem}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  disabled={controlsDisabled || status?.phase === 'checking'}
                  onClick={() => void check()}
                >
                  <IconRefresh
                    aria-hidden="true"
                    className={cn(working && 'animate-spin motion-reduce:animate-none')}
                  />
                  {t('settings.retry')}
                </Button>
              </div>
            </WidgetNotice>
          ) : null}
          {reason ? <WidgetNotice tone="warning">{reason}</WidgetNotice> : null}
          <div className="flex flex-wrap gap-(--space-2)">
            {status?.behind || status?.canUpdate || updating ? (
              <Button
                variant="default"
                size="sm"
                type="button"
                disabled={controlsDisabled || !status?.canUpdate}
                onClick={() => status && setConfirmation({ action: 'update', status })}
              >
                {t('updates.updateRestart')}
              </Button>
            ) : null}
            <span
              className="contents"
              data-tooltip={noLauncher ? t('statusBar.restart.noLauncher') : undefined}
            >
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={controlsDisabled || !status?.canRestart}
                aria-describedby={noLauncher ? noLauncherId : undefined}
                onClick={() => status && setConfirmation({ action: 'restart', status })}
              >
                {t('updates.restartStudio')}
              </Button>
            </span>
            {noLauncher ? (
              <span id={noLauncherId} className="sr-only">
                {t('statusBar.restart.noLauncher')}
              </span>
            ) : null}
            {hasNotes ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-haspopup="dialog"
                onClick={() => setNotes({ open: true, status, showcase })}
              >
                <IconFileText aria-hidden="true" />
                {t('statusBar.update.notes')}
              </Button>
            ) : null}
            {onOpenNews ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={controlsDisabled || disabled}
                onClick={onOpenNews}
              >
                {t('news.reopen')}
              </Button>
            ) : null}
          </div>
          {notes ? (
            <UpdateChangelogDialog
              open={notes.open}
              onClose={() => setNotes({ ...notes, open: false })}
              title={t('statusBar.update.notes')}
              updateStatus={notes.status}
              showcase={notes.showcase}
            />
          ) : null}
          <UpdateConfirmation
            confirmation={confirmation}
            setConfirmation={setConfirmation}
            confirm={confirm}
          />
        </section>
      </SettingsRow>
      <SettingsRow
        id="updateChannel"
        status={
          status?.followsBetas ? t('updates.betas') : portable ? t('updates.portable') : undefined
        }
      >
        {portable ? (
          <span className="text-sm text-[color:var(--wb-ink)]">{t('updates.releases')}</span>
        ) : (
          <Select<string>
            modal={false}
            value={channel}
            disabled={disabled || busy || updating}
            onValueChange={(nextValue: string | null) =>
              onChannelChange((nextValue ?? '') as RepositoryUpdateChannel)
            }
            items={[
              { value: 'releases', label: t('updates.releases') },
              { value: 'commits', label: t('updates.commits') },
            ]}
          >
            <SelectTrigger aria-label={t('updates.channel')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="releases">{t('updates.releases')}</SelectItem>
              <SelectItem value="commits">{t('updates.commits')}</SelectItem>
            </SelectContent>
          </Select>
        )}
      </SettingsRow>
    </>
  );
}
