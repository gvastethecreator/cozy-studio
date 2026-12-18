import { localizedServerText } from '../../lib/serverText';
import React from 'react';
import { IconX as X } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import type { RepositoryUpdateStatus } from '../../packages/shared/src/repositoryUpdates';
import type { UpdateShowcase } from '../../packages/shared/src/updateShowcase';
import { t } from '../../lib/i18n';
import { SafeMarkdown } from '../SafeMarkdown';
import Tooltip from '../StudioTooltip';
import { UpdateShowcaseView } from '../updates/UpdateShowcaseView';

const RELEASE_PAGE = 'https://github.com/gvastethecreator/cozy-studio/releases/tag/';

const NOTES_CLASS =
  'text-xs leading-relaxed text-[color:var(--wb-ink)] [&_a]:text-[color:var(--wb-ink)] [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-[color:var(--wb-line)] [&_blockquote]:pl-2 [&_code]:rounded [&_code]:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] [&_code]:px-1 [&_h3]:mt-3 [&_h3]:text-xs [&_h3]:font-semibold [&_h4]:mt-3 [&_h4]:text-xs [&_h4]:font-semibold [&_h5]:mt-3 [&_h5]:text-xs [&_h5]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:my-1.5 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] [&_pre]:p-2 [&_ul]:list-disc [&_ul]:pl-4';

