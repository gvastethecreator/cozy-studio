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
import { IconX as X } from '@tabler/icons-react';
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
  const change =
    difference === 0
      ? 'same size'
      : `${percent === 0 ? `<${formatPercent(0.1, { maximumFractionDigits: 1 })}` : formatPercent(percent, { maximumFractionDigits: 1 })} ${difference < 0 ? 'smaller' : 'larger'}`;
  return `${formatBytes(source)} → ${formatBytes(output)} (${change})`;
}

const fieldClass = 'studio-field min-h-(--control-height-lg) w-full px-3 py-1.5 text-sm';
const buttonClass =
  'h-(--control-height-lg) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-4 py-0 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed';

function ConversionOptionsFields({
  started,
  options,
  setOptions,
  destination,
  setDestination,
}: {
  started: boolean;
  options: ImageConversionOptions;
  setOptions: React.Dispatch<React.SetStateAction<ImageConversionOptions>>;
  destination: ImageConversionRequest['destination'];
  setDestination: React.Dispatch<React.SetStateAction<ImageConversionRequest['destination']>>;
}) {
  return (
    <fieldset disabled={started} className="space-y-5 disabled:opacity-70">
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
              { value: String('library'), label: 'Save copies in Library' },
              { value: String('download'), label: 'Download' },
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
        <label className="flex items-center gap-3 text-sm">
          <Checkbox
            checked={options.lossless}
            onCheckedChange={(nextChecked) =>
              setOptions((current) => ({ ...current, lossless: nextChecked }))
            }
          />{' '}
          {t('convert.losslessWebp')}
        </label>
      )}
      {options.format === 'jpeg' || (options.format === 'webp' && !options.lossless) ? (
        <div className="space-y-2">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{t('convert.quality')}</span>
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
          <p className="text-xs text-[color:var(--wb-muted)]">{t('convert.quality.help')}</p>
        </div>
      ) : null}
      {options.format === 'png' && (
        <div className="space-y-2">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{t('convert.pngCompression')}</span>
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
          <p className="text-xs text-[color:var(--wb-muted)]">{t('convert.pngCompression.help')}</p>
        </div>
      )}
      {options.format === 'webp' && options.lossless && (
        <p className="text-xs text-[color:var(--wb-muted)]">{t('convert.losslessWebp.help')}</p>
      )}
      {options.format === 'jpeg' && (
        <label className="flex flex-wrap items-center gap-3 text-sm">
          <span>{t('convert.jpgBackground')}</span>
          <Input
            type="color"
            aria-label={t('convert.jpgBackground')}
            value={options.background}
            onChange={(event) =>
              setOptions((current) => ({ ...current, background: event.target.value }))
            }
            className="h-9 w-14 cursor-pointer rounded"
          />
          <span className="text-xs text-[color:var(--wb-muted)]">
            {t('convert.jpgBackground.help')}
          </span>
        </label>
      )}
      <label className="flex items-start gap-3 text-sm">
        <Checkbox
          checked={options.preserveMetadata}
          className="mt-1"
          onCheckedChange={(nextChecked) =>
            setOptions((current) => ({ ...current, preserveMetadata: nextChecked }))
          }
        />
        <span>
          {t('convert.metadata')}
          <span className="mt-1 block text-xs text-[color:var(--wb-muted)]">
            {t('convert.metadata.help')}
          </span>
        </span>
      </label>
    </fieldset>
  );
}

function ConversionResults({
  started,
  stopping,
  busy,
  completedCount,
  items,
  destination,
}: {
  started: boolean;
  stopping: boolean;
  busy: boolean;
  completedCount: number;
  items: ConversionItem[];
  destination: ImageConversionRequest['destination'];
}) {
  return (
    <>
      {started && (
        <div className="space-y-3">
          <p role="status" className="text-sm">
            {stopping
              ? t('convert.status.stopping')
              : busy
                ? t('convert.progress.running', { done: completedCount, total: items.length })
                : t(
                    destination === 'library'
                      ? 'convert.progress.savedLibrary'
                      : 'convert.progress.readyDownload',
                    { done: completedCount, total: items.length },
                  )}
          </p>
          <ul aria-label={t('convert.results')} className="space-y-3">
            {items.map((item) => (
              <li
                key={item.image.id}
                className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] p-3 text-sm"
              >
                <p className="break-all font-medium">{item.filename ?? imageName(item.image)}</p>
                {item.status === 'complete' ? (
                  <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
                    {sizeChange(item.sourceBytes!, item.outputBytes!)}
                  </p>
                ) : item.status === 'error' ? (
                  <p role="alert" className="mt-1 text-xs text-[color:var(--wb-danger)]">
                    {item.error}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
                    {item.status === 'processing'
                      ? t('convert.status.converting')
                      : t('onboarding.providers.status.wait')}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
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
  return busy
    ? 'Converting…'
    : started
      ? failed.length === remaining.length
        ? 'Retry failed images'
        : 'Continue conversion'
      : destination === 'library'
        ? imageCount === 1
          ? 'Save copy'
          : 'Save copies'
        : 'Convert for download';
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
  return (
    <div className="flex flex-wrap justify-end gap-3 border-t border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-6">
      <Button
        variant="ghost"
        type="button"
        onClick={close}
        disabled={stopping || preparingDownload}
        className={buttonClass}
      >
        {busy ? t('convert.stopAfterCurrent') : started ? t('news.done') : t('confirm.cancel')}
      </Button>
      {destination === 'download' && completed.length > 0 && !busy && (
        <Button
          variant="ghost"
          type="button"
          onClick={() => void download()}
          disabled={preparingDownload}
          className={buttonClass}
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
          variant="ghost"
          type="button"
          onClick={() => void convert()}
          disabled={busy || preparingDownload}
          className={`${buttonClass} bg-accent-tint text-[color:var(--wb-ink)] hover:bg-[color-mix(in_oklab,var(--accent-tint),var(--wb-ink)_6%)]`}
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
            error: error instanceof Error ? error.message : 'Could not convert this image.',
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
      setDownloadError(error instanceof Error ? error.message : 'Could not prepare the download.');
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
        className="max-w-2xl sm:max-w-2xl max-h-[90vh] overflow-hidden gap-0 p-0"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[color:var(--wb-line)] p-6">
          <div>
            <h2 id="conversion-title" className="text-base font-semibold">
              {t('convert.title')}
            </h2>
            <p className="mt-2 text-sm text-[color:var(--wb-muted)]">
              {t('convert.selected', { count: images.length })}
            </p>
          </div>
          <Button
            variant="ghost"
            type="button"
            aria-label={busy ? t('convert.stopAfterCurrentImage') : t('convert.close')}
            data-icon-action={busy ? undefined : ''}
            onClick={close}
            disabled={preparingDownload}
            className="rounded-[var(--wb-radius)] p-2 hover:bg-white/5"
          >
            <X width={18} height={18} />
          </Button>
        </div>
        <div className="min-h-0 overflow-y-auto p-6 space-y-5">
          <ConversionOptionsFields
            started={started}
            options={options}
            setOptions={setOptions}
            destination={destination}
            setDestination={setDestination}
          />
          <ConversionResults
            started={started}
            stopping={stopping}
            busy={busy}
            completedCount={completed.length}
            items={items}
            destination={destination}
          />
          {downloadError && (
            <p role="alert" className="text-sm text-[color:var(--wb-danger)]">
              {downloadError}
            </p>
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
