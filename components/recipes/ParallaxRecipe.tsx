import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconDownload as DownloadIcon,
  IconFolderFilled as FolderIcon,
  IconMovie as MovieIcon,
  IconRulerMeasure as DepthIcon,
  IconSparkles as SparklesIcon,
  IconTrash as TrashIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/Slider';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import type { GenerationProviderId } from '../../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../packages/shared/src/googleImageContract';
import {
  PARALLAX_DEPTH_MODEL,
  PARALLAX_MAX_LAYERS,
  PARALLAX_MIN_LAYERS,
  buildParallaxDepthPrompt,
  buildParallaxFillPrompt,
  countParallaxCalls,
  type ParallaxDepthModelStatus,
} from '../../packages/shared/src/parallax';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { useT } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import {
  cancelParallaxDepthModelDownload,
  downloadParallaxDepthModel,
  getParallaxDepthModel,
  removeParallaxDepthModel,
  setParallaxDepthModelFolder,
} from '../../services/studio-api/parallax';
import { pickFolder } from '../../services/studio-api/system';
import { CozyLoader as Loader } from '../CozyMascot';
import { RecipeLayout } from './RecipeLayout';
import { RecipePrimaryAction } from './RecipeWorkbenchContext';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { registerParallaxMessages } from './parallax/i18n/register';
import {
  depthToRgba,
  estimateLocalDepth,
  loadRgba,
  rgbaToPngDataUrl,
  type RgbaImage,
} from './parallax/parallaxImage';
import {
  applyAlpha,
  assignLayers,
  closestAspectRatio,
  compositeFill,
  depthFromRgba,
  featherMask,
  layerAndFrontMask,
  maskToRgba,
  normalizeThresholds,
  paintHole,
  plateHoleMask,
  suggestDepthThresholds,
  type DepthField,
  type ParallaxIntensity,
} from './parallax/parallaxLayers';
import {
  canRecordWebm,
  exportParallaxWebm,
  exportParallaxZip,
  sceneFromLayers,
  type ParallaxMotion,
} from './parallax/parallaxRender';
import { ParallaxStage, type ParallaxView } from './parallax/ParallaxStage';

interface ParallaxRecipeProps {
  workspaceId?: string;
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  isGenerating: boolean;
  activeProviderId?: GenerationProviderId;
}

type Translate = ReturnType<typeof useT>['t'];
type DepthResult = { field: DepthField; source: 'local' | 'model'; note: string; id: string };
type FillSet = { key: string; plates: (RgbaImage | null)[] };

const MOTIONS: readonly ParallaxMotion[] = ['orbit', 'sway', 'pointer'];
const INTENSITIES: readonly ParallaxIntensity[] = ['subtle', 'medium', 'strong'];
const VIEWS: readonly ParallaxView[] = ['preview', 'layers', 'depth'];
const FILL_PROVIDERS: readonly GenerationProviderId[] = ['google', 'chatgpt', 'dry_run'];

function StepHeading({ index, children }: { index: number; children: React.ReactNode }) {
  return (
    <h4 className="flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className="inline-flex size-4 items-center justify-center rounded-full bg-[color:var(--wb-well)] font-mono text-[10px] text-[color:var(--wb-muted)]"
      >
        {index}
      </span>
      {children}
    </h4>
  );
}

function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="create-option-row">
      <span className="create-option-label">{label}</span>
      <ToggleGroup
        aria-label={label}
        size="sm"
        required
        value={[value]}
        onValueChange={(next: string[]) => {
          if (next[0]) onChange(next[0] as T);
        }}
        className="create-option-segments"
      >
        {options.map((item) => (
          <Toggle key={item.value} value={item.value} className="h-7 min-w-0 px-2 text-xs">
            {item.label}
          </Toggle>
        ))}
      </ToggleGroup>
    </div>
  );
}

