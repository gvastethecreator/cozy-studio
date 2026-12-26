import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useWorkspaceState } from '../../contexts/WorkspaceContext';
import { localizedServerText } from '../../lib/serverText';
import { useT } from '../../lib/i18n';
import { resolveCatalogEntryThumbnailUrl } from '../../lib/studioCatalogImageAdapter';
import type {
  CatalogDuplicateGroup,
  CatalogDuplicateScanResult,
} from '../../packages/shared/src/storageMaintenance';
import type { CatalogBatchCommandResult } from '../../packages/shared/src';
import { toStudioAssetUrl } from '../../services/studio-api/assetUrls';
import { archiveCatalogByFilter } from '../../services/studio-api/catalog';
import { findCatalogDuplicates } from '../../services/studio-api/maintenance';
import { ConfirmationModal } from '../ConfirmationModal';

function initialSelection(result: CatalogDuplicateScanResult) {
  const groups = [...result.exactGroups, ...result.groups];
  // One image can represent an exact group and also appear in a look-alike group.
  // Protect it everywhere, even if another group would have selected it as a copy.
  const keep = new Set(groups.map((group) => group.keeperId));
  const selected = new Set<string>();
  for (const group of groups) {
    for (const image of group.images) {
      if (image.isFavorite || group.metadataDiffers) keep.add(image.id);
      else selected.add(image.id);
    }
  }
  for (const id of keep) selected.delete(id);
  return selected;
}

export function SettingsDuplicatesPanel() {
  const { activeWorkspaceId, workspaces } = useWorkspaceState();
  const workspace = workspaces.find((entry) => entry.id === activeWorkspaceId);
  return (
    <WorkspaceDuplicatesPanel
      key={activeWorkspaceId}
      workspaceId={activeWorkspaceId}
      workspaceName={workspace?.name || activeWorkspaceId}
    />
  );
}

