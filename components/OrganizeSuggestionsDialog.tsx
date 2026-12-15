import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import React, { useEffect, useState } from 'react';
import { useT } from '../lib/i18n';
import { createPortal } from 'react-dom';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  parseImageHashtags,
  parseCatalogOrganizeInput,
  type CatalogCollection,
  type CatalogOrganizeResult,
  type CatalogOrganizeSuggestion,
} from '../packages/shared/src';
import Tooltip from './StudioTooltip';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import {
  getCatalogOrganizeSuggestions,
  listCatalogCollections,
  notifyCatalogOrganizationChanged,
  organizeCatalogImages,
  undoCatalogOrganize,
} from '../services/studio-api/catalog';
import { StudioApiError } from '../services/studio-api/http';

type ReviewGroup = CatalogOrganizeSuggestion['groups'][number] & {
  included: boolean;
  tagDraft: string;
};
type AppliedGroup = { index: number; result: CatalogOrganizeResult; undone: boolean };
type Phase = 'loading' | 'review' | 'applying' | 'done' | 'undoing';
type DialogError = { action: 'load' | 'apply' | 'undo'; message: string; conflict?: boolean };

export function OrganizeSuggestionsDialog({
  workspaceId,
  onClose: onClosed,
  onCatalogChanged,
}: {
  workspaceId: string;
  onClose: () => void;
  onCatalogChanged?: () => void;
}) {
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);

  const { t } = useT();
  const [phase, setPhase] = useState<Phase>('loading');
  const [groups, setGroups] = useState<ReviewGroup[]>([]);
  const [suggestion, setSuggestion] = useState<CatalogOrganizeSuggestion | null>(null);
  const [collections, setCollections] = useState<CatalogCollection[]>([]);
  const [applied, setApplied] = useState<AppliedGroup[]>([]);
  const [uncertainGroup, setUncertainGroup] = useState<{ index: number; name: string } | null>(
    null,
  );
  const [undoStarted, setUndoStarted] = useState(false);
  const [skippedCount, setSkippedCount] = useState(0);
  const [error, setError] = useState<DialogError | null>(null);
  const [revision, setRevision] = useState(0);
  const [source, setSource] = useState<'outputs' | 'references'>('outputs');
  // The toggle stays once the workspace showed references, also after they are all organized.
  const [hasReferences, setHasReferences] = useState(false);
  const busy = phase === 'applying' || phase === 'undoing';
  const close = () => {
    if (!busy) onClose();
  };

  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    setError(null);
    void Promise.all([
      getCatalogOrganizeSuggestions(workspaceId, source),
      listCatalogCollections(workspaceId),
    ]).then(
      ([next, existing]) => {
        if (cancelled) return;
        setSuggestion(next);
        if (next.references > 0) setHasReferences(true);
        // Nothing to group among the images, but references wait: start on them.
        if (source === 'outputs' && next.total === 0 && next.references > 0)
          setSource('references');
        setGroups(next.groups.map((group) => ({ ...group, included: true, tagDraft: '' })));
        setCollections(existing);
        setPhase('review');
      },
      (cause: unknown) => {
        if (!cancelled)
          setError({
            action: 'load',
            message: cause instanceof Error ? cause.message : t('library.suggestions.loadError'),
          });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspaceId, source, revision, t]);

  const updateGroup = (index: number, patch: Partial<ReviewGroup>) =>
    setGroups((current) =>
      current.map((group, i) => (i === index ? { ...group, ...patch } : group)),
    );
  const completed = new Set(applied.map((item) => item.index));
  const pending = groups.flatMap((group, index) =>
    group.included && !completed.has(index) ? [{ group, index }] : [],
  );
  const active = applied.filter((item) => !item.undone);
  const undoable = active.filter((item) => item.result.operationId);
  const organizedIds = new Set(
    active.flatMap(({ result }) => [
      ...Object.values(result.tags.added).flat(),
      ...(result.collection?.addedImageIds ?? []),
    ]),
  );
  const collectionCount = new Set(
    active.flatMap(({ result }) =>
      result.collection?.addedImageIds.length ? [result.collection.id] : [],
    ),
  ).size;
  const remaining =
    (suggestion?.total ?? 0) -
    groups.reduce((count, group) => count + (group.included ? group.imageIds.length : 0), 0);
  const refresh = () => {
    notifyCatalogOrganizationChanged();
    onCatalogChanged?.();
  };

  const apply = async () => {
    setPhase('applying');
    setError(null);
    let changed = false;
    let currentName = '';
    let requestingIndex: number | null = null;
    try {
      // Validate the edited proposals before applying the first group.
      const inputs = pending.map(({ group, index }) => {
        currentName =
          group.collection.trim() || t('library.suggestions.group', { number: String(index + 1) });
        const addTags = [...new Set([...group.tags, ...parseImageHashtags(group.tagDraft)])];
        if (!group.collection.trim() && !addTags.length) {
          throw new Error(t('library.suggestions.emptyGroup'));
        }
        return {
          index,
          name: currentName,
          input: parseCatalogOrganizeInput({
            source: 'ui',
            workspaceId,
            imageIds: group.imageIds,
            addTags,
            ...(group.collection.trim() && { addToCollection: group.collection }),
          }),
        };
      });
      for (const { input, index, name } of inputs) {
        currentName = name;
        requestingIndex = index;
        const result = await organizeCatalogImages(input);
        requestingIndex = null;
        changed = true;
        setApplied((current) => [...current, { index, result, undone: false }]);
      }
      setPhase('done');
    } catch (cause) {
      const rejected =
        cause instanceof StudioApiError &&
        cause.status >= 400 &&
        cause.status < 500 &&
        cause.status !== 408;
      if (requestingIndex !== null && !rejected) {
        // A lost response can hide a committed operation. A no-op retry cannot recover its id.
        setUncertainGroup({ index: requestingIndex, name: currentName });
        changed = true;
        setError({
          action: 'apply',
          message: t('library.suggestions.unconfirmedError', {
            name: currentName,
            error: cause instanceof Error ? cause.message : t('library.suggestions.lostResponse'),
          }),
        });
      } else {
        setError({
          action: 'apply',
          message: t('library.suggestions.partialError', {
            name: currentName,
            error: cause instanceof Error ? cause.message : t('library.suggestions.organizeError'),
          }),
        });
      }
      setPhase('review');
    } finally {
      if (changed) refresh();
    }
  };

  const undo = async () => {
    setPhase('undoing');
    setUndoStarted(true);
    setError(null);
    let changed = false;
    try {
      for (const item of [...undoable].reverse()) {
        const result = await undoCatalogOrganize(item.result.operationId!);
        changed = true;
        setApplied((current) =>
          current.map((entry) => (entry.index === item.index ? { ...entry, undone: true } : entry)),
        );
        setSkippedCount((count) => count + result.skippedImageIds.length);
      }
    } catch (cause) {
      const conflict = cause instanceof StudioApiError && cause.status === 409;
      setError({
        action: 'undo',
        conflict,
        message: t(
          conflict ? 'library.suggestions.undoConflict' : 'library.suggestions.undoUnconfirmed',
          { error: cause instanceof Error ? cause.message : t('library.suggestions.undoError') },
        ),
      });
    } finally {
      setPhase('done');
      if (changed) refresh();
    }
  };

  return createPortal(
    <Dialog
      open={dialogOpen}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={'input'}
        aria-label={t('library.suggestions.title')}
        onClick={(event) => event.stopPropagation()}
        className="max-w-2xl sm:max-w-2xl max-h-[85vh] overflow-y-auto gap-0 p-5"
      >
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">{t('library.suggestions.title')}</h2>
            <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
              {t(
                source === 'references'
                  ? 'library.suggestions.introReferences'
                  : 'library.suggestions.intro',
              )}
            </p>
          </div>
          <Button
            variant="secondary"
            type="button"
            aria-label={t('library.suggestions.close')}
            data-icon-action=""
            disabled={busy}
            onClick={close}
            className=" rounded px-2 py-1"
          >
            ×
          </Button>
        </header>
        {hasReferences && (
          <div
            role="group"
            aria-label={t('library.suggestions.source')}
            className="mb-4 flex h-(--control-height) w-fit items-stretch gap-0.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-0.5"
          >
            {(['outputs', 'references'] as const).map((option) => {
              const selected = source === option;
              return (
                <Tooltip
                  key={option}
                  content={t(`library.suggestions.${option}Tip`)}
                  position="top"
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    aria-pressed={selected}
                    disabled={busy || applied.length > 0 || Boolean(uncertainGroup)}
                    onClick={() => setSource(option)}
                    className={`studio-segment h-full min-h-0 rounded-[var(--wb-radius)] px-2.5 text-xs ${
                      selected
                        ? ''
                        : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]'
                    }`}
                  >
                    {t(`library.suggestions.${option}`)}
                  </Button>
                </Tooltip>
              );
            })}
          </div>
        )}
        {phase === 'loading' && !error && (
          <p role="status" className="py-6 text-sm">
            {t('library.suggestions.finding')}
          </p>
        )}
        <OrganizeSuggestionsStatusBanners
          error={error}
          onRetryLoad={() => setRevision((value) => value + 1)}
          emptySuggestions={Boolean(suggestion && !groups.length)}
          uncertainGroup={uncertainGroup}
          appliedCount={applied.length}
          undoStarted={undoStarted}
          hasUndoable={undoable.length > 0}
          collectionCount={collectionCount}
          organizedCount={organizedIds.size}
          skippedCount={skippedCount}
        />
        {(phase === 'review' || phase === 'applying') && (
          <div className="space-y-3">
            {groups.map((group, index) => (
              <OrganizeSuggestionGroupCard
                key={`${group.collection}-${group.imageIds.join(',')}`}
                group={group}
                index={index}
                busy={busy}
                saved={completed.has(index)}
                uncertain={Boolean(uncertainGroup)}
                isUncertainGroup={uncertainGroup?.index === index}
                collections={collections}
                onUpdate={updateGroup}
              />
            ))}
          </div>
        )}
        {suggestion && !undoStarted && !uncertainGroup && phase !== 'done' && (
          <p className="mt-4 text-xs text-[color:var(--wb-muted)]">
            {t('library.suggestions.remaining', { count: String(remaining) })}
          </p>
        )}
        {source === 'references' &&
          suggestion?.visual &&
          suggestion.visual.left > 0 &&
          ((suggestion.visual.state === 'off' && (
            <Tooltip content={t('library.suggestions.visualOffHint')} position="top">
              <p tabIndex={0} className="mt-1 w-fit text-xs text-[color:var(--wb-muted)]">
                {t('library.suggestions.visualOff')}
              </p>
            </Tooltip>
          )) ||
            (suggestion.visual.state === 'indexing' && suggestion.visual.pending > 0 && (
              <Tooltip content={t('library.suggestions.visualPendingHint')} position="top">
                <p tabIndex={0} className="mt-1 w-fit text-xs text-[color:var(--wb-muted)]">
                  {t('library.suggestions.visualPending', {
                    count: String(suggestion.visual.pending),
                  })}
                </p>
              </Tooltip>
            )))}
        {suggestion && suggestion.moreGroups > 0 && phase !== 'done' && (
          <Tooltip content={t('library.suggestions.moreGroupsHint')} position="top">
            <p tabIndex={0} className="mt-1 w-fit text-xs text-[color:var(--wb-muted)]">
              {t('library.suggestions.moreGroups', { count: String(suggestion.moreGroups) })}
            </p>
          </Tooltip>
        )}
        <p className="mt-2 text-xs text-[color:var(--wb-muted)]">
          {t(
            source === 'references'
              ? 'library.suggestions.usageReferences'
              : 'library.suggestions.usage',
          )}
        </p>
        {suggestion && suggestion.total > suggestion.scanned && (
          <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
            {t('library.suggestions.coverage', {
              scanned: String(suggestion.scanned),
              total: String(suggestion.total),
            })}
          </p>
        )}
        <OrganizeSuggestionsFooter
          phase={phase}
          busy={busy}
          error={error}
          hasUndoable={undoable.length > 0}
          canApply={
            !undoStarted &&
            !uncertainGroup &&
            (phase === 'review' || phase === 'applying') &&
            groups.length > 0
          }
          hasPending={pending.length > 0}
          hasUncertainGroup={Boolean(uncertainGroup)}
          onUndo={() => void undo()}
          onApply={() => void apply()}
          onClose={close}
        />
      </DialogContent>
    </Dialog>,
    document.body,
  );
}

