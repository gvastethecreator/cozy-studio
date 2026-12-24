import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useState, type ReactNode } from 'react';
import { IconCoffee, IconPower, IconRefresh } from '@tabler/icons-react';
import type {
  RepositoryUpdateChannel,
  RepositoryUpdateStatus,
} from '../../packages/shared/src/repositoryUpdates';
import { ConfirmationModal } from '../ConfirmationModal';
import { localizedServerText } from '../../lib/serverText';
import { formatDate, formatTime, t, useT } from '../../lib/i18n';
import {
  useRepositoryUpdateStatus,
  type RepositoryUpdateAction,
} from '../../hooks/useRepositoryUpdateStatus';
import { WidgetNotice } from '../shell/widgetParts';
import { UpdateChangelogDialog } from '../shell/UpdateChangelogDialog';
import { useUpdateShowcase } from '../../hooks/useUpdateShowcase';
import { RowMark, RowState, type RowTone } from './RowDetails';
import { SettingsListRow, SettingsProblem, SettingsRow } from './SettingsLayout';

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

/** When it last looked for updates; today, the hour is enough. */
function checkedText(checkedAt: string) {
  const time = formatTime(checkedAt, { hour: 'numeric', minute: '2-digit' });
  return new Date(checkedAt).toDateString() === new Date().toDateString()
    ? t('updates.checkedToday', { time })
    : t('updates.checkedOn', { date: formatDate(checkedAt, { dateStyle: 'medium' }) });
}

/** The one line that says how Studio is. */
function updateState(
  status: RepositoryUpdateStatus | null,
  action: RepositoryUpdateAction,
  failed: boolean,
): { text: string; tone: RowTone } {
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
  if (status?.behind)
    return {
      text: `${t('updates.statusAvailable')} · ${availableText(status)}`,
      tone: 'accent',
    };
  return status?.checkedAt
    ? {
        text: `${t('updates.state.current')} · ${checkedText(status.checkedAt)}`,
        tone: 'ready',
      }
    : { text: t('updates.state.unchecked'), tone: 'muted' };
}

/** What an update would install. */
function availableText(status: RepositoryUpdateStatus) {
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

/** Settings → Version & help: what is installed, what is new and the one action for it. */
export function SettingsUpdatesPanel({
  onOpenNews,
  hasUnsavedChanges,
  channel,
  onChannelChange,
  disabled,
  children,
}: {
  onOpenNews?: () => void;
  hasUnsavedChanges: boolean;
  channel: RepositoryUpdateChannel;
  onChannelChange: (channel: RepositoryUpdateChannel) => void;
  disabled: boolean;
  /** The notice of updates, which sits under the version. */
  children: ReactNode;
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
  const version = status?.currentVersion?.replace(/^v/, '');
  const canCheck = !controlsDisabled && status?.phase !== 'checking';
  const updateAhead = Boolean(status?.behind || status?.canUpdate || updating);
  return (
    <>
      <ul className="settings-list">
        <SettingsListRow
          data-settings-row="studioUpdates"
          mark={
            <RowMark>
              <IconCoffee className="size-5" />
            </RowMark>
          }
          name={version ? `Cozy Studio ${version}` : 'Cozy Studio'}
          badge={
            // On the commits of main, the version alone does not say what is installed.
            status?.channel === 'commits' && status.currentCommit ? (
              <code className="settings-list-tag">{status.currentCommit.slice(0, 8)}</code>
            ) : null
          }
          detail={
            <span role="status">
              <RowState tone={state.tone}>{state.text}</RowState>
            </span>
          }
          action={
            <>
              {hasNotes ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-haspopup="dialog"
                  onClick={() => setNotes({ open: true, status, showcase })}
                >
                  {t('statusBar.update.notes')}
                </Button>
              ) : null}
              {onOpenNews && !updateAhead ? (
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
              {/* After a failure the notice below has the button: one place to try again. */}
              {problem && !updating ? null : (
                <Button
                  variant="secondary"
                  size={updateAhead ? 'icon-sm' : 'sm'}
                  type="button"
                  disabled={!canCheck}
                  aria-label={t('updates.checkNow')}
                  data-tooltip={t('updates.checkNow')}
                  onClick={() => void check()}
                >
                  <IconRefresh
                    aria-hidden="true"
                    className={cn(working && 'animate-spin motion-reduce:animate-none')}
                  />
                  {updateAhead ? null : t('updates.check')}
                </Button>
              )}
              {updateAhead ? (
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
            </>
          }
        >
          {(problem && !updating) || reason ? (
            <div className="grid gap-(--space-2) pb-(--space-3)">
              {problem && !updating ? (
                <SettingsProblem onRetry={() => void check()} busy={!canCheck}>
                  {problem}
                </SettingsProblem>
              ) : null}
              {reason ? <WidgetNotice tone="warning">{reason}</WidgetNotice> : null}
            </div>
          ) : null}
        </SettingsListRow>
      </ul>
      {children}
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
      <SettingsRow
        id="restartStudio"
        status={noLauncher ? t('statusBar.restart.noLauncher') : undefined}
      >
        <Button
          variant="secondary"
          size="sm"
          type="button"
          disabled={controlsDisabled || !status?.canRestart}
          aria-label={t('updates.restartStudio')}
          onClick={() => status && setConfirmation({ action: 'restart', status })}
        >
          <IconPower aria-hidden="true" />
          {t('updates.restart')}
        </Button>
      </SettingsRow>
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
    </>
  );
}
