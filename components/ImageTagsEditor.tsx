import {
  organizeAcrossWorkspacesWithUndo,
  organizeWithUndo,
} from '../hooks/useCatalogOrganization';
import React, { useEffect, useId, useRef, useState } from 'react';
import { parseImageHashtags, type CatalogTagChanges } from '../packages/shared/src/catalogTags';
import type { GeneratedImage } from '../types';
import { applyOrganizeResult, useCatalogOrganization } from '../hooks/useCatalogOrganization';
import { CATALOG_ORGANIZATION_CHANGED } from '../services/studio-api/catalog';
import type { CatalogOrganizeResult } from '../packages/shared/src';
import { useT } from '../lib/i18n';
import { isImportTag } from '../lib/sourceTags';
import { NewChipForm, OrganizeChip } from './OrganizeChips';

const WildcardTagSuggestions = React.lazy(() => import('./WildcardTagSuggestions'));

const MAX_OTHER_TAGS = 8;

export function ImageTagsEditor({
  images,
  onSaved,
  suggesting = false,
  workspaceId = 'default',
}: {
  images: GeneratedImage[];
  onSaved?: () => void;
  /** Shows the suggestions from a wildcard list. */
  suggesting?: boolean;
  workspaceId?: string;
}) {
  const { t } = useT();
  const { tags: definitions } = useCatalogOrganization(workspaceId);
  const inputId = useId();
  const [imageTags, setImageTags] = useState(() =>
    images.map((image) => ({ id: image.id, tags: image.tags ?? [] })),
  );
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const editDraft = (next: string) => {
    setInput(next);
    setError('');
    setSaved(false);
  };
  const savingRef = useRef(false);
  const confirmedRef = useRef(false);
  useEffect(() => {
    const onOrganized = (event: Event) => {
      const result = (event as CustomEvent<CatalogOrganizeResult | undefined>).detail;
      if (!result || result.workspaceId !== workspaceId) return;
      confirmedRef.current = true;
      setImageTags((current) =>
        current.map((image) => ({
          ...image,
          tags: applyOrganizeResult(image.id, image.tags, result),
        })),
      );
    };
    window.addEventListener(CATALOG_ORGANIZATION_CHANGED, onOrganized);
    return () => window.removeEventListener(CATALOG_ORGANIZATION_CHANGED, onOrganized);
  }, [workspaceId]);
  const tagsKey = JSON.stringify(images.map((image) => ({ id: image.id, tags: image.tags ?? [] })));
  useEffect(() => {
    // A delayed catalog refresh must not replace this editor's confirmed save.
    if (!confirmedRef.current) setImageTags(JSON.parse(tagsKey));
  }, [tagsKey]);
  const tagCounts = new Map<string, number>();
  const tagColors = new Map(definitions.map((tag) => [tag.name, tag.color ?? undefined]));
  for (const image of imageTags) {
    for (const tag of image.tags) {
      if (!isImportTag(tag, image.tags)) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  // The tags this workspace uses most, one click away.
  const others = definitions
    .filter((tag) => tag.imageCount && !tagCounts.has(tag.name) && !isImportTag(tag.name, []))
    .sort((a, b) => b.imageCount - a.imageCount)
    .slice(0, MAX_OTHER_TAGS)
    .map((tag): [string, number] => [tag.name, 0]);

  const save = async (changes: CatalogTagChanges, clearInput = false) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setError('');
    setSaved(false);
    try {
      setSaving(true);
      if (workspaceId === '@all') {
        const byWorkspace = new Map<string, string[]>();
        for (const image of images) {
          const wsId = image.workspaceId || 'default';
          const list = byWorkspace.get(wsId);
          if (list) list.push(image.id);
          else byWorkspace.set(wsId, [image.id]);
        }
        // All or nothing across workspaces, with one Undo for the whole change.
        const results = await organizeAcrossWorkspacesWithUndo(
          [...byWorkspace.entries()].map(([wsId, imageIds]) => ({ workspaceId: wsId, imageIds })),
          changes,
        );
        confirmedRef.current = true;
        setImageTags((current) =>
          current.map((item) => ({
            ...item,
            tags: results.reduce(
              (nextTags, res) => applyOrganizeResult(item.id, nextTags, res),
              item.tags,
            ),
          })),
        );
      } else {
        // All or nothing: a rejected call changes no image.
        const result = await organizeWithUndo({
          workspaceId,
          imageIds: imageTags.map((image) => image.id),
          ...changes,
        });
        confirmedRef.current = true;
        setImageTags((current) =>
          current.map((image) => ({
            ...image,
            tags: applyOrganizeResult(image.id, image.tags, result),
          })),
        );
      }
      onSaved?.();
      if (clearInput) setInput('');
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('library.picker.saveTagsError'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <section aria-label={t('library.picker.imageTags')} className="grid gap-2">
      <h3 className="text-xs text-[color:var(--wb-muted)]">{t('library.picker.tags')}</h3>
      <div className="flex flex-wrap gap-1.5">
        {[...tagCounts, ...others].map(([tag, held]) => {
          const removeLabel = t('library.picker.removeTag', { tag });
          const all = held === imageTags.length;
          return (
            <OrganizeChip
              key={tag}
              color={tagColors.get(tag)}
              name={tag.includes(' ') ? tag : `#${tag}`}
              held={held}
              total={imageTags.length}
              aria-label={
                all
                  ? removeLabel
                  : imageTags.length > 1
                    ? t('library.picker.addTagToAll', { tag })
                    : t('library.picker.addTag', { tag })
              }
              removeLabel={removeLabel}
              disabled={saving}
              onToggle={() => void save(all ? { removeTags: [tag] } : { addTags: [tag] })}
              onRemove={() => void save({ removeTags: [tag] })}
            />
          );
        })}
        <NewChipForm
          submitLabel={t('library.picker.addTags')}
          busy={saving}
          canSubmit={Boolean(input.trim())}
          onSubmit={() => {
            try {
              const added = parseImageHashtags(input);
              if (added.length) void save({ addTags: added }, true);
            } catch (cause) {
              setError(
                cause instanceof Error ? cause.message : t('library.picker.invalidHashtags'),
              );
            }
          }}
          aria-label={t('library.picker.addHashtags')}
          value={input}
          onChange={(event) => editDraft(event.target.value)}
          placeholder={t('library.picker.newTag')}
          aria-invalid={!!error}
          aria-describedby={error ? `${inputId}-error` : undefined}
          maxLength={2200}
        />
      </div>
      {suggesting && (
        <React.Suspense fallback={<p role="status">{t('library.picker.loading')}</p>}>
          <WildcardTagSuggestions
            disabled={saving}
            input={input}
            hasTag={(tag) => tagCounts.get(tag) === imageTags.length}
            onChange={editDraft}
          />
        </React.Suspense>
      )}
      {error && (
        <p id={`${inputId}-error`} role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error} {t('library.picker.inputKept')}
        </p>
      )}
      {!error && saved && (
        <p role="status" className="sr-only">
          {t('library.picker.tagsSaved')}
        </p>
      )}
    </section>
  );
}
