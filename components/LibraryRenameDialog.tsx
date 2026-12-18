import React, { useEffect, useMemo, useRef, useState } from 'react';
import { IconCursorText, IconSparkles as Sparkles } from '@tabler/icons-react';
import {
  CATALOG_RENAME_TOKENS,
  DEFAULT_CATALOG_RENAME_TEMPLATE,
  MAX_CATALOG_NAME_SUGGESTIONS,
  MAX_CATALOG_RENAME_IMAGES,
  type CatalogRenameCase,
  type CatalogRenameInput,
  type CatalogRenamePreview,
  type CatalogRenameSeparator,
  type CatalogRenameTemplate,
} from '../packages/shared/src';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import { useToastUi } from '../contexts/GlobalContext';
import { formatNumber, useT, type TranslationKey } from '../lib/i18n';
import { useCodeExtensions } from '../lib/codeExtensionState';
import {
  previewCatalogRename,
  renameCatalogImages,
  suggestCatalogImageNames,
  undoCatalogRename,
} from '../services/studio-api/catalog';
import { StudioApiError } from '../services/studio-api/http';

/** Names are typed one by one only for a selection this small; a template covers more. */
const MAX_NAMED_IMAGES = 200;

type Mode = 'template' | 'names';

const stemOf = (fileName: string) => fileName.replace(/\.[^.]+$/, '');

/** Identity of the exact plan input; object identity alone changes on every render. */
function renameInputKey(input: CatalogRenameInput) {
  return JSON.stringify({
    imageIds: input.imageIds,
    template: input.template
      ? [
          input.template.pattern,
          input.template.case,
          input.template.separator,
          input.template.counterStart,
          input.template.counterPad,
        ]
      : null,
    names: input.names
      ? Object.fromEntries(
          Object.entries(input.names).sort(([first], [second]) => first.localeCompare(second)),
        )
      : null,
  });
}