function Note({
  tone = 'muted',
  children,
}: {
  tone?: 'muted' | 'warn';
  children: React.ReactNode;
}) {
  return (
    <p
      role={tone === 'warn' ? 'status' : undefined}
      className={`text-[11px] leading-snug ${
        tone === 'warn' ? 'text-[color:var(--wb-warning)]' : 'text-[color:var(--wb-muted)]'
      }`}
    >
      {children}
    </p>
  );
}

function layerName(t: Translate, index: number, count: number) {
  if (index === 0) return t('parallax.layers.name.back');
  if (index === count - 1) return t('parallax.layers.name.front');
  return t('parallax.layers.name.middle', { index });
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** One masked edit or depth call through the normal job pipeline; returns the first image. */
async function runParallaxCall(input: {
  config: ImageGenerationConfig;
  workspaceId: string;
  providerId: GenerationProviderId;
  image: RgbaImage;
  name: string;
  prompt: string;
  params: Record<string, unknown>;
  mask?: RgbaImage;
  signal: AbortSignal;
}) {
  const { runLocalGeneration } = await import('../../services/localGenerationRun');
  const result = await runLocalGeneration({
    workspaceId: input.workspaceId,
    providerId: input.providerId,
    signal: input.signal,
    inputImage: { src: rgbaToPngDataUrl(input.image), name: input.name, prompt: input.prompt },
    config: {
      ...input.config,
      prompt: input.prompt,
      negativePrompt: '',
      recipeId: 'parallax',
      recipeParams: input.params,
      batchCount: 1,
      outputMimeType: 'image/png',
      aspectRatio: closestAspectRatio(input.image.width, input.image.height),
      attachments: input.mask
        ? [
            {
              id: `mask-parallax-${Date.now()}`,
              name: `${input.name.replace(/\.png$/, '')}-mask.png`,
              dataUrl: rgbaToPngDataUrl(input.mask),
              strength: 1,
            },
          ]
        : [],
    },
  });
  const image = result.images[0];
  if (!image) throw new Error('The provider returned no image.');
  return loadRgba(image.src, { width: input.image.width, height: input.image.height });
}

function DepthModelPanel({
  status,
  statusError,
  busy,
  onRefresh,
  t,
  formatBytes,
}: {
  status: ParallaxDepthModelStatus | null;
  statusError: string | null;
  busy: boolean;
  onRefresh: (next?: ParallaxDepthModelStatus) => void;
  t: Translate;
  formatBytes: (bytes: number) => string;
}) {
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<ParallaxDepthModelStatus | void>) => {
    setError(null);
    void action()
      .then((next) => onRefresh(next ?? undefined))
      .catch((reason: unknown) => setError(errorText(reason)));
  };
  if (!status) {
    return statusError ? (
      <Note tone="warn">{t('parallax.depth.statusError', { message: statusError })}</Note>
    ) : null;
  }
  const size = formatBytes(status.model.size);
  const percent = Math.floor((status.bytesDone / Math.max(1, status.model.size)) * 100);
  return (
    <div className="grid gap-1.5">
      <Note>
        {status.state === 'ready'
          ? t('parallax.depth.modelReady', { model: status.model.label })
          : status.state === 'downloading'
            ? t('parallax.depth.modelDownloading', { model: status.model.label, percent })
            : t('parallax.depth.modelMissing', { model: status.model.label, size })}
      </Note>
      {status.state === 'failed' && status.error ? (
        <Note tone="warn">
          {t('parallax.depth.modelFailed', { message: status.error.message })}
        </Note>
      ) : null}
      <Note>{t('parallax.depth.license', { license: status.model.license })}</Note>
      <p
        className="truncate font-mono text-[10px] text-[color:var(--wb-muted)]"
        title={status.folder}
      >
        {t('parallax.depth.folder', { folder: status.folder })}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {status.state === 'downloading' ? (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={() => run(cancelParallaxDepthModelDownload)}
          >
            {t('parallax.depth.cancel')}
          </Button>
        ) : status.state !== 'ready' ? (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() => run(downloadParallaxDepthModel)}
          >
            <DownloadIcon width={13} height={13} aria-hidden="true" />
            {t('parallax.depth.download', { size })}
          </Button>
        ) : null}
        {status.state !== 'downloading' ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const picked = await pickFolder({
                  purpose: 'studio-data',
                  title: t('parallax.depth.changeFolder'),
                  initialPath: status.folder,
                });
                if ('unavailable' in picked) throw new Error(picked.reason);
                return 'path' in picked ? setParallaxDepthModelFolder(picked.path) : undefined;
              })
            }
          >
            <FolderIcon width={13} height={13} aria-hidden="true" />
            {t('parallax.depth.changeFolder')}
          </Button>
        ) : null}
        {status.state !== 'downloading' && status.folder !== status.defaultFolder ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => run(() => setParallaxDepthModelFolder(null))}
          >
            {t('parallax.depth.defaultFolder')}
          </Button>
        ) : null}
        {status.state === 'ready' ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => run(removeParallaxDepthModel)}
          >
            <TrashIcon width={13} height={13} aria-hidden="true" />
            {t('parallax.depth.remove')}
          </Button>
        ) : null}
      </div>
      {error ? <Note tone="warn">{error}</Note> : null}
    </div>
  );
}

