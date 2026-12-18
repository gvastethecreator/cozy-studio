import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Slider } from '@/components/ui/Slider';
import { Button } from '@/components/ui/button';
import React, { useRef, useState } from 'react';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconCheck as Check,
  IconClock as Clock,
  IconPhotoDown as PhotoDown,
  IconX as X,
} from '@tabler/icons-react';
import type { GeneratedImage } from '../types';
import {
  DEFAULT_IMAGE_CONVERSION_OPTIONS,
  type ImageConversionOptions,
  type ImageConversionRequest,
} from '../packages/shared/src/imageConversion';
import {
  convertCatalogImage,
  downloadConvertedCatalogImage,
} from '../services/studio-api/imageConversion';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { downloadBlob } from '../utils/fileUtils';
import { formatBytes, formatPercent, t } from '../lib/i18n';
import { WidgetNotice, WidgetRow, WidgetRows } from './shell/widgetParts';
import { SettingsInfo } from './settings/SettingsLayout';
import { ProgressBar } from './ui/progress-bar';
import { CozyLoader } from './CozyMascot';

type ConversionItem = {
  image: GeneratedImage;
  status: 'pending' | 'processing' | 'complete' | 'error';
  filename?: string;
  sourceBytes?: number;
  outputBytes?: number;
  blob?: Blob;
  error?: string;
};

function imageName(image: GeneratedImage) {
  return image.localPath?.split(/[\\/]/).pop() || image.id;
}

function sizeChange(source: number, output: number) {
  if (source <= 0) return formatBytes(output);
  const difference = output - source;
  const percent = Math.trunc((Math.abs(difference) / source) * 1000) / 10;
  const amount =
    percent === 0
      ? `<${formatPercent(0.1, { maximumFractionDigits: 1 })}`
      : formatPercent(percent, { maximumFractionDigits: 1 });
  const change =
    difference === 0
      ? t('convert.change.same')
      : t(difference < 0 ? 'convert.change.smaller' : 'convert.change.larger', { percent: amount });
  return `${formatBytes(source)} → ${formatBytes(output)} (${change})`;
}

const fieldClass = 'studio-field min-h-(--control-height-lg) w-full px-3 py-1.5 text-sm';
const FORMAT_LABELS = { jpeg: 'JPG', webp: 'WebP', png: 'PNG' } as const;