function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
  tooltip,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  tooltip?: string;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      data-tooltip={tooltip}
      size="sm"
      required
      value={[value]}
      onValueChange={(next: string[]) => {
        if (next[0]) onChange(next[0] as T);
      }}
    >
      {options.map((option) => (
        <Toggle
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className="h-7 min-w-0 px-2 text-xs"
        >
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

/**
 * Renames Library images, file name and title, from a metadata template or from names typed or
 * proposed by a local model. Every change previews first; one Undo puts names and titles back.
 */
export default function LibraryRenameDialog({
  imageIds,
  onClose: onClosed,
}: {
  imageIds: string[];
  onClose: () => void;
}) {
  const { t } = useT();
  const { addToast } = useToastUi();
  const [open, setOpen] = useState(true);
  const suggestRun = useRef(0);
  const close = () => {
    suggestRun.current += 1;
    setOpen(false);
  };
  const tooMany = imageIds.length > MAX_CATALOG_RENAME_IMAGES;
  const canName = imageIds.length <= MAX_NAMED_IMAGES;
  const [mode, setMode] = useState<Mode>(imageIds.length === 1 ? 'names' : 'template');
  const [template, setTemplate] = useState<CatalogRenameTemplate>(DEFAULT_CATALOG_RENAME_TEMPLATE);
  const [names, setNames] = useState<Record<string, string> | null>(null);
  const [previewState, setPreviewState] = useState<{
    key: string;
    preview: CatalogRenamePreview;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [suggesting, setSuggesting] = useState<{ done: number; total: number } | null>(null);
  const patternRef = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    // Strict Mode runs this twice; the second run marks the dialog open again.
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const namer = useCodeExtensions().find(
    (extension) => extension.state === 'enabled' && extension.imageNames,
  );

  // Current names seed the Names list: the title, else the file name without its extension.
  useEffect(() => {
    if (tooMany || !canName) return;
    const controller = new AbortController();
    previewCatalogRename(
      { imageIds, template: { ...DEFAULT_CATALOG_RENAME_TEMPLATE, pattern: '{name}' } },
      controller.signal,
    ).then(
      (result) =>
        setNames(
          Object.fromEntries(
            result.rows
              .filter((row) => row.from)
              .map((row) => [row.imageId, row.fromTitle ?? stemOf(row.from)]),
          ),
        ),
      () => undefined,
    );
    return () => controller.abort();
  }, [canName, imageIds, tooMany]);

  const input = useMemo<CatalogRenameInput | null>(() => {
    if (mode === 'template') return { imageIds, template };
    if (!names) return null;
    return {
      imageIds,
      names: Object.fromEntries(Object.entries(names).filter(([, name]) => name.trim().length > 0)),
    };
  }, [imageIds, mode, names, template]);
  const inputKey = useMemo(() => (input ? renameInputKey(input) : null), [input]);
  const preview = previewState?.preview ?? null;
  const previewStale = !inputKey || previewState?.key !== inputKey;

  useEffect(() => {
    if (!input || !inputKey || tooMany) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      previewCatalogRename(input, controller.signal).then(
        (result) => {
          setPreviewState({ key: inputKey, preview: result });
          setMessage(null);
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setPreviewState(null);
          setMessage(error instanceof Error ? error.message : t('library.rename.failed'));
        },
      );
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [input, inputKey, t, tooMany]);

  const insertToken = (token: string) => {
    const field = patternRef.current;
    const at = field?.selectionStart ?? template.pattern.length;
    const end = field?.selectionEnd ?? at;
    const pattern = `${template.pattern.slice(0, at)}{${token}}${template.pattern.slice(end)}`;
    setTemplate({ ...template, pattern });
    requestAnimationFrame(() => {
      const caret = at + token.length + 2;
      field?.focus();
      field?.setSelectionRange(caret, caret);
    });
  };

  const suggest = async () => {
    const ids = (preview?.rows ?? [])
      .filter((row) => row.status !== 'skipped' || row.reason === 'no_name')
      .map((row) => row.imageId);
    const run = ++suggestRun.current;
    const cancelled = () => !alive.current || suggestRun.current !== run;
    setSuggesting({ done: 0, total: ids.length });
    try {
      for (let start = 0; start < ids.length; start += MAX_CATALOG_NAME_SUGGESTIONS) {
        if (cancelled()) return;
        const chunk = ids.slice(start, start + MAX_CATALOG_NAME_SUGGESTIONS);
        // eslint-disable-next-line no-await-in-loop -- One local model; calls run one at a time.
        const result = await suggestCatalogImageNames(chunk);
        if (cancelled()) return;
        setNames((current) => ({ ...current, ...result.names }));
        setSuggesting({ done: Math.min(start + chunk.length, ids.length), total: ids.length });
      }
    } catch (error) {
      if (!cancelled())
        addToast(
          error instanceof Error ? error.message : t('library.rename.suggestFailed'),
          'error',
        );
    } finally {
      if (!cancelled()) setSuggesting(null);
    }
  };

  const apply = async () => {
    if (!input || !inputKey || !preview || previewStale) return;
    const appliedInput = input;
    const appliedInputKey = inputKey;
    setApplying(true);
    try {
      const result = await renameCatalogImages(appliedInput, preview.planToken);
      if (result.failed.length)
        addToast(
          t('library.rename.partial', {
            renamed: formatNumber(result.renamedCount),
            failed: formatNumber(result.failed.length),
          }),
          'error',
        );
      const { operationId } = result;
      if (result.renamedCount)
        addToast(
          t('library.rename.done', { count: result.renamedCount }),
          'success',
          8000,
          operationId
            ? {
                label: t('library.rename.undo'),
                run: () =>
                  undoCatalogRename(operationId).then(
                    () => addToast(t('library.rename.undone'), 'info'),
                    () => addToast(t('library.rename.undoFailed'), 'error'),
                  ),
              }
            : undefined,
        );
      close();
    } catch (error) {
      if (error instanceof StudioApiError && error.code === 'plan_stale') {
        const nextPreview = error.payload?.preview as CatalogRenamePreview | undefined;
        setPreviewState(nextPreview ? { key: appliedInputKey, preview: nextPreview } : null);
        setMessage(t('library.rename.stale'));
      } else setMessage(error instanceof Error ? error.message : t('library.rename.failed'));
      setApplying(false);
    }
  };

  const rows = preview?.rows ?? [];
  const tokenUsed = (token: string) => template.pattern.includes(`{${token}}`);
  const reason = (key: string) => t(`library.rename.reason.${key}` as TranslationKey);
  const busy = applying || suggesting !== null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !applying) close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-label={t('library.rename.heading', { count: imageIds.length })}
        onClick={(event) => event.stopPropagation()}
        className="library-rename max-w-2xl gap-0 p-5 sm:max-w-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            className="flex items-center gap-2 text-sm font-semibold"
            data-tooltip={t('library.rename.headingTooltip')}
          >
            <IconCursorText aria-hidden="true" className="size-5" />
            {t('library.rename.heading', { count: imageIds.length })}
          </h2>
          <Segments<Mode>
            label={t('library.rename.mode')}
            tooltip={t('library.rename.modeTooltip')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'template', label: t('library.rename.mode.template') },
              { value: 'names', label: t('library.rename.mode.names'), disabled: !canName },
            ]}
          />
        </div>

        {tooMany ? (
          <p className="mt-4 text-xs">
            {t('library.rename.tooMany', { max: formatNumber(MAX_CATALOG_RENAME_IMAGES) })}
          </p>
        ) : mode === 'template' ? (
          <div className="mt-4 flex flex-col gap-3">
            <Input
              ref={patternRef}
              aria-label={t('library.rename.pattern')}
              data-tooltip={t('library.rename.patternTooltip')}
              value={template.pattern}
              maxLength={300}
              spellCheck={false}
              onChange={(event) => setTemplate({ ...template, pattern: event.target.value })}
              className="font-mono text-xs"
            />
            <div
              className="library-rename-tokens"
              role="group"
              aria-label={t('library.rename.tokens')}
            >
              {CATALOG_RENAME_TOKENS.map((token) => (
                <button
                  key={token}
                  type="button"
                  className="library-rename-token"
                  data-slot="badge"
                  data-active={tokenUsed(token) || undefined}
                  data-tooltip={t(`library.rename.token.${token}` as TranslationKey)}
                  onClick={() => insertToken(token)}
                >
                  {`{${token}}`}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Segments<CatalogRenameCase>
                label={t('library.rename.case')}
                tooltip={t('library.rename.case')}
                value={template.case}
                onChange={(value) => setTemplate({ ...template, case: value })}
                options={[
                  { value: 'keep', label: t('library.rename.case.keep') },
                  { value: 'lower', label: t('library.rename.case.lower') },
                  { value: 'title', label: t('library.rename.case.title') },
                ]}
              />
              <Segments<CatalogRenameSeparator>
                label={t('library.rename.separator')}
                tooltip={t('library.rename.separatorTooltip')}
                value={template.separator}
                onChange={(value) => setTemplate({ ...template, separator: value })}
                options={[
                  { value: '-', label: '-' },
                  { value: '_', label: '_' },
                  { value: ' ', label: t('library.rename.separator.space') },
                ]}
              />
            </div>
            {tokenUsed('counter') ? (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Field
                  orientation="horizontal"
                  className="w-auto gap-2"
                  data-tooltip={t('library.rename.counterStart')}
                >
                  <FieldLabel className="text-xs text-muted-foreground">
                    {t('library.rename.counterStartShort')}
                  </FieldLabel>
                  <NumberField
                    size="sm"
                    min={0}
                    value={template.counterStart}
                    onValueChange={(value: number) =>
                      setTemplate({
                        ...template,
                        counterStart: Math.max(0, Math.floor(value) || 0),
                      })
                    }
                    className="w-32"
                  />
                </Field>
                <Field
                  orientation="horizontal"
                  className="w-auto gap-2"
                  data-tooltip={t('library.rename.counterPad')}
                >
                  <FieldLabel className="text-xs text-muted-foreground">
                    {t('library.rename.counterPadShort')}
                  </FieldLabel>
                  <NumberField
                    size="sm"
                    min={1}
                    max={6}
                    value={template.counterPad}
                    onValueChange={(value: number) =>
                      setTemplate({
                        ...template,
                        counterPad: Math.min(6, Math.max(1, Math.floor(value) || 1)),
                      })
                    }
                    className="w-28"
                  />
                </Field>
              </div>
            ) : null}
          </div>
        ) : namer ? (
          <div className="mt-4 flex justify-end">
            <Button
              variant="secondary"
              type="button"
              disabled={busy || !preview || previewStale}
              data-tooltip={t('library.rename.suggestTooltip', { name: namer.title })}
              onClick={() => void suggest()}
              className="rounded px-3 py-1.5 text-xs"
            >
              <Sparkles width={14} height={14} />
              {suggesting
                ? t('library.rename.suggesting', {
                    done: formatNumber(suggesting.done),
                    total: formatNumber(suggesting.total),
                  })
                : t('library.rename.suggest')}
            </Button>
          </div>
        ) : null}

        {!tooMany ? (
          <ol className="library-rename-rows custom-scrollbar mt-4" aria-live="polite">
            {rows.map((row) => (
              <li key={row.imageId} data-status={row.status}>
                <span className="library-rename-from" data-tooltip={row.from}>
                  {row.from || row.imageId}
                </span>
                {mode === 'names' && names ? (
                  <Input
                    aria-label={t('library.rename.nameFor', { file: row.from })}
                    value={names[row.imageId] ?? ''}
                    maxLength={200}
                    disabled={row.status === 'skipped' && row.reason !== 'no_name'}
                    onChange={(event) => setNames({ ...names, [row.imageId]: event.target.value })}
                    className="text-xs"
                  />
                ) : null}
                <span className="library-rename-to" data-tooltip={row.to ?? undefined}>
                  {row.status === 'skipped'
                    ? reason(row.reason ?? 'no_name')
                    : row.status === 'unchanged'
                      ? t('library.rename.unchanged')
                      : `→ ${row.to}`}
                </span>
              </li>
            ))}
          </ol>
        ) : null}

        {message ? (
          <p role="alert" className="mt-3 text-xs text-[color:var(--wb-danger,#c2410c)]">
            {message}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p
            className="text-xs text-[color:var(--wb-muted)]"
            data-tooltip={
              preview?.suffixedCount
                ? t('library.rename.suffixed', { count: preview.suffixedCount })
                : undefined
            }
          >
            {preview
              ? t('library.rename.summary', {
                  rename: formatNumber(preview.renameCount),
                  unchanged: formatNumber(preview.unchangedCount),
                  skipped: formatNumber(preview.skippedCount),
                })
              : tooMany
                ? ''
                : t('library.rename.loading')}
          </p>
          <div className="ml-auto flex gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={close}
              disabled={applying}
              className="rounded border border-[color:var(--wb-line)] px-3 py-2 text-xs"
            >
              {t('library.rename.cancel')}
            </Button>
            <Button
              variant="default"
              type="button"
              onClick={() => void apply()}
              disabled={busy || !preview?.renameCount || previewStale}
              className="rounded px-3 py-2 text-xs font-semibold"
            >
              {applying
                ? t('library.rename.renaming')
                : t('library.rename.submit', { count: preview?.renameCount || 1 })}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
