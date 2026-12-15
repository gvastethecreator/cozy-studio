'use client';

import * as React from 'react';

import { AppIcon, type AppIconName } from '@/components/theme/icon-library';
import { Button } from '@/components/ui/button';
import { SkeletonBoundary } from '@/components/ui/skeleton';
import { useControllableState } from '@/hooks/use-controllable-state';
import {
  dispatchAnimation,
  killEngineTweens,
  onNextFrame,
  useAnimationEngine,
  useEngineRuntimes,
  type AnimationEngine,
  type EngineRuntimes,
} from '@/lib/animation';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { t } from '../../lib/i18n';

/**
 * Instrument file upload: a recessed dropzone that lights with the signal while files hover over
 * it, and a raised list where each upload fills a signal meter. New rows rise in on the shared
 * spring and the meters ease to each new reading through the selected engine.
 */

/** Native picker part for callers that own their own dropzone, references and file lifecycle. */
export type FileUploadInputProps = Omit<React.ComponentProps<'input'>, 'type'>;

export function FileUploadInput({ className = 'sr-only', ...props }: FileUploadInputProps) {
  return <input {...props} type="file" data-slot="file-upload-input" className={className} />;
}

export interface FileUploadProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  'onChange' | 'defaultValue'
> {
  value?: File[];
  defaultValue?: File[];
  onValueChange?: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  maxFiles?: number;
  /** Max bytes per file. */
  maxSize?: number;
  disabled?: boolean;
  loading?: boolean;
  error?: React.ReactNode;
  emptyTitle?: React.ReactNode;
  emptyDescription?: React.ReactNode;
  /** The title while files hover over the dropzone. */
  dropTitle?: React.ReactNode;
  /** The line under the description; the file limits by default, `null` hides it. */
  hint?: React.ReactNode;
  dropzoneLabel?: string;
  onReject?: (reason: string, files: File[]) => void;
  /** Upload progress for a file, 0–100. A number below 100 shows a meter; 100 marks it done. */
  getFileProgress?: (file: File) => number | null | undefined;
  /** Uses the active global engine when omitted. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}

type FileKind = 'image' | 'document' | 'archive' | 'audio' | 'file';

// ponytail: the AppIcon set has no file glyphs yet; these are the closest shared icons.
const fileKindIcons: Record<FileKind, AppIconName> = {
  image: 'scan',
  document: 'book-open',
  archive: 'box',
  audio: 'radio',
  file: 'layers',
};

function extensionOf(name: string) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

function fileKindOf(file: File): FileKind {
  const ext = extensionOf(file.name);
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('audio/') || /\.(wav|aiff?|flac|mp3|ogg|m4a)$/.test(ext)) {
    return 'audio';
  }
  if (/\.(zip|rar|7z|tar|gz|tgz|bz2)$/.test(ext) || /zip|compressed|tar/.test(file.type)) {
    return 'archive';
  }
  if (
    file.type.startsWith('text/') ||
    /pdf|word|excel|sheet|presentation|document/.test(file.type) ||
    /\.(pdf|docx?|xlsx?|pptx?|key|pages|numbers|csv|txt|md|rtf)$/.test(ext)
  ) {
    return 'document';
  }
  return 'file';
}

function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  // One decimal, without a trailing ".0": 48.2 MB, 200 MB.
  if (size < 1024 * 1024) return `${Number((size / 1024).toFixed(1))} KB`;
  return `${Number((size / (1024 * 1024)).toFixed(1))} MB`;
}

function getFileKey(file: File) {
  return `${file.name}-${file.size}-${file.lastModified}-${file.type}`;
}

function acceptMatches(file: File, accept?: string) {
  if (!accept || accept.trim() === '' || accept === '*/*') return true;
  const tokens = accept.split(',').map((token) => token.trim().toLowerCase());
  return tokens.some((token) => {
    if (token.startsWith('.')) return extensionOf(file.name) === token;
    if (token.endsWith('/*')) return file.type.startsWith(`${token.slice(0, -2)}/`);
    return file.type === token;
  });
}

type RowMotion = { engine: AnimationEngine; runtimes: EngineRuntimes; still: boolean };