function WorkspaceDuplicatesPanel({
  workspaceId,
  workspaceName,
}: {
  workspaceId: string;
  workspaceName: string;
}) {
  const { t, formatBytes, formatDate } = useT();
  const [phase, setPhase] = useState<'idle' | 'scanning' | 'ready' | 'archiving'>('idle');
  const [result, setResult] = useState<CatalogDuplicateScanResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [archiveResult, setArchiveResult] = useState<CatalogBatchCommandResult | null>(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const requestId = useRef(0);

  // Opening the review starts it; closing it stops the scan.
  const start = useEffectEvent(() => void scan());
  useEffect(() => {
    // A discarded mount must not take the server’s exclusive scan lock.
    const current = requestId.current;
    queueMicrotask(() => {
      if (current === requestId.current) start();
    });
    return () => {
      requestId.current += 1;
    };
  }, []);

  const busy = phase === 'scanning' || phase === 'archiving';
  // Same-file groups first, then look-alike groups; one selection and one keeper rule for both.
  // Partial batches repeat thousands of disabled rows. Only the final selection is actionable.
  const groups: Array<CatalogDuplicateGroup & { exact: boolean }> =
    phase !== 'scanning' && result
      ? [
          ...result.exactGroups.map((group) => ({ ...group, exact: true })),
          ...result.groups.map((group) => ({ ...group, exact: false })),
        ]
      : [];
  const keepOne = groups.some((group) => group.images.every((image) => selected.has(image.id)));
  const canArchive = phase === 'ready' && selected.size > 0 && !keepOne;

  async function scan(clearArchiveResult = true) {
    const id = ++requestId.current;
    setPhase('scanning');
    setResult(null);
    setSelected(new Set());
    setError('');
    if (clearArchiveResult) setArchiveResult(null);
    try {
      let retrySkipped = clearArchiveResult;
      while (id === requestId.current) {
        const next = await findCatalogDuplicates({
          workspaceId,
          ...(retrySkipped ? { retrySkipped: true } : {}),
        });
        retrySkipped = false;
        if (id !== requestId.current) return;
        setResult(next);
        if (next.pending > 0 || (next.contentPending ?? 0) > 0) continue;
        setSelected(initialSelection(next));
        setPhase('ready');
        return;
      }
    } catch (cause) {
      if (id !== requestId.current) return;
      setError(cause instanceof Error ? cause.message : t('settings.duplicates.scanError'));
      setPhase('idle');
    }
  }

  async function archiveSelected() {
    setConfirming(false);
    if (!canArchive) return;
    const id = ++requestId.current;
    setPhase('archiving');
    setError('');
    try {
      const archived = await archiveCatalogByFilter({ ids: [...selected], workspaceId });
      if (id !== requestId.current) return;
      setArchiveResult(archived);
      await scan(false);
    } catch (cause) {
      if (id !== requestId.current) return;
      setError(cause instanceof Error ? cause.message : t('settings.duplicates.archiveError'));
      setPhase('ready');
    }
  }

  return (
    <section className="grid gap-(--space-2)" aria-label={t('settings.duplicates.heading')}>
      <div
        role="status"
        aria-live="polite"
        className="studio-muted text-[length:var(--type-xs)] leading-(--type-xs-leading)"
      >
        {phase === 'scanning' &&
          !result &&
          t('settings.duplicates.starting', { workspace: workspaceName })}
        {result &&
          t('settings.duplicates.progress', {
            checked: result.checked,
            total: result.total,
            workspace: workspaceName,
          })}
        {result && result.skipped > 0 && (
          <p>{t('settings.duplicates.skipped', { count: result.skipped })}</p>
        )}
        {result && (result.contentPending ?? 0) > 0 && (
          <p>{t('settings.duplicates.contentPending', { count: result.contentPending ?? 0 })}</p>
        )}
        {phase === 'ready' && groups.length === 0 && (
          <p>{t('settings.duplicates.none', { workspace: workspaceName })}</p>
        )}
        {archiveResult && (
          <p>{t('settings.duplicates.archived', { count: archiveResult.changedCount })}</p>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="mt-(--space-2) text-[length:var(--type-xs)] leading-(--type-xs-leading) text-[color:var(--wb-warning)]"
        >
          {error}
        </p>
      )}
      {archiveResult && archiveResult.failed.length > 0 && (
        <div
          role="alert"
          className="mt-(--space-2) text-[length:var(--type-xs)] leading-(--type-xs-leading) text-[color:var(--wb-warning)]"
        >
          <p>{t('settings.duplicates.failed', { count: archiveResult.failed.length })}</p>
          <ul>
            {archiveResult.failed.map((failure) => (
              <li key={failure.id}>
                {failure.id}:{' '}
                {localizedServerText(
                  failure.messageText,
                  failure.message || t('settings.duplicates.archiveError'),
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {groups.length > 0 && (
        <div className="mt-(--space-3) grid gap-(--space-3)">
          {groups.map((group, index) => (
            <fieldset
              key={`${group.exact ? 'exact' : 'similar'}:${group.keeperId}`}
              disabled={busy}
              data-kind={group.exact ? 'exact' : 'similar'}
              className="settings-duplicate-group min-w-0 rounded-[var(--wb-radius)] border border-border p-(--space-3)"
            >
              <legend className="flex items-center gap-(--space-2) px-1 text-sm">
                {t('settings.duplicates.group', { number: index + 1, count: group.images.length })}
                <span
                  className={`settings-health-chip ${
                    group.exact ? 'text-[color:var(--wb-ink)]' : 'text-[color:var(--wb-muted)]'
                  }`}
                  data-tooltip={t(
                    group.exact
                      ? 'settings.duplicates.sameFileTip'
                      : 'settings.duplicates.looksAlikeTip',
                  )}
                >
                  {t(
                    group.exact ? 'settings.duplicates.sameFile' : 'settings.duplicates.looksAlike',
                  )}
                </span>
              </legend>
              {group.metadataDiffers && (
                <p className="studio-muted mb-(--space-2) text-xs">
                  {t('settings.duplicates.metadataDiffers')}
                </p>
              )}
              <div className="flex gap-(--space-3) overflow-x-auto pb-(--space-2)">
                {group.images.map((image) => (
                  <div key={image.id} className="w-36 shrink-0 text-xs">
                    <a
                      href={toStudioAssetUrl(image.publicUrl)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={t('settings.duplicates.openImage', { id: image.id })}
                    >
                      <img
                        src={resolveCatalogEntryThumbnailUrl(image)}
                        loading="lazy"
                        alt=""
                        className="h-28 w-full rounded object-contain bg-[color:var(--wb-well)]"
                      />
                    </a>
                    <label className="mt-(--space-2) flex items-start gap-(--space-2)">
                      <Checkbox
                        checked={selected.has(image.id)}
                        aria-label={t('settings.duplicates.select', { id: image.id })}
                        onCheckedChange={(nextChecked) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (nextChecked) next.add(image.id);
                            else next.delete(image.id);
                            return next;
                          })
                        }
                      />
                      {selected.has(image.id)
                        ? t('settings.duplicates.archive')
                        : t('settings.duplicates.kept')}
                    </label>
                    {image.isFavorite && <p>{t('settings.duplicates.favorite')}</p>}
                    <p className="mt-1">{formatDate(image.createdAt)}</p>
                    <p>
                      {image.width && image.height
                        ? `${image.width} × ${image.height}`
                        : t('settings.duplicates.unknownDimensions')}
                    </p>
                    <p>
                      {image.fileSizeBytes === null
                        ? t('settings.duplicates.unknownSize')
                        : formatBytes(image.fileSizeBytes)}
                    </p>
                    <p className="break-words">
                      {t('settings.duplicates.workflow', {
                        name: image.recipeId || t('settings.general.defaultWorkflow'),
                      })}
                    </p>
                  </div>
                ))}
              </div>
            </fieldset>
          ))}
          {keepOne && (
            <p
              role="alert"
              className="text-[length:var(--type-xs)] leading-(--type-xs-leading) text-[color:var(--wb-warning)]"
            >
              {t('settings.duplicates.keepOne')}
            </p>
          )}
          {phase !== 'scanning' && (
            <Button
              variant="secondary"
              type="button"
              disabled={!canArchive}
              onClick={() => setConfirming(true)}
              className=" justify-self-start px-(--space-3)"
            >
              {phase === 'archiving'
                ? t('settings.duplicates.archiving')
                : t('settings.duplicates.move', { count: selected.size })}
            </Button>
          )}
        </div>
      )}
      <ConfirmationModal
        isOpen={confirming}
        title={t('settings.duplicates.move', { count: selected.size })}
        description={t('settings.duplicates.confirm')}
        confirmLabel={t('settings.duplicates.move', { count: selected.size })}
        cancelLabel={t('settings.duplicates.cancel')}
        tone="warning"
        onClose={() => setConfirming(false)}
        onConfirm={archiveSelected}
      />
    </section>
  );
}
