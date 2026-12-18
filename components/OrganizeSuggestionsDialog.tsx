import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  IconAlertTriangle as Alert,
  IconCheck as Check,
  IconFolderPlus as FolderPlus,
  IconFolderSearch as FolderSearch,
  IconInfoCircle as Info,
  IconPlus as Plus,
  IconX as Close,
} from '@tabler/icons-react';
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
import { EmptyState } from './EmptyState';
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
  /** The name Suggest proposed, kept while the user edits it. */
  suggestedName: string;
};
type AppliedGroup = { index: number; result: CatalogOrganizeResult; undone: boolean };
type Phase = 'loading' | 'error' | 'review' | 'applying' | 'done' | 'undoing';
type DialogError = { action: 'load' | 'apply' | 'undo'; message: string; conflict?: boolean };

export function OrganizeSuggestionsDialog({
  workspaceId,
  onClose: onClosed,
  onCatalogChanged,
  onShowUnorganized,
}: {
  workspaceId: string;
  onClose: () => void;
  onCatalogChanged?: () => void;
  /** Shows the images with no tags or collections in the Library, to organize them by hand. */
  onShowUnorganized: (source: 'outputs' | 'references') => void;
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
        // Nothing to group among the images, but references wait: start on them without first
        // showing the empty output state.
        const switchToReferences = source === 'outputs' && next.total === 0 && next.references > 0;
        if (switchToReferences) {
          setGroups([]);
          setSource('references');
        } else {
          setGroups(
            next.groups.map((group) => ({
              ...group,
              included: true,
              tagDraft: '',
              suggestedName: group.collection,
            })),
          );
          setPhase('review');
        }
        setCollections(existing);
      },
      (cause: unknown) => {
        if (!cancelled) {
          setError({
            action: 'load',
            message: cause instanceof Error ? cause.message : t('library.suggestions.loadError'),
          });
          setPhase('error');
        }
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
  // The main action says what it makes: new collections, or groups when some only add to what exists.
  const existingNames = new Set(
    collections
      .filter((item) => item.kind === 'manual')
      .map((item) => item.name.trim().toLocaleLowerCase()),
  );
  const pendingNames = pending.map(({ group }) => group.collection.trim().toLocaleLowerCase());
  const createsOnly = pendingNames.every((name) => name && !existingNames.has(name));
  const applyLabel =
    createsOnly && pending.length > 0
      ? t('library.suggestions.create', { count: new Set(pendingNames).size })
      : t('library.suggestions.applyGroups', { count: pending.length });
  const usage = t(
    source === 'references' ? 'library.suggestions.usageReferences' : 'library.suggestions.usage',
  );
  const visual = source === 'references' ? suggestion?.visual : undefined;
  const notes: { text: string; hint?: string }[] = [];
  if (suggestion && suggestion.moreGroups > 0)
    notes.push({
      text: t('library.suggestions.moreGroups', { count: String(suggestion.moreGroups) }),
      hint: t('library.suggestions.moreGroupsHint'),
    });
  if (visual && visual.left > 0 && visual.state === 'off')
    notes.push({
      text: t('library.suggestions.visualOff'),
      hint: t('library.suggestions.visualOffHint'),
    });
  if (visual && visual.left > 0 && visual.state === 'indexing' && visual.pending > 0)
    notes.push({
      text: t('library.suggestions.visualPending', { count: String(visual.pending) }),
      hint: t('library.suggestions.visualPendingHint'),
    });
  if (suggestion && suggestion.total > suggestion.scanned)
    notes.push({
      text: t('library.suggestions.coverage', {
        scanned: String(suggestion.scanned),
        total: String(suggestion.total),
      }),
    });
  const finished = phase === 'done' || phase === 'undoing';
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
        className="suggest-dialog max-w-2xl gap-0 p-0 sm:max-w-2xl"
      >
        <header className="suggest-header">
          <span className="suggest-header-icon" aria-hidden="true">
            <FolderPlus width={18} height={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h2>
              {t('library.suggestions.title')}
              <span
                className="es-info"
                role="img"
                tabIndex={0}
                aria-label={usage}
                data-tooltip={usage}
              >
                <Info aria-hidden="true" />
              </span>
            </h2>
            <p>
              {t(
                source === 'references'
                  ? 'library.suggestions.introReferences'
                  : 'library.suggestions.intro',
              )}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={t('library.suggestions.close')}
            disabled={busy}
            onClick={close}
          >
            <Close width={16} height={16} aria-hidden="true" />
          </Button>
        </header>
        {hasReferences && (
          <div role="group" aria-label={t('library.suggestions.source')} className="suggest-source">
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
                  >
                    {t(`library.suggestions.${option}`)}
                  </Button>
                </Tooltip>
              );
            })}
          </div>
        )}
        <div className="suggest-body">
          {phase === 'loading' && !error && (
            <div
              role="status"
              aria-label={t('library.suggestions.finding')}
              className="suggest-groups"
            >
              {[0, 1, 2].map((item) => (
                <div key={item} className="suggest-card" aria-hidden="true">
                  <Skeleton shape="text" width={18} height={18} />
                  <div className="suggest-card-content">
                    <Skeleton width="52%" height={18} />
                    <div className="suggest-pictures">
                      {[0, 1, 2, 3].map((picture) => (
                        <Skeleton key={picture} className="suggest-picture" />
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <OrganizeSuggestionsStatusBanners
            error={error}
            onRetryLoad={() => setRevision((value) => value + 1)}
            emptySuggestions={phase === 'review' && Boolean(suggestion && !groups.length)}
            onShowUnorganized={() => {
              onShowUnorganized(source);
              close();
            }}
            uncertainGroup={uncertainGroup}
            appliedCount={applied.length}
            finished={finished}
            undoStarted={undoStarted}
            hasUndoable={undoable.length > 0}
            collectionCount={collectionCount}
            organizedCount={organizedIds.size}
            skippedCount={skippedCount}
          />
          {(phase === 'review' || phase === 'applying') && groups.length > 0 && (
            <div className="suggest-groups">
              {groups.map((group, index) => (
                <OrganizeSuggestionGroupCard
                  key={`${group.suggestedName}-${group.imageIds.join(',')}`}
                  group={group}
                  index={index}
                  busy={busy}
                  saved={completed.has(index)}
                  uncertain={Boolean(uncertainGroup)}
                  isUncertainGroup={uncertainGroup?.index === index}
                  existing={existingNames.has(group.collection.trim().toLocaleLowerCase())}
                  onUpdate={updateGroup}
                />
              ))}
            </div>
          )}
          {notes.length > 0 && !finished && (
            <ul className="suggest-notes">
              {notes.map((note) => (
                <li key={note.text}>
                  {note.text}
                  {note.hint ? (
                    <span
                      className="es-info"
                      role="img"
                      tabIndex={0}
                      aria-label={note.hint}
                      data-tooltip={note.hint}
                    >
                      <Info aria-hidden="true" />
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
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
          applyLabel={applyLabel}
          note={
            suggestion && groups.length > 0 && !undoStarted && !uncertainGroup && !finished
              ? t('library.suggestions.remaining', { count: String(remaining) })
              : null
          }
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
  onShowUnorganized,
  uncertainGroup,
  appliedCount,
  finished,
  undoStarted,
  hasUndoable,
  collectionCount,
  organizedCount,
  skippedCount,
}: {
  error: DialogError | null;
  onRetryLoad: () => void;
  emptySuggestions: boolean;
  onShowUnorganized: () => void;
  uncertainGroup: { index: number; name: string } | null;
  appliedCount: number;
  finished: boolean;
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

  const summary =
    appliedCount > 0 ? (
      <>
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
      </>
    ) : null;
  const skipped =
    skippedCount > 0 ? t('library.suggestions.skipped', { count: String(skippedCount) }) : null;

  return (
    <>
      {error?.action === 'load' ? (
        <EmptyState
          size="compact"
          tone="error"
          role="alert"
          icon={<Alert />}
          title={t('library.suggestions.loadError')}
          detail={error.message === t('library.suggestions.loadError') ? undefined : error.message}
          actions={[
            {
              label: t('library.suggestions.retry'),
              variant: 'secondary',
              onClick: onRetryLoad,
            },
          ]}
        />
      ) : error ? (
        <div role="alert" className="suggest-banner" data-tone="danger">
          <Alert width={16} height={16} aria-hidden="true" />
          <div>
            <p>{error.message}</p>
            {error.conflict && <p>{t('library.suggestions.conflictHint')}</p>}
          </div>
        </div>
      ) : null}
      {emptySuggestions && (
        <EmptyState
          size="compact"
          backdrop={false}
          icon={<FolderSearch />}
          title={t('library.suggestions.none')}
          actions={[
            {
              label: t('library.suggestions.showUnorganized'),
              tooltip: t('library.suggestions.showUnorganizedTip'),
              variant: 'secondary',
              onClick: onShowUnorganized,
            },
          ]}
        />
      )}
      {uncertainGroup && (
        <div role="status" className="suggest-banner" data-tone="warning">
          <Alert width={16} height={16} aria-hidden="true" />
          <div>
            <p>{t('library.suggestions.unknownGroup', { name: uncertainGroup.name })}</p>
            <p>{t('library.suggestions.unknownHint')}</p>
          </div>
        </div>
      )}
      {summary && finished && !error && !uncertainGroup ? (
        <EmptyState
          size="compact"
          backdrop={false}
          role="status"
          icon={<Check />}
          title={summary}
          detail={skipped}
        />
      ) : summary ? (
        <div role="status" className="suggest-banner">
          <Check width={16} height={16} aria-hidden="true" />
          <div>
            <p>{summary}</p>
            {skipped && <p>{skipped}</p>}
          </div>
        </div>
      ) : null}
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
  existing,
  onUpdate,
}: {
  group: ReviewGroup;
  index: number;
  busy: boolean;
  saved: boolean;
  uncertain: boolean;
  isUncertainGroup: boolean;
  /** A manual collection already has this name, so the images join it. */
  existing: boolean;
  onUpdate: (index: number, patch: Partial<ReviewGroup>) => void;
}) {
  const { t } = useT();
  const [tagging, setTagging] = useState(false);
  const number = String(index + 1);
  const more = group.imageIds.length - group.previewUrls.length;
  // Most groups are named after what they share, so the reason shows only when it adds something.
  const named =
    group.detail?.trim().toLocaleLowerCase() === group.suggestedName.trim().toLocaleLowerCase();
  const reason = group.kind
    ? named && group.kind !== 'visual'
      ? null
      : t(`library.suggestions.kind.${group.kind}`, { detail: group.detail })
    : group.reason;

  return (
    <fieldset
      disabled={busy || saved || uncertain}
      className="suggest-card"
      data-included={group.included}
    >
      <legend className="sr-only">{t('library.suggestions.group', { number })}</legend>
      <Checkbox
        aria-label={t('library.suggestions.include', { number })}
        checked={group.included}
        onCheckedChange={(nextChecked) => onUpdate(index, { included: nextChecked })}
      />
      <div className="suggest-card-content">
        <div className="suggest-card-head">
          <Input
            aria-label={t('library.suggestions.collectionName', { number })}
            value={group.collection}
            maxLength={80}
            placeholder={t('library.suggestions.collectionPlaceholder')}
            onChange={(event) => onUpdate(index, { collection: event.target.value })}
            className="suggest-name"
          />
          {isUncertainGroup ? (
            <span className="suggest-count" data-tone="warning">
              <Alert width={14} height={14} aria-hidden="true" />
              {t('library.suggestions.unknown')}
            </span>
          ) : saved ? (
            <span className="suggest-count" data-tone="done">
              <Check width={14} height={14} aria-hidden="true" />
              {t('library.suggestions.applied')}
            </span>
          ) : (
            <span className="suggest-count">
              {t('library.suggestions.imageCount', { count: group.imageIds.length })}
            </span>
          )}
        </div>
        {!saved && (reason || existing) ? (
          <p className="suggest-reason">
            {[reason, existing ? t('library.suggestions.existing') : null]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ) : null}
        <div className="suggest-card-row">
          {group.previewUrls.length > 0 ? (
            <div className="suggest-pictures">
              {group.previewUrls.map((url, preview) => (
                <img
                  key={`${url}-${preview}`}
                  src={toStudioAssetUrl(url)}
                  alt={t('library.suggestions.preview', { number, preview: String(preview + 1) })}
                  className="suggest-picture"
                />
              ))}
              {more > 0 ? <span className="suggest-picture is-more">+{more}</span> : null}
            </div>
          ) : null}
          <div className="suggest-tags">
            {group.tags.map((tag) => (
              <Button
                variant="ghost"
                size="sm"
                key={tag}
                type="button"
                aria-label={t('library.suggestions.removeTag', { tag, number })}
                onClick={() =>
                  onUpdate(index, { tags: group.tags.filter((value) => value !== tag) })
                }
                className="suggest-tag"
              >
                #{tag}
                <Close width={12} height={12} aria-hidden="true" />
              </Button>
            ))}
            {tagging || group.tagDraft ? (
              <Input
                autoFocus={tagging}
                aria-label={t('library.suggestions.addTags', { number })}
                value={group.tagDraft}
                onChange={(event) => onUpdate(index, { tagDraft: event.target.value })}
                onBlur={() => setTagging(false)}
                placeholder={t('library.suggestions.tagPlaceholder')}
                className="suggest-tag-input"
              />
            ) : saved ? null : (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-label={t('library.suggestions.addTags', { number })}
                onClick={() => setTagging(true)}
                className="suggest-tag is-add"
              >
                <Plus width={14} height={14} aria-hidden="true" />
                {t('library.suggestions.tags')}
              </Button>
            )}
          </div>
        </div>
      </div>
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
  applyLabel,
  note,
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
  applyLabel: string;
  note: string | null;
  hasUncertainGroup: boolean;
  onUndo: () => void;
  onApply: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  // Nothing to finish yet: the groups are loading or did not load.
  const unready = phase === 'loading' || phase === 'error';
  return (
    <footer className="suggest-footer">
      <p>{note}</p>
      {hasUndoable && (
        <Button variant="secondary" type="button" disabled={busy} onClick={onUndo}>
          {phase === 'undoing'
            ? t('library.suggestions.undoing')
            : error?.action === 'undo'
              ? t('library.suggestions.retryUndo')
              : t('library.suggestions.undo')}
        </Button>
      )}
      <Button
        variant={canApply || unready ? 'ghost' : 'default'}
        type="button"
        disabled={busy}
        onClick={onClose}
      >
        {hasUncertainGroup
          ? t('library.suggestions.closeToReview')
          : unready || (canApply && !hasUndoable)
            ? t('confirm.cancel')
            : t('library.suggestions.done')}
      </Button>
      {canApply && (
        <Button type="button" disabled={busy || !hasPending} onClick={onApply}>
          {phase === 'applying'
            ? t('library.suggestions.applying')
            : error?.action === 'apply'
              ? t('library.suggestions.retryApply')
              : applyLabel}
        </Button>
      )}
    </footer>
  );
}