function FileRow({
  file,
  progress,
  enter: initialEnter,
  rowMotion,
  canInteract,
  onRemove,
}: {
  file: File;
  progress: number | null;
  /** True for rows added after the list mounted. */
  enter: boolean;
  rowMotion: RowMotion;
  canInteract: boolean;
  onRemove: () => void;
}) {
  const rowRef = React.useRef<HTMLLIElement>(null);
  const fillRef = React.useRef<HTMLSpanElement>(null);
  const meterReadyRef = React.useRef(false);
  const [entersOnMount] = React.useState(initialEnter);
  const kind = fileKindOf(file);
  const done = progress !== null && progress >= 100;
  const uploading = progress !== null && !done;
  const { engine, runtimes, still } = rowMotion;

  // A row added after the list mounted rises in on the spring; it enters once, on mount.
  React.useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || !entersOnMount || still) return;
    dispatchAnimation('css', runtimes, [
      { element: row, props: { opacity: 0, y: 8, transition: 'none' } },
    ]);
    const frame = onNextFrame(() =>
      dispatchAnimation(engine, runtimes, [{ element: row, props: { opacity: 1, y: 0 } }], {
        ease: 'spring',
      }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [engine, entersOnMount, runtimes, still]);

  // The meter eases to each new reading; the first reading and reduced motion apply at once.
  React.useLayoutEffect(() => {
    const fill = fillRef.current;
    if (!fill || progress === null) return;
    const scaleX = Math.min(100, Math.max(0, progress)) / 100;
    const instant = !meterReadyRef.current || still;
    if (engine !== 'css') fill.style.transition = 'none';
    dispatchAnimation(
      instant ? 'css' : engine,
      runtimes,
      [{ element: fill, props: { scaleX } }],
      instant ? { duration: 0 } : { duration: 200, ease: 'snappy' },
    );
    meterReadyRef.current = true;
  }, [engine, progress, runtimes, still]);

  React.useEffect(() => {
    const row = rowRef.current;
    const fill = fillRef.current;
    return () => killEngineTweens(runtimes, row, fill);
  }, [runtimes]);

  const status = done
    ? 'Done'
    : uploading
      ? progress <= 0
        ? 'Queued'
        : `${Math.round(progress)}%`
      : null;

  return (
    <li
      ref={rowRef}
      data-slot="file-upload-item"
      data-file-kind={kind}
      data-state={done ? 'done' : uploading ? 'uploading' : 'ready'}
      data-animation-engine={engine}
      // One column that may shrink below the name's width, so a long name truncates inside a
      // narrow panel instead of pushing the status and Remove past its edge.
      className="grid grid-cols-[minmax(0,1fr)] gap-2 px-3 py-2"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-md bg-well text-muted-foreground shadow-(--well-shadow) transition-colors duration-(--motion-duration) ease-(--motion-ease-out) motion-reduce:transition-none',
            done && 'text-signal',
          )}
        >
          <AppIcon name={fileKindIcons[kind]} size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{file.name}</p>
          <p className="font-mono text-2xs text-muted-foreground tabular-nums">
            {formatBytes(file.size)}
            {extensionOf(file.name) ? ` · ${extensionOf(file.name).slice(1).toUpperCase()}` : ''}
          </p>
        </div>
        {status && (
          <span
            data-slot="file-upload-status"
            className={cn(
              'flex shrink-0 items-center gap-2 font-mono text-2xs tabular-nums',
              status === 'Queued' ? 'text-muted-foreground' : 'text-signal',
            )}
          >
            {done && (
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-signal shadow-[0_0_6px_var(--signal-glow)]"
              />
            )}
            {status}
          </span>
        )}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="shrink-0 text-muted-foreground hover:text-foreground"
          aria-label={t('ui.fileUpload.removeFile', { name: file.name })}
          disabled={!canInteract}
          onClick={onRemove}
        >
          <AppIcon name="x" size={14} />
        </Button>
      </div>
      {uploading && (
        <span
          role="progressbar"
          aria-label={t('ui.fileUpload.uploading', { name: file.name })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          data-slot="file-upload-progress"
          className="relative h-1 overflow-hidden rounded-full bg-well shadow-(--well-shadow)"
        >
          <span
            ref={fillRef}
            data-slot="file-upload-progress-fill"
            className="absolute inset-0 origin-left rounded-full bg-signal shadow-[0_0_6px_var(--signal-glow)] rtl:origin-right"
          />
        </span>
      )}
    </li>
  );
}