function ConversionOptionsFields({
  options,
  setOptions,
  destination,
  setDestination,
}: {
  options: ImageConversionOptions;
  setOptions: React.Dispatch<React.SetStateAction<ImageConversionOptions>>;
  destination: ImageConversionRequest['destination'];
  setDestination: React.Dispatch<React.SetStateAction<ImageConversionRequest['destination']>>;
}) {
  return (
    <fieldset className="space-y-5">
      <legend className="sr-only">{t('convert.options')}</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field className="space-y-2 text-sm">
          <FieldLabel className="block">{t('composer.options.format')}</FieldLabel>
          <Select<string>
            modal={false}
            name="conversion-format"
            value={String(options.format)}
            onValueChange={(nextValue: string | null) =>
              setOptions((current) => ({
                ...current,
                format: (nextValue ?? '') as ImageConversionOptions['format'],
              }))
            }
            items={[
              { value: String('jpeg'), label: 'JPG' },
              { value: String('webp'), label: 'WebP' },
              { value: String('png'), label: 'PNG' },
            ]}
          >
            <SelectTrigger className={fieldClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String('jpeg')}>JPG</SelectItem>
              <SelectItem value={String('webp')}>WebP</SelectItem>
              <SelectItem value={String('png')}>PNG</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field className="space-y-2 text-sm">
          <FieldLabel className="block">{t('convert.destination')}</FieldLabel>
          <Select<string>
            modal={false}
            value={String(destination)}
            onValueChange={(nextValue: string | null) =>
              setDestination((nextValue ?? '') as ImageConversionRequest['destination'])
            }
            items={[
              { value: String('library'), label: t('convert.destination.library') },
              { value: String('download'), label: t('imageMenu.download') },
            ]}
          >
            <SelectTrigger className={fieldClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String('library')}>{t('convert.destination.library')}</SelectItem>
              <SelectItem value={String('download')}>{t('imageMenu.download')}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      {options.format === 'webp' && (
        <div className="flex items-center gap-1 text-sm">
          <label className="flex items-center gap-3">
            <Checkbox
              checked={options.lossless}
              onCheckedChange={(nextChecked) =>
                setOptions((current) => ({ ...current, lossless: nextChecked }))
              }
            />
            {t('convert.losslessWebp')}
          </label>
          <SettingsInfo label={t('convert.losslessWebp')} text={t('convert.losslessWebp.help')} />
        </div>
      )}
      {options.format === 'jpeg' || (options.format === 'webp' && !options.lossless) ? (
        <div className="space-y-2">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-1 text-sm">
              <span>{t('convert.quality')}</span>
              <SettingsInfo label={t('convert.quality')} text={t('convert.quality.help')} />
            </div>
            <Slider
              showValue
              aria-label={t('convert.quality')}
              value={options.quality}
              min={1}
              max={100}
              onValueChange={(quality) => setOptions((current) => ({ ...current, quality }))}
            />
          </div>
        </div>
      ) : null}
      {options.format === 'png' && (
        <div className="space-y-2">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-1 text-sm">
              <span>{t('convert.pngCompression')}</span>
              <SettingsInfo
                label={t('convert.pngCompression')}
                text={t('convert.pngCompression.help')}
              />
            </div>
            <Slider
              showValue
              aria-label={t('convert.pngCompression')}
              value={options.pngCompressionLevel}
              min={0}
              max={9}
              onValueChange={(pngCompressionLevel) =>
                setOptions((current) => ({ ...current, pngCompressionLevel }))
              }
            />
          </div>
        </div>
      )}
      {options.format === 'jpeg' && (
        <div className="flex items-center gap-1 text-sm">
          <label className="flex items-center gap-3">
            <Input
              type="color"
              aria-label={t('convert.jpgBackground')}
              value={options.background}
              onChange={(event) =>
                setOptions((current) => ({ ...current, background: event.target.value }))
              }
              className="h-8 w-12 cursor-pointer rounded p-1"
            />
            {t('convert.jpgBackground')}
          </label>
          <SettingsInfo label={t('convert.jpgBackground')} text={t('convert.jpgBackground.help')} />
        </div>
      )}
      <div className="flex items-center gap-1 text-sm">
        <label className="flex items-center gap-3">
          <Checkbox
            checked={options.preserveMetadata}
            onCheckedChange={(nextChecked) =>
              setOptions((current) => ({ ...current, preserveMetadata: nextChecked }))
            }
          />
          {t('convert.metadata')}
        </label>
        <SettingsInfo label={t('convert.metadata')} text={t('convert.metadata.help')} />
      </div>
    </fieldset>
  );
}

function ConversionStatusIcon({ status }: { status: ConversionItem['status'] }) {
  if (status === 'processing') return <CozyLoader size={16} />;
  if (status === 'complete')
    return <Check aria-hidden="true" className="size-4 text-[color:var(--wb-success)]" />;
  if (status === 'error')
    return <AlertTriangle aria-hidden="true" className="size-4 text-[color:var(--wb-danger)]" />;
  return <Clock aria-hidden="true" className="size-4 text-[color:var(--wb-muted)]" />;
}

