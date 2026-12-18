import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { tagChipProps } from '../lib/tagColor';

const WildcardTagSuggestions = React.lazy(() => import('./WildcardTagSuggestions'));

export function ImageTagsEditor({
  images,
  onSaved,
  workspaceId = 'default',
}: {
  images: GeneratedImage[];
  onSaved?: () => void;
  workspaceId?: string;
}) {
  const { t } = useT();
  const { tags: definitions } = useCatalogOrganization(workspaceId);
  const inputId = useId();
  const [imageTags, setImageTags] = useState(() =>
    images.map((image) => ({ id: image.id, tags: image.tags ?? [] })),
  );
  const [input, setInput] = useState('');
  const [suggesting, setSuggesting] = useState(false);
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
    <section aria-label={t('library.picker.imageTags')} className="space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[color:var(--wb-muted)]">{t('library.picker.tags')}</h3>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={suggesting}
          onClick={() => setSuggesting(!suggesting)}
        >
          {t('library.picker.fromList')}
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[...tagCounts].map(([tag, count]) => (
          <span
            key={tag}
            {...tagChipProps(tagColors.get(tag))}
            className="inline-flex max-w-full items-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-2 py-1"
          >
            <span className="break-all">{tag.includes(' ') ? tag : `#${tag}`}</span>
            {imageTags.length > 1 && (
              <span className={tagColors.get(tag) ? undefined : 'text-[color:var(--wb-muted)]'}>
                {count}/{imageTags.length}
              </span>
            )}
            {count < imageTags.length && (
              <Button
                variant="secondary"
                type="button"
                aria-label={t('library.picker.addTagToAll', { tag })}
                data-tooltip={t('library.picker.addTagToAll', { tag })}
                disabled={saving}
                onClick={() => void save({ addTags: [tag] })}
                className=" rounded px-1"
              >
                +
              </Button>
            )}
            <Button
              variant="secondary"
              type="button"
              aria-label={t('library.picker.removeTag', { tag })}
              data-tooltip={t('library.picker.removeTag', { tag })}
              disabled={saving}
              onClick={() => void save({ removeTags: [tag] })}
              className=" rounded px-1"
            >
              ×
            </Button>
          </span>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          try {
            const added = parseImageHashtags(input);
            if (added.length) void save({ addTags: added }, true);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : t('library.picker.invalidHashtags'));
          }
        }}
        className="flex flex-wrap gap-2"
      >
        <label htmlFor={inputId} className="sr-only">
          {t('library.picker.addHashtags')}
        </label>
        <Input
          id={inputId}
          value={input}
          onChange={(event) => editDraft(event.target.value)}
          disabled={saving}
          placeholder={t('library.picker.hashtagPlaceholder')}
          aria-invalid={!!error}
          aria-describedby={error ? `${inputId}-error` : undefined}
          maxLength={2200}
          className="studio-well min-h-(--control-height-lg) min-w-0 flex-1 px-2 py-1"
        />
        <Button
          variant="secondary"
          type="submit"
          disabled={saving || !input.trim()}
          size="lg"
          className="px-3 text-sm"
        >
          {saving ? t('library.picker.saving') : t('library.picker.addTags')}
        </Button>
      </form>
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
        <p id={`${inputId}-error`} role="alert" className="text-[color:var(--wb-danger)]">
          {error} {t('library.picker.inputKept')}
        </p>
      )}
      {!error && saved && (
        <p role="status" className="text-[color:var(--wb-muted)]">
          {t('library.picker.tagsSaved')}
        </p>
      )}
    </section>
  );
}
