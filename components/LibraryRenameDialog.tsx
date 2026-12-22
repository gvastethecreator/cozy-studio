import React, { useEffect, useMemo, useRef, useState } from 'react';
import { IconSparkles as Sparkles } from '@tabler/icons-react';
import {
  CATALOG_RENAME_TOKENS,
  DEFAULT_CATALOG_RENAME_TEMPLATE,
  MAX_CATALOG_NAME_SUGGESTIONS,
  MAX_CATALOG_RENAME_IMAGES,
  type CatalogRenameCase,
  type CatalogRenameInput,
  type CatalogRenamePreview,
  type CatalogRenameResult,
  type CatalogRenameRow,
  type CatalogRenameSeparator,
  type CatalogRenameTemplate,
} from '../packages/shared/src';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { TaskDialog, useTaskDialog } from '@/components/ui/task-dialog';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import { useToastUi } from '../contexts/GlobalContext';
import { formatNumber, useT, type TranslationKey } from '../lib/i18n';
import { useCodeExtensions } from '../lib/codeExtensionState';
import { materializeCatalogEntryImage } from '../lib/studioCatalogImageAdapter';
import {
  getCatalogImageDetail,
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

/** Says how the rename went, with one Undo for names and titles. */
function useRenameToast() {
  const { t } = useT();
  const { addToast } = useToastUi();
  return (result: CatalogRenameResult) => {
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
  };
}

function useImageNamer() {
  return useCodeExtensions().find(
    (extension) => extension.state === 'enabled' && extension.imageNames,
  );
}

const CURRENT_NAME = { ...DEFAULT_CATALOG_RENAME_TEMPLATE, pattern: '{name}' };

/**
 * Renames Library images, file name and title, and one Undo puts both back. One image is a field
 * and Enter. Several take a pattern or a list of names, and every change previews first.
 */
export default function LibraryRenameDialog(props: { imageIds: string[]; onClose: () => void }) {
  return props.imageIds.length === 1 ? (
    <RenameOne imageId={props.imageIds[0]} onClose={props.onClose} />
  ) : (
    <RenameMany {...props} />
  );
}

function RenameOne({ imageId, onClose }: { imageId: string; onClose: () => void }) {
  const { t } = useT();
  const dialog = useTaskDialog(onClose);
  const showResult = useRenameToast();
  const namer = useImageNamer();
  const inputRef = useRef<HTMLInputElement>(null);
  const [thumbnail, setThumbnail] = useState<string>();
  const [current, setCurrent] = useState<CatalogRenameRow | null>(null);
  const [name, setName] = useState('');
  const [check, setCheck] = useState<{ name: string; row: CatalogRenameRow } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [work, setWork] = useState<'renaming' | 'suggesting' | null>(null);
  const reason = (row: CatalogRenameRow) =>
    t(`library.rename.reason.${row.reason ?? 'no_name'}` as TranslationKey);
  const failure = (error: unknown) =>
    setMessage(error instanceof Error ? error.message : t('library.rename.failed'));
  const extension = current?.from.match(/\.[^.]+$/)?.[0] ?? '';
  const typed = name.trim();
  // The image itself cannot take a new name, whatever is typed.
  const locked = current?.status === 'skipped' && current.reason !== 'no_name';

  useEffect(() => {
    const controller = new AbortController();
    previewCatalogRename({ imageIds: [imageId], template: CURRENT_NAME }, controller.signal).then(
      ({ rows: [row] }) => {
        setCurrent(row);
        setName(row.fromTitle ?? stemOf(row.from));
        requestAnimationFrame(() => inputRef.current?.select());
      },
      (error: unknown) => {
        if (!controller.signal.aborted) failure(error);
      },
    );
    getCatalogImageDetail(imageId).then(
      (image) => {
        if (!controller.signal.aborted) setThumbnail(materializeCatalogEntryImage(image).thumbnail);
      },
      () => undefined,
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Reads the image once.
  }, [imageId]);

  // Studio may have to change a name (a taken one, a forbidden character): say it before the click.
  useEffect(() => {
    if (!current || !typed) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      previewCatalogRename(
        { imageIds: [imageId], names: { [imageId]: typed } },
        controller.signal,
      ).then(
        ({ rows: [row] }) => setCheck({ name: typed, row }),
        () => undefined,
      );
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [current, imageId, typed]);
  const checked = check?.name === typed ? check.row : null;

  const rename = async () => {
    if (work || !current || locked || !typed) return;
    setWork('renaming');
    setMessage(null);
    try {
      const input = { imageIds: [imageId], names: { [imageId]: typed } };
      const plan = await previewCatalogRename(input);
      const [row] = plan.rows;
      if (row.status === 'skipped') {
        setMessage(reason(row));
        setWork(null);
        return;
      }
      if (plan.renameCount) showResult(await renameCatalogImages(input, plan.planToken));
      dialog.close();
    } catch (error) {
      failure(error);
      setWork(null);
    }
  };

  const suggest = async () => {
    setWork('suggesting');
    setMessage(null);
    try {
      const suggested = (await suggestCatalogImageNames([imageId])).names[imageId];
      if (suggested) setName(suggested);
      requestAnimationFrame(() => inputRef.current?.select());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('library.rename.suggestFailed'));
    } finally {
      setWork(null);
    }
  };

  const problem = message ?? (locked ? reason(current) : null);
  const changed = checked?.status === 'rename' && checked.to !== `${typed}${extension}`;
  return (
    <TaskDialog
      dialog={dialog}
      title={t('library.rename.heading', { count: 1 })}
      tooltip={t('library.rename.headingTooltip')}
      busy={work === 'renaming'}
      initialFocus="input"
      onSubmit={() => void rename()}
      start={
        namer ? (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            className="-ml-2"
            disabled={work !== null || locked || !current}
            data-tooltip={t('library.rename.suggestTooltip', { name: namer.title })}
            onClick={() => void suggest()}
          >
            <Sparkles aria-hidden="true" />
            {t(
              work === 'suggesting' ? 'library.rename.suggestingOne' : 'library.rename.suggestOne',
            )}
          </Button>
        ) : null
      }
      action={{
        label: t('library.rename.submit', { count: 1 }),
        disabled: !current || locked || !typed || work === 'suggesting',
        status: work === 'renaming' ? 'pending' : undefined,
        pendingLabel: t('library.rename.renaming'),
      }}
    >
      <div className="flex items-start gap-3">
        <span className="size-14 shrink-0 overflow-hidden rounded-[var(--wb-radius)] bg-[color:var(--wb-well)]">
          {thumbnail ? <img src={thumbnail} alt="" className="size-full object-cover" /> : null}
        </span>
        <div className="grid min-w-0 flex-1 gap-1.5 pt-2">
          <div className="relative">
            <Input
              ref={inputRef}
              aria-label={t('library.rename.newName')}
              aria-describedby="library-rename-note"
              value={name}
              maxLength={200}
              readOnly={!current || locked || work !== null}
              onChange={(event) => {
                setName(event.target.value);
                setMessage(null);
              }}
              style={{ paddingRight: `calc(${extension.length}ch + 1.25rem)` }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-[color:var(--wb-muted)]"
            >
              {extension}
            </span>
          </div>
          <p
            id="library-rename-note"
            role={problem ? 'alert' : 'status'}
            className={
              problem
                ? 'text-xs [overflow-wrap:anywhere] text-[color:var(--wb-danger)]'
                : 'text-xs [overflow-wrap:anywhere] text-[color:var(--wb-muted)] empty:hidden'
            }
          >
            {problem ?? (changed ? t('library.rename.savedAs', { file: checked.to ?? '' }) : null)}
          </p>
        </div>
      </div>
    </TaskDialog>
  );
}

function RenameMany({ imageIds, onClose }: { imageIds: string[]; onClose: () => void }) {
  const { t } = useT();
  const { addToast } = useToastUi();
  const showResult = useRenameToast();
  const namer = useImageNamer();
  const dialog = useTaskDialog(onClose);
  const suggestRun = useRef(0);
  const close = () => {
    suggestRun.current += 1;
    dialog.close();
  };
  const tooMany = imageIds.length > MAX_CATALOG_RENAME_IMAGES;
  const canName = imageIds.length <= MAX_NAMED_IMAGES;
  const [mode, setMode] = useState<Mode>('template');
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

  // Current names seed the Names list: the title, else the file name without its extension.
  useEffect(() => {
    if (tooMany || !canName) return;
    const controller = new AbortController();
    previewCatalogRename({ imageIds, template: CURRENT_NAME }, controller.signal).then(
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
      showResult(await renameCatalogImages(appliedInput, preview.planToken));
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
    <TaskDialog
      dialog={{ ...dialog, close }}
      title={t('library.rename.heading', { count: imageIds.length })}
      tooltip={t('library.rename.headingTooltip')}
      size="lg"
      busy={applying}
      initialFocus="input"
      aside={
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
      }
      start={
        <span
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
        </span>
      }
      action={{
        label: t('library.rename.submit', { count: preview?.renameCount || 1 }),
        onClick: () => void apply(),
        disabled: busy || !preview?.renameCount || previewStale,
        status: applying ? 'pending' : undefined,
        pendingLabel: t('library.rename.renaming'),
      }}
    >
      {tooMany ? (
        <p>{t('library.rename.tooMany', { max: formatNumber(MAX_CATALOG_RENAME_IMAGES) })}</p>
      ) : mode === 'template' ? (
        <div className="flex flex-col gap-3">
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
        <div className="flex justify-end">
          <Button
            variant="secondary"
            type="button"
            size="sm"
            disabled={busy || !preview || previewStale}
            data-tooltip={t('library.rename.suggestTooltip', { name: namer.title })}
            onClick={() => void suggest()}
          >
            <Sparkles aria-hidden="true" />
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
        <ol className="library-rename-rows custom-scrollbar" aria-live="polite">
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
    </TaskDialog>
  );
}