export function FileUpload({
  className,
  value,
  defaultValue = [],
  onValueChange,
  accept,
  multiple = true,
  maxFiles = 10,
  maxSize,
  disabled = false,
  loading = false,
  error,
  emptyTitle = t('ui.fileUpload.emptyTitle'),
  emptyDescription = t('ui.fileUpload.emptyDescription'),
  dropTitle = t('ui.fileUpload.dropTitle'),
  hint,
  dropzoneLabel = t('ui.fileUpload.dropzoneLabel'),
  onReject,
  getFileProgress,
  animationEngine,
  motion,
  ...props
}: FileUploadProps) {
  const [files, setFiles] = useControllableState({
    prop: value,
    defaultProp: defaultValue,
    onChange: onValueChange,
    caller: 'FileUpload',
  });
  const [dragOver, setDragOver] = React.useState(false);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [mounted, setMounted] = React.useState(false);
  const errorId = React.useId();
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const rowMotion = React.useMemo<RowMotion>(
    () => ({
      engine: effectiveAnimationEngine,
      runtimes,
      still: reduceMotion,
    }),
    [effectiveAnimationEngine, reduceMotion, runtimes],
  );

  React.useEffect(() => setMounted(true), []);

  const canInteract = !disabled && !loading;
  const shownError = error ?? localError;
  const state = !canInteract ? 'disabled' : shownError ? 'error' : dragOver ? 'dragover' : 'idle';

  const ingest = React.useCallback(
    (incoming: FileList | File[] | null) => {
      if (!incoming) return;
      const accepted: File[] = [];
      const rejected: File[] = [];
      let reason = '';

      for (const file of Array.from(incoming)) {
        if (!acceptMatches(file, accept)) {
          rejected.push(file);
          reason = accept
            ? t('ui.fileUpload.typeNotAllowedAccept', { accept })
            : t('ui.fileUpload.typeNotAllowed');
        } else if (typeof maxSize === 'number' && file.size > maxSize) {
          rejected.push(file);
          reason = t('ui.fileUpload.tooLarge', { size: formatBytes(maxSize) });
        } else {
          accepted.push(file);
        }
      }

      if (rejected.length > 0) {
        setLocalError(reason);
        onReject?.(reason, rejected);
      } else {
        setLocalError(null);
      }
      if (accepted.length === 0) return;

      const candidates = multiple ? [...files, ...accepted] : accepted.slice(0, 1);
      const merged = [...new Map(candidates.map((file) => [getFileKey(file), file])).values()];
      if (merged.length > maxFiles) {
        setLocalError(`Only ${maxFiles} file${maxFiles === 1 ? '' : 's'} allowed`);
      }
      setFiles(merged.slice(0, maxFiles));
    },
    [accept, files, maxFiles, maxSize, multiple, onReject, setFiles],
  );

  const limits = [
    `Max ${maxFiles} file${maxFiles === 1 ? '' : 's'}`,
    maxSize ? `${formatBytes(maxSize)} each` : null,
    accept ?? null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      data-slot="file-upload"
      data-state={loading ? 'loading' : shownError ? 'error' : files.length ? 'filled' : 'empty'}
      data-animation-engine={effectiveAnimationEngine}
      className={cn('grid gap-3', !canInteract && 'opacity-(--disabled-opacity)')}
      {...props}
      style={withMotionStyle(motionStyle, props.style)}
    >
      <label
        data-slot="file-upload-dropzone"
        data-state={state}
        aria-busy={loading || undefined}
        className={cn(
          'group/drop relative block rounded-xl bg-well p-2 shadow-(--well-shadow) outline-hidden transition-[box-shadow] duration-(--motion-duration) ease-(--motion-ease-out) motion-reduce:transition-none',
          'has-[input:focus-visible]:outline-(length:--focus-ring-width) has-[input:focus-visible]:outline-offset-(--focus-ring-offset) has-[input:focus-visible]:outline-focus-ring has-[input:focus-visible]:outline-solid',
          canInteract ? 'cursor-pointer' : 'pointer-events-none',
          state === 'dragover' &&
            'shadow-[var(--well-shadow),inset_0_0_28px_-10px_var(--signal-glow),inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--signal)_55%,transparent)]',
          state === 'error' &&
            'shadow-[var(--well-shadow),inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--destructive)_60%,transparent)]',
          className,
        )}
        onDragOver={(event) => {
          if (!canInteract) return;
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false);
        }}
        onDrop={(event) => {
          if (!canInteract) return;
          event.preventDefault();
          setDragOver(false);
          ingest(event.dataTransfer.files);
        }}
      >
        <FileUploadInput
          accept={accept}
          multiple={multiple}
          disabled={!canInteract}
          aria-label={dropzoneLabel}
          aria-describedby={shownError ? errorId : undefined}
          onChange={(event) => {
            ingest(event.currentTarget.files);
            event.currentTarget.value = '';
          }}
        />
        <SkeletonBoundary name="file-upload" loading={loading} label={t('ui.loading.uploadArea')}>
          <div
            className={cn(
              'flex flex-col items-center gap-3 rounded-lg border border-dashed border-foreground/[calc(12%*var(--border-strength))] px-5 py-6 text-center transition-[border-color] duration-(--motion-duration) ease-(--motion-ease-out) group-hover/drop:border-foreground/[calc(22%*var(--border-strength))] motion-reduce:transition-none',
              state === 'dragover' && 'border-signal/60 group-hover/drop:border-signal/60',
              state === 'error' && 'border-destructive/50 group-hover/drop:border-destructive/50',
            )}
          >
            <span
              aria-hidden="true"
              data-slot="file-upload-key"
              className={cn(
                'flex size-10 items-center justify-center rounded-lg bg-[linear-gradient(var(--control-top),var(--control-bottom))] text-muted-foreground shadow-(--control-shadow)',
                'transition-[translate,scale,box-shadow,filter,color] duration-(--motion-spring-duration) ease-(--motion-spring) group-hover/drop:text-foreground group-hover/drop:brightness-[1.12]',
                'group-active/drop:shadow-(--control-shadow-press) group-active/drop:duration-(--motion-press-duration) group-active/drop:ease-(--motion-ease-out) motion-safe:group-active/drop:translate-y-(--interaction-press-translate) motion-safe:group-active/drop:scale-(--interaction-press-scale)',
                'motion-reduce:translate-none motion-reduce:scale-none motion-reduce:transform-none motion-reduce:transition-none',
                state === 'dragover' && 'text-signal',
              )}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-4"
              >
                <path d="M8 10.5V2.5M4.75 5.75 8 2.5l3.25 3.25M3 10v2.25c0 .7.56 1.25 1.25 1.25h7.5c.7 0 1.25-.56 1.25-1.25V10" />
              </svg>
            </span>
            <div className="grid gap-0.5">
              <p
                className={cn(
                  'text-sm font-semibold tracking-(--title-tracking) text-balance text-foreground',
                  state === 'dragover' && 'text-signal',
                )}
              >
                {state === 'dragover' ? dropTitle : emptyTitle}
              </p>
              <p className="text-xs text-pretty text-muted-foreground">{emptyDescription}</p>
            </div>
            {hint === null ? null : (
              <p className="text-xs font-medium text-muted-foreground">{hint ?? limits}</p>
            )}
          </div>
        </SkeletonBoundary>
      </label>

      {shownError ? (
        <p
          id={errorId}
          data-slot="file-upload-error"
          className="text-xs text-destructive-text"
          role="alert"
        >
          {shownError}
        </p>
      ) : null}

      {files.length > 0 ? (
        <div
          data-slot="file-upload-panel"
          className="overflow-hidden rounded-xl bg-card shadow-(--shadow-raised)"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/50 py-2 ps-3 pe-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t('ui.fileUpload.count', { count: files.length })}
            </span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={!canInteract}
              onClick={() => {
                setFiles([]);
                setLocalError(null);
              }}
            >
              {t('ui.fileUpload.clearAll')}
            </Button>
          </div>
          <ul
            data-slot="file-upload-list"
            aria-label={t('ui.fileUpload.selectedFiles')}
            className="divide-y divide-border/50"
          >
            {files.map((file) => {
              const raw = getFileProgress?.(file);
              const key = getFileKey(file);
              return (
                <FileRow
                  key={key}
                  file={file}
                  progress={typeof raw === 'number' ? raw : null}
                  enter={mounted}
                  rowMotion={rowMotion}
                  canInteract={canInteract}
                  onRemove={() => setFiles(files.filter((item) => getFileKey(item) !== key))}
                />
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