export function UpdateChangelogDialog({
  open,
  onClose,
  title,
  updateStatus,
  actions,
  showcase,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  updateStatus: RepositoryUpdateStatus;
  /** Settings already owns its update actions. Its notes are read-only. */
  actions?: {
    error: string | null;
    busy: boolean;
    confirmInstall: boolean;
    onInstallClick: () => void;
    onRetryCheck: () => void;
    onSkipVersion: () => void;
    onOpenUpdates: () => void;
  };
  /** The animated scenes of this release, once they are downloaded and checked. */
  showcase?: UpdateShowcase | null;
}) {
  const currentVersionLabel =
    updateStatus.currentVersion ??
    updateStatus.currentCommit?.slice(0, 7) ??
    t('statusBar.update.current');
  const targetVersion =
    updateStatus.behind > 0 ? (updateStatus.latestVersion ?? updateStatus.latestCommit) : null;
  const inProgress = updateStatus.phase === 'updating' || updateStatus.phase === 'restarting';
  const failed = updateStatus.phase === 'error';
  const notes = updateStatus.releaseNotes ?? [];
  const wide = Boolean(showcase?.scenes.length);
  const [sceneIndex, setSceneIndex] = React.useState(0);
  const commits = updateStatus.commits;
  const loading = updateStatus.phase === 'checking';
  const offline = !loading && typeof navigator !== 'undefined' && navigator.onLine === false;
  const hasNotes = notes.some((note) => note.body.trim());
  const releaseUrl =
    notes[0]?.url ??
    (updateStatus.source === 'release' || updateStatus.channel === 'releases'
      ? targetVersion
        ? `${RELEASE_PAGE}v${targetVersion}`
        : null
      : null);
  const blockedReason =
    actions &&
    updateStatus.blocker &&
    localizedServerText(updateStatus.blockerText, updateStatus.blocker);
  const canInstall = Boolean(targetVersion && updateStatus.latestCommit);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-label={title}
        initialFocus={wide ? '.update-showcase-title' : undefined}
        className={
          wide
            ? 'update-showcase-dialog flex flex-col gap-0 overflow-hidden p-0'
            : 'w-full max-w-lg gap-0 overflow-hidden p-0'
        }
      >
        <div
          className="update-showcase-head flex items-start justify-between gap-3 border-b border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-5 py-4"
          data-wide={wide || undefined}
        >
          <div className="min-w-0">
            <DialogTitle
              tabIndex={wide ? -1 : undefined}
              className="update-showcase-title text-sm font-medium tracking-normal text-[color:var(--wb-ink)]"
            >
              {title}
            </DialogTitle>
            <DialogDescription
              render={<div />}
              className="mt-1 text-xs text-[color:var(--wb-muted)]"
            >
              <Tooltip
                content={targetVersion ? t('statusBar.update.versionsHint') : undefined}
                hidden={!targetVersion}
                position="bottom"
              >
                <span>
                  {currentVersionLabel}
                  {targetVersion ? ` → ${targetVersion}` : ''}
                </span>
              </Tooltip>
            </DialogDescription>
          </div>
          <Button
            variant="ghost"
            type="button"
            aria-label={t('confirm.close')}
            data-icon-action=""
            onClick={onClose}
            className="size-8 shrink-0 p-0 text-[color:var(--wb-muted)]"
          >
            <X width={16} height={16} />
          </Button>
        </div>

        {wide && showcase ? (
          <UpdateShowcaseView
            showcase={showcase}
            index={sceneIndex}
            onIndexChange={setSceneIndex}
            changesFallback={notes.map((note) =>
              note.body.trim() ? (
                <section key={note.version}>
                  {notes.length > 1 ? <h3>{note.version}</h3> : null}
                  <SafeMarkdown source={note.body} className={NOTES_CLASS} />
                </section>
              ) : null,
            )}
          />
        ) : (
          <div
            className="max-h-[min(50vh,22rem)] min-h-24 overflow-y-auto px-5 py-3"
            tabIndex={0}
            aria-label={t('statusBar.update.notes')}
            aria-busy={loading}
          >
            {loading ? (
              <div className="space-y-2" role="status" aria-label={t('statusBar.update.loading')}>
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-5/6" />
              </div>
            ) : offline && !hasNotes && commits.length === 0 ? (
              <p className="m-0 text-xs text-[color:var(--wb-muted)]">
                {t('statusBar.update.offline')}
              </p>
            ) : hasNotes ? (
              notes.map((note, index) => (
                <section
                  key={note.version}
                  className={index > 0 ? 'mt-3 border-t border-[color:var(--wb-line)] pt-3' : ''}
                >
                  {notes.length > 1 ? (
                    <div className="text-2xs font-medium text-[color:var(--wb-muted)]">
                      {note.version}
                    </div>
                  ) : null}
                  {note.body.trim() ? (
                    <SafeMarkdown source={note.body} className={NOTES_CLASS} />
                  ) : null}
                </section>
              ))
            ) : commits.length > 0 ? (
              <ul className={`${NOTES_CLASS} m-0 list-disc pl-4`}>
                {commits.map((commit) => (
                  <li key={commit.commit}>{commit.title}</li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-xs text-[color:var(--wb-muted)]">
                {t('statusBar.update.noNotes')}
              </p>
            )}
          </div>
        )}

        {actions && (actions.error || updateStatus.error) ? (
          <p
            role="alert"
            className="m-0 border-t border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-danger)_10%,transparent)] px-5 py-2 text-2xs text-[color:var(--wb-danger)]"
          >
            {actions.error ?? localizedServerText(updateStatus.errorText, updateStatus.error ?? '')}
          </p>
        ) : null}
        {blockedReason ? (
          <p className="m-0 border-t border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-warning)_12%,transparent)] px-5 py-2 text-2xs text-[color:var(--wb-warning)]">
            {blockedReason}
          </p>
        ) : null}

        {actions || releaseUrl ? (
          <div className="flex flex-col gap-2 border-t border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1">
              {releaseUrl ? (
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs text-[color:var(--wb-muted)]"
                >
                  <a href={releaseUrl} target="_blank" rel="noreferrer">
                    {t('statusBar.update.fullRelease')}
                  </a>
                </Button>
              ) : null}
              {actions && !inProgress && targetVersion ? (
                <Tooltip content={t('statusBar.update.skipHint')} position="top">
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    disabled={actions.busy}
                    className="h-8 px-2 text-xs text-[color:var(--wb-muted)]"
                    onClick={actions.onSkipVersion}
                  >
                    {t('statusBar.update.skipVersion')}
                  </Button>
                </Tooltip>
              ) : null}
              {actions ? (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  className="h-8 px-2 text-xs text-[color:var(--wb-muted)]"
                  onClick={actions.onOpenUpdates}
                >
                  {t('statusBar.update.openUpdates')}
                </Button>
              ) : null}
            </div>
            {!actions ? null : failed ? (
              <Button
                variant="outline"
                size="sm"
                type="button"
                disabled={actions.busy}
                className="h-8 px-3 text-xs"
                onClick={actions.onRetryCheck}
              >
                {t('statusBar.update.retryCheck')}
              </Button>
            ) : canInstall ? (
              <Tooltip
                content={blockedReason ?? undefined}
                position="top"
                hidden={!blockedReason}
                className="max-sm:w-full"
              >
                <Button
                  variant="default"
                  size="sm"
                  type="button"
                  disabled={actions.busy || inProgress || !updateStatus.canUpdate}
                  className="h-8 px-3 text-xs max-sm:w-full"
                  onClick={actions.onInstallClick}
                >
                  {actions.confirmInstall
                    ? t('statusBar.update.confirmInstall')
                    : t('statusBar.update.install')}
                </Button>
              </Tooltip>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
