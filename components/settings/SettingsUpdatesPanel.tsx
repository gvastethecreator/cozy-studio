import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { useState } from 'react';
import type {
  RepositoryUpdateChannel,
  RepositoryUpdateStatus,
} from '../../packages/shared/src/repositoryUpdates';
import { ConfirmationModal } from '../ConfirmationModal';
import { localizedServerText } from '../../lib/serverText';
import { formatDateTime, t, useT } from '../../lib/i18n';
import { useRepositoryUpdateStatus } from '../../hooks/useRepositoryUpdateStatus';
import { SettingsInfo } from './SettingsLayout';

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

function updateStatusText(status: RepositoryUpdateStatus | null, busy: boolean) {
  const updating = status?.phase === 'updating' || status?.phase === 'restarting';
  return updating
    ? status.phase === 'updating'
      ? status.source === 'release'
        ? t('updates.staging')
        : t('updates.updatingDeps')
      : t('updates.restarting')
    : status?.phase === 'checking' || busy
      ? t('updates.checking')
      : status?.behind
        ? status.channel === 'releases'
          ? t('updates.available', { version: status.latestVersion ?? '' })
          : t('updates.commitsBehind', { count: status.behind })
        : status?.checkedAt && !status.error
          ? status.channel === 'releases'
            ? t('updates.current')
            : t('updates.upToDateMain')
          : t('updates.checkPrompt');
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

function UpdateStatusSummary({
  status,
  busy,
  error,
  connectionError,
  updating,
}: Pick<
  ReturnType<typeof useRepositoryUpdates>,
  'status' | 'busy' | 'error' | 'connectionError' | 'updating'
>) {
  const displayedError =
    error ||
    (status?.error && localizedServerText(status.errorText, status.error)) ||
    connectionError;
  return (
    <>
      {(status?.currentCommit || status?.currentVersion) && (
        <p className="studio-muted text-xs">
          {t('updates.installed', {
            version: status.currentVersion
              ? `v${status.currentVersion.replace(/^v/, '')}`
              : (status.currentCommit?.slice(0, 8) ?? ''),
          })}
          {status.currentVersion && status.currentCommit
            ? ` · ${status.currentCommit.slice(0, 8)}`
            : ''}
          {status.checkedAt
            ? ` · ${t('updates.lastChecked', { date: formatDateTime(status.checkedAt) })}`
            : ''}
        </p>
      )}
      {!updating && displayedError && (
        <p role="alert" className="text-sm text-[color:var(--wb-danger)]">
          {displayedError}
        </p>
      )}
      {!updating && status?.blocker && (
        <p className="studio-muted text-sm">
          {localizedServerText(status.blockerText, status.blocker)}
        </p>
      )}
    </>
  );
}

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
    error,
    connectionError,
    confirmation,
    setConfirmation,
    updating,
    check,
    confirm,
  } = useRepositoryUpdates();

  const controlsDisabled = busy || updating || hasUnsavedChanges;
  return (
    <section className="settings-form-stack" aria-label={t('updates.sectionLabel')}>
      <Field className="settings-form-stack">
        <div className="flex items-center gap-1.5">
          <FieldLabel aria-label={t('updates.channel')} className="block min-w-0">
            {t('updates.channel')}
          </FieldLabel>
          <SettingsInfo
            text={t(status?.source === 'release' ? 'updates.portable' : 'updates.git')}
            label={t('updates.channel')}
          />
        </div>
        <Select<string>
          modal={false}
          value={String(status?.source === 'release' ? 'releases' : channel)}
          disabled={disabled || busy || updating || status?.source === 'release'}
          onValueChange={(nextValue: string | null) =>
            onChannelChange((nextValue ?? '') as RepositoryUpdateChannel)
          }
          items={[
            { value: String('releases'), label: String(t('updates.releases')) },
            { value: String('commits'), label: String(t('updates.commits')) },
          ]}
        >
          <SelectTrigger aria-label={t('updates.channel')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('releases')}>{t('updates.releases')}</SelectItem>
            <SelectItem value={String('commits')}>{t('updates.commits')}</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <p className="studio-muted text-sm" role="status">
        {updateStatusText(status, busy)}
      </p>
      {/* Details sit below the buttons, so lines that appear after a check never move them. */}
      <div className="flex flex-wrap gap-(--space-2)">
        {onOpenNews && (
          <Button
            type="button"
            variant="outline"
            disabled={controlsDisabled || disabled}
            onClick={onOpenNews}
          >
            {t('news.reopen')}
          </Button>
        )}
        <Button
          variant="secondary"
          type="button"
          disabled={controlsDisabled || status?.phase === 'checking'}
          aria-label={t('updates.checkNow')}
          onClick={() => void check()}
          className="px-(--space-4)"
        >
          {t('updates.checkNow')}
        </Button>
        <Button
          variant="default"
          type="button"
          disabled={controlsDisabled || !status?.canUpdate}
          onClick={() => status && setConfirmation({ action: 'update', status })}
        >
          {t('updates.updateRestart')}
        </Button>
        <Button
          variant="secondary"
          type="button"
          disabled={controlsDisabled || !status?.canRestart}
          onClick={() => status && setConfirmation({ action: 'restart', status })}
          className="px-(--space-4)"
        >
          {t('updates.restartStudio')}
        </Button>
      </div>
      {hasUnsavedChanges && <p className="studio-muted text-sm">{t('updates.saveFirst')}</p>}
      <UpdateStatusSummary
        status={status}
        busy={busy}
        error={error}
        connectionError={connectionError}
        updating={updating}
      />
      <UpdateConfirmation
        confirmation={confirmation}
        setConfirmation={setConfirmation}
        confirm={confirm}
      />
    </section>
  );
}