export const ParallaxRecipe: React.FC<ParallaxRecipeProps> = ({
  workspaceId,
  config,
  updateConfig,
  isGenerating,
  activeProviderId = 'google',
}) => {
  const { t, formatBytes } = useT();
  const providerBlock = useContext(RecipeWorkbenchContext).generateBlock ?? null;
  const [messagesReady, setMessagesReady] = useState(false);
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [depth, setDepth] = useState<DepthResult | null>(null);
  const [modelStatus, setModelStatus] = useState<ParallaxDepthModelStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [layerCount, setLayerCount] = useState(3);
  const [thresholds, setThresholds] = useState<number[]>([1 / 3, 2 / 3]);
  const [focusLayer, setFocusLayer] = useState(1);
  const [fills, setFills] = useState<FillSet | null>(null);
  const [busy, setBusy] = useState<'depth' | 'fill' | 'export' | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ParallaxView>('preview');
  const [motion, setMotion] = useState<ParallaxMotion>('orbit');
  const [intensity, setIntensity] = useState<ParallaxIntensity>('medium');
  const abortRef = useRef<AbortController | null>(null);

  const params = useMemo(() => ({ step: 'fill', plates: layerCount - 1 }), [layerCount]);
  useRecipeContextRegistration(updateConfig, 'parallax', params);

  useEffect(() => {
    let cancelled = false;
    void registerParallaxMessages().finally(() => {
      if (!cancelled) setMessagesReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const attachment = config.attachments.find((item) => !item.id.startsWith('mask-')) ?? null;
  const sourceSrc = attachment?.dataUrl || attachment?.sourceUrl || null;
  const sourceName = attachment?.name ?? 'image.png';

  // A new source image clears everything made from the old one.
  useEffect(() => {
    let cancelled = false;
    setSource(null);
    setDepth(null);
    setFills(null);
    setError(null);
    if (!sourceSrc) return;
    loadRgba(sourceSrc)
      .then((image) => {
        if (!cancelled) setSource(image);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(errorText(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [sourceSrc]);

  const refreshStatus = useCallback((next?: ParallaxDepthModelStatus) => {
    if (next) {
      setModelStatus(next);
      return;
    }
    getParallaxDepthModel()
      .then((status) => {
        setModelStatus(status);
        setStatusError(null);
      })
      .catch((reason: unknown) => setStatusError(errorText(reason)));
  }, []);

  useEffect(() => refreshStatus(), [refreshStatus]);
  useEffect(() => {
    if (modelStatus?.state !== 'downloading') return;
    const timer = window.setInterval(() => refreshStatus(), 1000);
    return () => window.clearInterval(timer);
  }, [modelStatus?.state, refreshStatus]);

  // Nano Banana 3 is the Google model that honours a hard mask; set it once, like Perception does.
  const isNb3 = config.googleImageModel === GOOGLE_NANO_BANANA_3_MODEL;
  const applyNb3 = useCallback(() => {
    updateConfig('googleImageModel', GOOGLE_NANO_BANANA_3_MODEL);
    updateConfig('outputMimeType', 'image/png');
    updateConfig('googleImageOptions', { ...config.googleImageOptions, operation: undefined });
  }, [config.googleImageOptions, updateConfig]);
  const nb3Applied = useRef(false);
  useEffect(() => {
    if (activeProviderId !== 'google' || nb3Applied.current) return;
    nb3Applied.current = true;
    if (!isNb3) applyNb3();
  }, [activeProviderId, applyNb3, isNb3]);

  const cuts = normalizeThresholds(thresholds, layerCount);
  const labels = useMemo(
    () => (depth ? assignLayers(depth.field.values, cuts) : null),
    // `cuts` is rebuilt each render; its values are the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [depth, cuts.join(',')],
  );
  const fillKey = depth
    ? `${depth.id}|${layerCount}|${cuts.map((v) => v.toFixed(3)).join(',')}`
    : '';
  const usableFills = fills && fills.plates.length === layerCount - 1 ? fills.plates : null;
  const fillsStale = Boolean(usableFills && fills?.key !== fillKey);
  const filledCount = usableFills?.filter(Boolean).length ?? 0;

  const layers = useMemo(() => {
    if (!source || !labels) return [];
    const { width, height } = source;
    const featherPx = Math.max(1, Math.round(Math.max(width, height) * 0.0015));
    return Array.from({ length: layerCount }, (_, index) => {
      const base = index === layerCount - 1 ? source : (usableFills?.[index] ?? source);
      if (index === 0) return base;
      const alpha = featherMask(layerAndFrontMask(labels, index), width, height, featherPx);
      return { width, height, data: applyAlpha(base.data, alpha) };
    });
  }, [labels, layerCount, source, usableFills]);

  const depthImage = useMemo(() => (depth ? depthToRgba(depth.field) : null), [depth]);
  const layerNames = useMemo(
    () => Array.from({ length: layerCount }, (_, index) => layerName(t, index, layerCount)),
    // Names follow the language through `t`.
    [layerCount, t, messagesReady],
  );

  const applyDepth = useCallback(
    (field: DepthField, sourceKind: 'local' | 'model', note: string) => {
      setDepth({ field, source: sourceKind, note, id: `${Date.now()}` });
      setThresholds(suggestDepthThresholds(field.values, layerCount));
      setFills(null);
    },
    [layerCount],
  );

  const estimateLocal = useCallback(async () => {
    if (!source) return;
    setBusy('depth');
    setError(null);
    setProgress(t('parallax.depth.running'));
    try {
      const result = await estimateLocalDepth(source);
      applyDepth(
        result.field,
        'local',
        t('parallax.depth.done', {
          backend: result.backend === 'webgpu' ? 'WebGPU' : 'WASM',
          ms: result.ms,
        }),
      );
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }, [applyDepth, source, t]);

  const canCallProvider = Boolean(
    workspaceId &&
    !providerBlock &&
    FILL_PROVIDERS.includes(activeProviderId) &&
    (activeProviderId !== 'google' || isNb3),
  );

  const estimateWithModel = useCallback(async () => {
    if (!source || !workspaceId) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy('depth');
    setError(null);
    setProgress(t('parallax.depth.running'));
    try {
      const image = await runParallaxCall({
        config,
        workspaceId,
        providerId: activeProviderId,
        image: source,
        name: 'parallax-depth-source.png',
        prompt: buildParallaxDepthPrompt(),
        params: { step: 'depth' },
        signal: controller.signal,
      });
      applyDepth(
        { width: source.width, height: source.height, values: depthFromRgba(image.data) },
        'model',
        t('parallax.depth.doneModel'),
      );
    } catch (reason) {
      if (!controller.signal.aborted) setError(errorText(reason));
    } finally {
      abortRef.current = null;
      setBusy(null);
      setProgress(null);
    }
  }, [activeProviderId, applyDepth, config, source, t, workspaceId]);

  const fillCalls = layerCount - 1;
  const fillBackground = useCallback(async () => {
    if (!source || !labels || !workspaceId) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const { width, height } = source;
    const growPx = Math.max(3, Math.round(Math.max(width, height) * 0.006));
    const featherPx = Math.max(1, Math.round(Math.max(width, height) * 0.002));
    const key = fillKey;
    const plates: (RgbaImage | null)[] = Array.from({ length: fillCalls }, () => null);
    setBusy('fill');
    setError(null);
    try {
      for (let plate = 0; plate < fillCalls; plate += 1) {
        setProgress(t('parallax.fill.running', { plate: plate + 1, plates: fillCalls }));
        const hole = plateHoleMask(labels, width, height, plate, growPx);
        const fill = await runParallaxCall({
          config,
          workspaceId,
          providerId: activeProviderId,
          image: { width, height, data: paintHole(source.data, hole) },
          mask: { width, height, data: maskToRgba(hole) },
          name: `parallax-plate-${plate + 1}.png`,
          prompt: buildParallaxFillPrompt(),
          params: { step: 'fill', plate: plate + 1, plates: fillCalls },
          signal: controller.signal,
        });
        // Only the hole takes model pixels; everything else stays the source.
        plates[plate] = {
          width,
          height,
          data: compositeFill(source.data, fill.data, featherMask(hole, width, height, featherPx)),
        };
        setFills({ key, plates: [...plates] });
      }
      setProgress(t('parallax.fill.done'));
    } catch (reason) {
      setProgress(null);
      if (!controller.signal.aborted) setError(errorText(reason));
    } finally {
      abortRef.current = null;
      setBusy(null);
    }
  }, [activeProviderId, config, fillCalls, fillKey, labels, source, t, workspaceId]);

  const exportZip = useCallback(async () => {
    if (!depthImage || layers.length === 0) return;
    setBusy('export');
    setError(null);
    try {
      await exportParallaxZip({
        sourceName,
        layers,
        depth: depthImage,
        thresholds: cuts,
        depthSource: depth?.source ?? 'local',
      });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  }, [cuts, depth?.source, depthImage, layers, sourceName]);

  const exportWebm = useCallback(async () => {
    if (layers.length === 0) return;
    setBusy('export');
    setError(null);
    setProgress(t('parallax.export.recording'));
    try {
      await exportParallaxWebm({
        sourceName,
        scene: sceneFromLayers(layers, Math.min(focusLayer, layerCount - 1), intensity),
        motion: motion === 'pointer' ? 'orbit' : motion,
      });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }, [focusLayer, intensity, layerCount, layers, motion, sourceName, t]);

  const anyBusy = Boolean(busy) || isGenerating;
  const modelReady = modelStatus?.state === 'ready';
  const providerLabel = providerBrandChipLabel(activeProviderId);
  const callCount = countParallaxCalls({ layers: layerCount, depthSource: 'local' });
  const fillDisabled = anyBusy || !labels || !canCallProvider;
  const still = Math.min(focusLayer, layerCount - 1);

  const providerNote =
    activeProviderId === 'google' ? (
      <Note>
        {t('parallax.provider.google')}{' '}
        {isNb3 ? null : (
          <button
            type="button"
            onClick={applyNb3}
            className="font-medium text-[color:var(--wb-accent)] underline-offset-2 hover:underline"
          >
            {t('parallax.provider.googleSet')}
          </button>
        )}
      </Note>
    ) : activeProviderId === 'chatgpt' ? (
      <p className="flex items-start gap-1.5 text-[11px] leading-snug text-[color:var(--wb-ink)]">
        <span className="shrink-0 rounded-full border border-[color:var(--wb-warning)] px-1.5 text-[10px] font-medium text-[color:var(--wb-warning)]">
          {t('parallax.provider.experimental')}
        </span>
        <span>{t('parallax.provider.chatgpt')}</span>
      </p>
    ) : activeProviderId === 'dry_run' ? (
      <Note>{t('parallax.provider.dryRun')}</Note>
    ) : null;

  const BottomDock = (
    <div className="create-tool-block min-w-0">
      <section className="create-option-group" aria-label={t('parallax.step.source')}>
        <StepHeading index={1}>{t('parallax.step.source')}</StepHeading>
        {source ? (
          <Note>
            {sourceName} ·{' '}
            {t('parallax.source.size', { width: source.width, height: source.height })}
          </Note>
        ) : (
          <Note>{t('parallax.source.none')}</Note>
        )}
      </section>

      <section className="create-option-group" aria-label={t('parallax.step.depth')}>
        <StepHeading index={2}>{t('parallax.step.depth')}</StepHeading>
        <DepthModelPanel
          status={modelStatus}
          statusError={statusError}
          busy={anyBusy}
          onRefresh={refreshStatus}
          t={t}
          formatBytes={formatBytes}
        />
        <div className="grid gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={modelReady ? 'default' : 'secondary'}
            disabled={anyBusy || !source || !modelReady}
            onClick={() => void estimateLocal()}
            className="w-full"
          >
            <DepthIcon width={13} height={13} aria-hidden="true" />
            {t('parallax.depth.runLocal')}
          </Button>
          {!modelReady ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={anyBusy || !source || !canCallProvider}
                onClick={() => void estimateWithModel()}
                className="w-full"
              >
                {t('parallax.depth.runModel')}
              </Button>
              <Note>{t('parallax.depth.modelHint')}</Note>
            </>
          ) : null}
          {depth ? <Note>{depth.note}</Note> : null}
        </div>
      </section>

      <section className="create-option-group" aria-label={t('parallax.step.layers')}>
        <StepHeading index={3}>{t('parallax.step.layers')}</StepHeading>
        <Segments
          label={t('parallax.layers.count')}
          value={String(layerCount)}
          options={Array.from(
            { length: PARALLAX_MAX_LAYERS - PARALLAX_MIN_LAYERS + 1 },
            (_, index) => {
              const count = String(PARALLAX_MIN_LAYERS + index);
              return { value: count, label: count };
            },
          )}
          onChange={(next) => {
            const count = Number(next);
            setLayerCount(count);
            setFocusLayer((current) => Math.min(current, count - 1));
            setThresholds(
              depth
                ? suggestDepthThresholds(depth.field.values, count)
                : normalizeThresholds([], count),
            );
          }}
        />
        {depth ? (
          <>
            {cuts.map((value, index) => (
              <div key={index} className="grid gap-1">
                <span className="create-option-label">
                  {t('parallax.layers.split', { index: index + 1 })}
                </span>
                <Slider
                  showValue
                  aria-label={t('parallax.layers.split', { index: index + 1 })}
                  value={Math.round(value * 100)}
                  min={2}
                  max={98}
                  onValueChange={(next: number) =>
                    setThresholds(cuts.map((cut, at) => (at === index ? next / 100 : cut)))
                  }
                />
              </div>
            ))}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setThresholds(suggestDepthThresholds(depth.field.values, layerCount))}
            >
              {t('parallax.layers.auto')}
            </Button>
            <Segments
              label={t('parallax.layers.focus')}
              value={String(still)}
              options={layerNames.map((name, index) => ({ value: String(index), label: name }))}
              onChange={(next) => setFocusLayer(Number(next))}
            />
          </>
        ) : (
          <Note>{t('parallax.layers.needDepth')}</Note>
        )}
      </section>

      <section className="create-option-group" aria-label={t('parallax.step.fill')}>
        <StepHeading index={4}>{t('parallax.step.fill')}</StepHeading>
        {providerNote}
        <Note>{t('parallax.fill.spend', { count: callCount, provider: providerLabel })}</Note>
        {labels && filledCount === 0 ? <Note>{t('parallax.fill.unfilled')}</Note> : null}
        {fillsStale ? <Note tone="warn">{t('parallax.fill.stale')}</Note> : null}
      </section>

      <section className="create-option-group" aria-label={t('parallax.step.motion')}>
        <StepHeading index={5}>{t('parallax.step.motion')}</StepHeading>
        <Segments
          label={t('parallax.motion.label')}
          value={motion}
          options={MOTIONS.map((value) => ({ value, label: t(`parallax.motion.${value}`) }))}
          onChange={setMotion}
        />
        <Segments
          label={t('parallax.intensity.label')}
          value={intensity}
          options={INTENSITIES.map((value) => ({ value, label: t(`parallax.intensity.${value}`) }))}
          onChange={setIntensity}
        />
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={anyBusy || layers.length === 0}
            onClick={() => void exportZip()}
          >
            <DownloadIcon width={13} height={13} aria-hidden="true" />
            {t('parallax.export.zip')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={anyBusy || layers.length === 0 || !canRecordWebm()}
            onClick={() => void exportWebm()}
          >
            <MovieIcon width={13} height={13} aria-hidden="true" />
            {t('parallax.export.webm')}
          </Button>
        </div>
        {!canRecordWebm() ? <Note>{t('parallax.export.noWebm')}</Note> : null}
      </section>

      <RecipePrimaryAction execute={() => void fillBackground()} disabled={fillDisabled}>
        {providerBlock ? (
          <p role="status" className="mb-2 break-words text-xs text-[color:var(--wb-warning)]">
            {providerBlock}
          </p>
        ) : null}
        {progress ? <Note>{progress}</Note> : null}
        {error ? <Note tone="warn">{t('parallax.error', { message: error })}</Note> : null}
        <div className="flex min-w-0 gap-1.5">
          <Button
            type="button"
            variant="default"
            onClick={() => void fillBackground()}
            disabled={fillDisabled}
            className="min-w-0 flex-1"
          >
            {busy === 'fill' ? (
              <Loader size={13} className="animate-spin" />
            ) : (
              <SparklesIcon width={13} height={13} aria-hidden="true" />
            )}
            {t('parallax.fill.action', { count: fillCalls })}
          </Button>
          {busy === 'fill' || (busy === 'depth' && abortRef.current) ? (
            <Button type="button" variant="secondary" onClick={() => abortRef.current?.abort()}>
              {t('parallax.fill.cancel')}
            </Button>
          ) : null}
        </div>
      </RecipePrimaryAction>
    </div>
  );

  return (
    <RecipeLayout isGenerating={isGenerating} bottomDock={BottomDock}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-center gap-2 border-b border-[color:var(--wb-line)] px-3 py-2">
          <ToggleGroup
            aria-label={t('parallax.editor')}
            size="sm"
            required
            value={[view]}
            onValueChange={(next: string[]) => {
              if (next[0]) setView(next[0] as ParallaxView);
            }}
          >
            {VIEWS.map((value) => (
              <Toggle key={value} value={value} className="h-7 px-2.5 text-xs">
                {t(`parallax.view.${value}`)}
              </Toggle>
            ))}
          </ToggleGroup>
          {busy === 'depth' ? <Loader size={14} className="animate-spin" /> : null}
          <span className="ml-auto truncate text-[11px] text-[color:var(--wb-muted)]">
            {PARALLAX_DEPTH_MODEL.label}
          </span>
        </div>
        <div className="min-h-0 flex-1">
          <ParallaxStage
            view={view}
            layers={layers}
            layerNames={layerNames}
            depth={depthImage}
            focusLayer={still}
            intensity={intensity}
            motion={motion}
            emptyLabel={t('parallax.view.empty')}
            previewLabel={t('parallax.view.preview')}
          />
        </div>
      </div>
    </RecipeLayout>
  );
};