function OrganizeSuggestionsStatusBanners({
  error,
  onRetryLoad,
  emptySuggestions,
  uncertainGroup,
  appliedCount,
  undoStarted,
  hasUndoable,
  collectionCount,
  organizedCount,
  skippedCount,
}: {
  error: DialogError | null;
  onRetryLoad: () => void;
  emptySuggestions: boolean;
  uncertainGroup: { index: number; name: string } | null;
  appliedCount: number;
  undoStarted: boolean;
  hasUndoable: boolean;
  collectionCount: number;
  organizedCount: number;
  skippedCount: number;
}) {
  const { t } = useT();
  const appliedMessageKey = collectionCount
    ? uncertainGroup
      ? 'library.suggestions.confirmedCollections'
      : 'library.suggestions.organizedCollections'
    : uncertainGroup
      ? 'library.suggestions.confirmedTags'
      : 'library.suggestions.organizedTags';

  return (
    <>
      {error && (
        <div
          role="alert"
          className="mb-4 rounded bg-destructive-text/10 text-foreground p-3 text-xs"
        >
          <p>{error.message}</p>
          {error.action === 'load' && (
            <Button
              variant="secondary"
              type="button"
              onClick={onRetryLoad}
              className=" mt-2 rounded px-3 py-2"
            >
              {t('library.suggestions.retry')}
            </Button>
          )}
          {error.conflict && <p className="mt-2">{t('library.suggestions.conflictHint')}</p>}
        </div>
      )}
      {emptySuggestions && <p className="py-6 text-sm">{t('library.suggestions.none')}</p>}
      {uncertainGroup && (
        <div role="status" className="mb-4 rounded bg-warning-text/10 text-foreground p-3 text-xs">
          <p>{t('library.suggestions.unknownGroup', { name: uncertainGroup.name })}</p>
          <p className="mt-1">{t('library.suggestions.unknownHint')}</p>
        </div>
      )}
      {appliedCount > 0 && (
        <div
          role="status"
          className="mb-4 rounded border border-[color:var(--wb-line)] p-3 text-sm"
        >
          {undoStarted && !hasUndoable
            ? uncertainGroup
              ? t('library.suggestions.confirmedUndone')
              : t('library.suggestions.allUndone')
            : t(appliedMessageKey, {
                count: String(organizedCount),
                collections: t('library.suggestions.collectionCount', {
                  count: String(collectionCount),
                }),
              })}
          {skippedCount > 0 && (
            <p className="mt-1 text-xs">
              {t('library.suggestions.skipped', { count: String(skippedCount) })}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function OrganizeSuggestionGroupCard({
  group,
  index,
  busy,
  saved,
  uncertain,
  isUncertainGroup,
  collections,
  onUpdate,
}: {
  group: ReviewGroup;
  index: number;
  busy: boolean;
  saved: boolean;
  uncertain: boolean;
  isUncertainGroup: boolean;
  collections: CatalogCollection[];
  onUpdate: (index: number, patch: Partial<ReviewGroup>) => void;
}) {
  const { t } = useT();
  const existing = collections.some(
    (item) =>
      item.kind === 'manual' &&
      item.name.toLocaleLowerCase() === group.collection.trim().toLocaleLowerCase(),
  );
  const statusText = isUncertainGroup
    ? t('library.suggestions.unknown')
    : saved
      ? t('library.suggestions.applied')
      : t('library.suggestions.imageCount', { count: String(group.imageIds.length) });

  return (
    <fieldset disabled={busy || saved || uncertain} className="studio-well suggest-card p-3">
      <legend className="sr-only">
        {t('library.suggestions.group', { number: String(index + 1) })}
      </legend>
      <div className="flex items-center gap-3">
        <Checkbox
          aria-label={t('library.suggestions.include', { number: String(index + 1) })}
          checked={group.included}
          onCheckedChange={(nextChecked) => onUpdate(index, { included: nextChecked })}
        />
        <label className="flex-1 text-xs">
          {t('library.suggestions.collectionLabel')}{' '}
          {existing && (
            <span className="text-[color:var(--wb-muted)]">
              {t('library.suggestions.existing')}
            </span>
          )}
          <Input
            aria-label={t('library.suggestions.collectionName', {
              number: String(index + 1),
            })}
            value={group.collection}
            maxLength={80}
            placeholder={t('library.suggestions.collectionPlaceholder')}
            onChange={(event) => onUpdate(index, { collection: event.target.value })}
            className="studio-well suggest-field mt-1 h-(--control-height) w-full px-2"
          />
        </label>
        <span className="text-xs text-[color:var(--wb-muted)]">{statusText}</span>
      </div>
      <p className="mt-2 text-xs text-[color:var(--wb-muted)]">
        {group.kind
          ? t(`library.suggestions.kind.${group.kind}`, { detail: group.detail })
          : group.reason}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {group.tags.map((tag) => (
          <Button
            variant="secondary"
            key={tag}
            type="button"
            aria-label={t('library.suggestions.removeTag', {
              tag,
              number: String(index + 1),
            })}
            onClick={() => onUpdate(index, { tags: group.tags.filter((value) => value !== tag) })}
            className=" rounded border border-[color:var(--wb-line)] px-2 py-1 text-xs"
          >
            #{tag} ×
          </Button>
        ))}
        <Input
          aria-label={t('library.suggestions.addTags', { number: String(index + 1) })}
          value={group.tagDraft}
          onChange={(event) => onUpdate(index, { tagDraft: event.target.value })}
          placeholder={t('library.suggestions.tagPlaceholder')}
          className="studio-well suggest-field min-w-0 flex-1 px-2 py-1 text-xs"
        />
      </div>
      {!!group.previewUrls.length && (
        <div className="mt-3 flex gap-2">
          {group.previewUrls.map((url, preview) => (
            <img
              key={`${url}-${preview}`}
              src={toStudioAssetUrl(url)}
              alt={t('library.suggestions.preview', {
                number: String(index + 1),
                preview: String(preview + 1),
              })}
              className="h-16 w-16 rounded object-cover"
            />
          ))}
        </div>
      )}
    </fieldset>
  );
}

function OrganizeSuggestionsFooter({
  phase,
  busy,
  error,
  hasUndoable,
  canApply,
  hasPending,
  hasUncertainGroup,
  onUndo,
  onApply,
  onClose,
}: {
  phase: Phase;
  busy: boolean;
  error: DialogError | null;
  hasUndoable: boolean;
  canApply: boolean;
  hasPending: boolean;
  hasUncertainGroup: boolean;
  onUndo: () => void;
  onApply: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <footer className="mt-5 flex justify-end gap-2">
      {hasUndoable && (
        <Button
          variant="secondary"
          type="button"
          disabled={busy}
          onClick={onUndo}
          className=" rounded border border-[color:var(--wb-line)] h-(--control-height) px-3 text-xs"
        >
          {phase === 'undoing'
            ? t('library.suggestions.undoing')
            : error?.action === 'undo'
              ? t('library.suggestions.retryUndo')
              : t('library.suggestions.undo')}
        </Button>
      )}
      {canApply && (
        <Button
          variant="secondary"
          type="button"
          disabled={busy || !hasPending}
          onClick={onApply}
          className=" rounded border border-[color:var(--wb-line)] h-(--control-height) px-3 text-xs"
        >
          {phase === 'applying'
            ? t('library.suggestions.applying')
            : error?.action === 'apply'
              ? t('library.suggestions.retryApply')
              : t('library.suggestions.apply')}
        </Button>
      )}
      <Button
        variant="secondary"
        type="button"
        disabled={busy}
        onClick={onClose}
        className=" rounded border border-[color:var(--wb-line)] h-(--control-height) px-3 text-xs"
      >
        {hasUncertainGroup ? t('library.suggestions.closeToReview') : t('library.suggestions.done')}
      </Button>
    </footer>
  );
}