/** What runs, with the choices that made it; the options cannot change once it started. */
function ConversionResults({
  busy,
  completedCount,
  items,
  options,
  destination,
}: {
  busy: boolean;
  completedCount: number;
  items: ConversionItem[];
  options: ImageConversionOptions;
  destination: ImageConversionRequest['destination'];
}) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      {busy && (
        <ProgressBar
          // One image has no steps to count.
          value={items.length === 1 ? null : (completedCount / items.length) * 100}
          label={t('convert.status.converting')}
          className="w-full"
        />
      )}
      <WidgetRows>
        <WidgetRow label={t('composer.options.format')}>{FORMAT_LABELS[options.format]}</WidgetRow>
        <WidgetRow label={t('convert.destination')}>
          {t(destination === 'library' ? 'convert.destination.library' : 'imageMenu.download')}
        </WidgetRow>
      </WidgetRows>
      <ul aria-label={t('convert.results')} className="space-y-3">
        {items.map((item) => {
          const name = item.filename ?? imageName(item.image);
          return (
            <li key={item.image.id} className="flex items-start gap-3">
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center">
                <ConversionStatusIcon status={item.status} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" data-tooltip={name}>
                  {name}
                </p>
                {item.status === 'complete' ? (
                  <p className="text-xs text-[color:var(--wb-muted)] tabular-nums">
                    {sizeChange(item.sourceBytes!, item.outputBytes!)}
                  </p>
                ) : item.status === 'error' ? (
                  <p role="alert" className="text-xs [overflow-wrap:anywhere]">
                    {item.error}
                  </p>
                ) : (
                  <p className="text-xs text-[color:var(--wb-muted)]">
                    {item.status === 'processing'
                      ? t('convert.status.converting')
                      : t('convert.status.waiting')}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function conversionActionLabel(
  busy: boolean,
  started: boolean,
  failed: ConversionItem[],
  remaining: ConversionItem[],
  destination: ImageConversionRequest['destination'],
  imageCount: number,
) {
  if (busy) return t('convert.status.converting');
  if (started)
    return t(
      failed.length === remaining.length ? 'convert.action.retryFailed' : 'convert.action.continue',
    );
  return destination === 'library'
    ? t(imageCount === 1 ? 'convert.action.saveCopy' : 'convert.action.saveCopies')
    : t('convert.action.forDownload');
}

function ConversionActions({
  busy,
  started,
  stopping,
  preparingDownload,
  destination,
  completed,
  failed,
  remaining,
  imageCount,
  close,
  download,
  convert,
}: {
  busy: boolean;
  started: boolean;
  stopping: boolean;
  preparingDownload: boolean;
  destination: ImageConversionRequest['destination'];
  completed: ConversionItem[];
  failed: ConversionItem[];
  remaining: ConversionItem[];
  imageCount: number;
  close: () => void;
  download: () => Promise<void>;
  convert: () => Promise<void>;
}) {
  const canDownload = destination === 'download' && completed.length > 0 && !busy;
  return (
    <div className="flex flex-wrap justify-end gap-2 border-t border-[color:var(--wb-line)] px-5 py-4">
      <Button
        // With nothing left to convert or download, closing is the main action.
        variant={started && !busy && !remaining.length && !canDownload ? 'default' : 'ghost'}
        type="button"
        onClick={close}
        disabled={stopping || preparingDownload}
      >
        {busy ? t('convert.stopAfterCurrent') : started ? t('news.done') : t('confirm.cancel')}
      </Button>
      {canDownload && (
        <Button
          variant={remaining.length ? 'secondary' : 'default'}
          type="button"
          onClick={() => void download()}
          disabled={preparingDownload}
        >
          {preparingDownload
            ? t('convert.preparing')
            : completed.length === 1
              ? t('viewer.downloadImage')
              : t('convert.downloadZip', { count: completed.length })}
        </Button>
      )}
      {remaining.length > 0 && (
        <Button
          variant="default"
          type="button"
          onClick={() => void convert()}
          disabled={busy || preparingDownload}
        >
          {conversionActionLabel(busy, started, failed, remaining, destination, imageCount)}
        </Button>
      )}
    </div>
  );
}

export default function ImageConversionModal({
  images,
  onClose: onClosed,
}: {
  images: GeneratedImage[];
  onClose: () => void;
}) {
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);

  const [options, setOptions] = useState<ImageConversionOptions>(() => ({
    ...DEFAULT_IMAGE_CONVERSION_OPTIONS,
  }));
  const [destination, setDestination] = useState<ImageConversionRequest['destination']>('library');
  const [items, setItems] = useState<ConversionItem[]>(() =>
    images.map((image) => ({ image, status: 'pending' })),
  );
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [preparingDownload, setPreparingDownload] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const runningRef = useRef(false);
  const stopRef = useRef(false);
  const close = () => {
    if (runningRef.current) {
      stopRef.current = true;
      setStopping(true);
    } else if (!preparingDownload) onClose();
  };
  const completed = items.filter((item) => item.status === 'complete');
  const failed = items.filter((item) => item.status === 'error');
  const remaining = items.filter((item) => item.status !== 'complete');
  const patchItem = (id: string, patch: Partial<ConversionItem>) => {
    setItems((current) =>
      current.map((item) => (item.image.id === id ? { ...item, ...patch } : item)),
    );
  };

  const convert = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    stopRef.current = false;
    setBusy(true);
    setStarted(true);
    setStopping(false);
    setDownloadError(null);
    const convertImage =
      destination === 'library' ? convertCatalogImage : downloadConvertedCatalogImage;
    try {
      for (const item of remaining) {
        if (stopRef.current) break;
        patchItem(item.image.id, { status: 'processing', error: undefined });
        try {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one full-image conversion at a time bounds memory and preserves Stop after current
          const result = await convertImage(item.image.id, options);
          patchItem(item.image.id, {
            status: 'complete',
            filename: result.filename,
            sourceBytes: result.sourceBytes,
            outputBytes: result.outputBytes,
            blob: 'blob' in result ? result.blob : undefined,
          });
        } catch (error) {
          patchItem(item.image.id, {
            status: 'error',
            error: error instanceof Error ? error.message : t('convert.error.convert'),
          });
        }
      }
    } finally {
      runningRef.current = false;
      setBusy(false);
      setStopping(false);
    }
  };

  const download = async () => {
    if (preparingDownload || !completed.length) return;
    setPreparingDownload(true);
    setDownloadError(null);
    try {
      if (completed.length === 1) {
        downloadBlob(completed[0].blob!, completed[0].filename!);
      } else {
        const { default: JSZip } = await import('jszip');
        const zip = new JSZip();
        // One folder per selection position preserves original filenames without ZIP collisions.
        completed.forEach((item) => {
          const position = items.findIndex((candidate) => candidate.image.id === item.image.id) + 1;
          zip.file(`${String(position).padStart(6, '0')}/${item.filename!}`, item.blob!);
        });
        downloadBlob(
          await zip.generateAsync({ type: 'blob' }),
          `converted-images-${Date.now()}.zip`,
        );
      }
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : t('convert.error.download'));
    } finally {
      setPreparingDownload(false);
    }
  };

  return (
    <Dialog
      open={dialogOpen}
      closeOnOutsidePress={false}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={'[name="conversion-format"]'}
        aria-labelledby="conversion-title"
        className="max-w-xl sm:max-w-xl max-h-[90vh] overflow-hidden gap-0 p-0"
      >
        <div className="flex items-center gap-3 border-b border-[color:var(--wb-line)] px-5 py-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_7%,transparent)] shadow-[var(--shadow-raised)]">
            <PhotoDown aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="conversion-title" className="text-sm font-semibold">
              {t('convert.title')}
            </h2>
            <p role="status" className="text-xs text-[color:var(--wb-muted)]">
              {stopping
                ? t('convert.status.stopping')
                : busy
                  ? t('convert.progress.running', { done: completed.length, total: items.length })
                  : started
                    ? t(
                        destination === 'library'
                          ? 'convert.progress.savedLibrary'
                          : 'convert.progress.readyDownload',
                        { done: completed.length, total: items.length },
                      )
                    : t('convert.selected', { count: images.length })}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label={busy ? t('convert.stopAfterCurrentImage') : t('convert.close')}
            data-tooltip={busy ? t('convert.stopAfterCurrentImage') : t('convert.close')}
            onClick={close}
            disabled={preparingDownload}
            className="self-start"
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto p-5">
          {started ? (
            <ConversionResults
              busy={busy}
              completedCount={completed.length}
              items={items}
              options={options}
              destination={destination}
            />
          ) : (
            <ConversionOptionsFields
              options={options}
              setOptions={setOptions}
              destination={destination}
              setDestination={setDestination}
            />
          )}
          {downloadError && (
            <WidgetNotice tone="danger" alert>
              {downloadError}
            </WidgetNotice>
          )}
        </div>
        <ConversionActions
          busy={busy}
          started={started}
          stopping={stopping}
          preparingDownload={preparingDownload}
          destination={destination}
          completed={completed}
          failed={failed}
          remaining={remaining}
          imageCount={images.length}
          close={close}
          download={download}
          convert={convert}
        />
      </DialogContent>
    </Dialog>
  );
}
