import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowDown as DownIcon,
  IconArrowUp as UpIcon,
  IconDownload as DownloadIcon,
  IconEye as EyeIcon,
  IconEyeOff as EyeOffIcon,
  IconPlus as PlusIcon,
  IconPointer as PointIcon,
  IconRefresh as RedoIcon,
  IconRulerMeasure as DepthIcon,
  IconStack2Filled as LayersIcon,
  IconX as RemoveIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import type { GenerationProviderId } from '../../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../packages/shared/src/googleImageContract';
import {
  LAYERS_MAX_ELEMENTS,
  LAYERS_NAME_MAX_LENGTH,
  buildLayerBackgroundPrompt,
  buildLayerElementPrompt,
  countLayerCalls,
} from '../../packages/shared/src/layers';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { resolveProviderSupportsTransparentBackground } from '../../lib/composerProviderProjection';
import { useT } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { CozyLoader as Loader } from '../CozyMascot';
import { RecipeLayout } from './RecipeLayout';
import { RecipePrimaryAction } from './RecipeWorkbenchContext';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { DepthModelPanel, useDepthModelStatus } from './depth/DepthModelPanel';
import type { DepthField } from './depth/depthField';
import { estimateLocalDepth, loadRgba, type RgbaImage } from './depth/depthImage';
import { registerDepthMessages } from './depth/i18n/register';
import { dilateMask, maskToRgba } from './depth/masks';
import { registerLayersMessages } from './layers/i18n/register';
import {
  highlightRgba,
  maskCoverage,
  maskDepth,
  pickDepthRegion,
  stackLayers,
  unionMasks,
} from './layers/layerPick';
import { exportLayersZip } from './layers/layersExport';
import { LayersStage, type LayersView, type StageLayer } from './layers/LayersStage';
import { ExperimentalBadge, Hint, Note, StepHeading, errorText } from './workflowControls';
import { runWorkflowImageCall, workflowImageFile } from './workflowRun';

interface LayersRecipeProps {
  workspaceId?: string;
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  isGenerating: boolean;
  activeProviderId?: GenerationProviderId;
}

interface ElementRow {
  id: string;
  name: string;
  mask: Uint8Array | null;
}

const LAYER_PROVIDERS: readonly GenerationProviderId[] = ['google', 'chatgpt', 'dry_run'];
const VIEWS: readonly LayersView[] = ['stack', 'layers', 'original'];
const ELEMENT_COLORS = ['#ff4f8b', '#2fb4ff', '#ffbe2e'] as const;
/** Model-facing name for a marked element the user did not name. */
const UNNAMED_ELEMENT = 'the highlighted element';
const BACKGROUND_KEY = 'background';

let nextRowId = 1;
const newRow = (): ElementRow => ({ id: `el-${nextRowId++}`, name: '', mask: null });

function hexRgb(hex: string) {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
}

/** The original with each marked element tinted in its row color. */
function tintMarks(source: RgbaImage, rows: readonly ElementRow[]): RgbaImage {
  const data = new Uint8ClampedArray(source.data);
  rows.forEach((row, index) => {
    if (!row.mask) return;
    const [r, g, b] = hexRgb(ELEMENT_COLORS[index % ELEMENT_COLORS.length]);
    for (let pixel = 0; pixel < row.mask.length; pixel += 1) {
      if (!row.mask[pixel]) continue;
      const offset = pixel * 4;
      data[offset] = data[offset] * 0.55 + r * 0.45;
      data[offset + 1] = data[offset + 1] * 0.55 + g * 0.45;
      data[offset + 2] = data[offset + 2] * 0.55 + b * 0.45;
    }
  });
  return { width: source.width, height: source.height, data };
}

export const LayersRecipe: React.FC<LayersRecipeProps> = ({
  workspaceId,
  config,
  updateConfig,
  isGenerating,
  activeProviderId = 'google',
}) => {
  const { t } = useT();
  const providerBlock = useContext(RecipeWorkbenchContext).generateBlock ?? null;
  const [, setMessagesReady] = useState(false);
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [depth, setDepth] = useState<{ field: DepthField; note: string } | null>(null);
  const [rows, setRows] = useState<ElementRow[]>(() => [newRow()]);
  const [picking, setPicking] = useState<string | null>(null);
  const [made, setMade] = useState<Record<string, RgbaImage>>({});
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [view, setView] = useState<LayersView>('stack');
  const [busy, setBusy] = useState<'depth' | 'layers' | 'export' | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const depthModel = useDepthModelStatus();

  const valid = useMemo(() => rows.filter((row) => row.name.trim() || row.mask), [rows]);
  const params = useMemo(
    () => ({ role: 'element', elements: valid.map((row) => row.name.trim()).join(', ') }),
    [valid],
  );
  useRecipeContextRegistration(updateConfig, 'layers', params);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([registerLayersMessages(), registerDepthMessages()]).finally(() => {
      if (!cancelled) setMessagesReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const attachment = config.attachments.find((item) => !item.id.startsWith('mask-')) ?? null;
  const sourceSrc = attachment?.dataUrl || attachment?.sourceUrl || null;
  const sourceName = attachment?.name ?? 'image.png';
  const sourceLocalPath = attachment?.localPath;
  const sourceUrl = attachment?.sourceUrl;
  const sourceFile = useMemo(
    () => workflowImageFile({ localPath: sourceLocalPath, sourceUrl }),
    [sourceLocalPath, sourceUrl],
  );

  // A new source image clears everything made from the old one.
  useEffect(() => {
    let cancelled = false;
    setSource(null);
    setDepth(null);
    setMade({});
    setPicking(null);
    setRows((current) => current.map((row) => ({ ...row, mask: null })));
    setError(null);
    setProgress(null);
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

  // Nano Banana 3 gives transparent layers and honours the background mask; set it once.
  const isNb3 = config.googleImageModel === GOOGLE_NANO_BANANA_3_MODEL;
  const applyNb3 = useCallback(() => {
    updateConfig('googleImageModel', GOOGLE_NANO_BANANA_3_MODEL);
    updateConfig('googleImageOptions', { ...config.googleImageOptions, operation: undefined });
  }, [config.googleImageOptions, updateConfig]);
  const nb3Applied = useRef(false);
  useEffect(() => {
    if (activeProviderId !== 'google' || nb3Applied.current) return;
    nb3Applied.current = true;
    if (!isNb3) applyNb3();
  }, [activeProviderId, applyNb3, isNb3]);

  const rowLabel = (row: ElementRow) =>
    row.name.trim() || t('layers.element.name', { index: rows.indexOf(row) + 1 });

  const stageLayers = useMemo<StageLayer[]>(
    () => [
      ...valid.map((row) => ({ key: row.id, name: rowLabel(row), image: made[row.id] ?? null })),
      { key: BACKGROUND_KEY, name: t('layers.background'), image: made[BACKGROUND_KEY] ?? null },
    ],
    // `rowLabel` reads `rows` and `t`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [made, rows, t, valid],
  );
  const anyMade = Object.keys(made).length > 0;

  const stack = useMemo<RgbaImage | null>(() => {
    if (!source) return null;
    if (!anyMade) return tintMarks(source, rows);
    // Bottom to top: background (or the original until it is made), then back to front.
    const ordered = [
      {
        data: (made[BACKGROUND_KEY] ?? source).data,
        visible: !hidden.has(BACKGROUND_KEY),
      },
      ...[...valid]
        .reverse()
        .filter((row) => made[row.id])
        .map((row) => ({ data: made[row.id].data, visible: !hidden.has(row.id) })),
    ];
    return {
      width: source.width,
      height: source.height,
      data: stackLayers(ordered, source.width * source.height),
    };
  }, [anyMade, hidden, made, rows, source, valid]);

  const estimateDepth = useCallback(async () => {
    if (!source) return;
    setBusy('depth');
    setError(null);
    setProgress(t('depth.running'));
    try {
      const result = await estimateLocalDepth(source);
      setDepth({
        field: result.field,
        note: t('depth.done', {
          backend: result.backend === 'webgpu' ? 'WebGPU' : 'WASM',
          ms: result.ms,
        }),
      });
      setProgress(null);
    } catch (reason) {
      setProgress(null);
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  }, [source, t]);

  const pick = useCallback(
    (x: number, y: number) => {
      if (!picking || !depth || !source) return;
      const mask = pickDepthRegion(depth.field.values, source.width, source.height, x, y);
      // A click on the open background would select half the picture; ignore it.
      if (maskCoverage(mask) > 0.85) return;
      setRows((current) => current.map((row) => (row.id === picking ? { ...row, mask } : row)));
      setPicking(null);
    },
    [depth, picking, source],
  );

  const supported = LAYER_PROVIDERS.includes(activeProviderId);
  const canCallProvider = Boolean(
    workspaceId && !providerBlock && supported && (activeProviderId !== 'google' || isNb3),
  );
  const transparent = resolveProviderSupportsTransparentBackground(
    activeProviderId,
    config.googleImageModel,
  );
  const calls = countLayerCalls(valid.length);
  const providerLabel = providerBrandChipLabel(activeProviderId);

  /** Draws the given layers in order; `keys` holds row ids and/or the background key. */
  const drawLayers = useCallback(
    async (keys: readonly string[]) => {
      if (!source || !workspaceId) return;
      const controller = new AbortController();
      abortRef.current = controller;
      const { width, height } = source;
      const names = valid.map((row) => row.name.trim() || UNNAMED_ELEMENT);
      // A note typed in the composer travels with every layer, never in place of its task.
      const note = config.prompt?.trim();
      const withNote = (prompt: string) => (note ? `${prompt} Extra direction: ${note}` : prompt);
      setBusy('layers');
      setError(null);
      try {
        for (const [done, key] of keys.entries()) {
          const rowIndex = valid.findIndex((row) => row.id === key);
          const row = valid[rowIndex];
          setProgress(
            t('layers.running', {
              layer: row ? rowLabel(row) : t('layers.background'),
              done: done + 1,
              total: keys.length,
            }),
          );
          let image: RgbaImage;
          if (!row) {
            const masks = valid.map((entry) => entry.mask);
            const masked = masks.length > 0 && masks.every(Boolean);
            const hole = masked
              ? dilateMask(
                  unionMasks(masks as Uint8Array[], width * height),
                  width,
                  height,
                  Math.max(3, Math.round(Math.max(width, height) * 0.008)),
                )
              : null;
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- One provider call at a time keeps the spend visible and cancellable.
            image = await runWorkflowImageCall({
              recipeId: 'layers',
              config,
              workspaceId,
              providerId: activeProviderId,
              source: { name: 'layers-background-source.png', image: source, file: sourceFile },
              mask: hole
                ? {
                    name: 'layers-background-mask.png',
                    image: { width, height, data: maskToRgba(hole) },
                  }
                : undefined,
              prompt: withNote(buildLayerBackgroundPrompt({ remove: names, masked })),
              params: { role: 'background', remove: names.join(', '), masked },
              signal: controller.signal,
            });
          } else {
            const hint = Boolean(row.mask);
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- One provider call at a time keeps the spend visible and cancellable.
            image = await runWorkflowImageCall({
              recipeId: 'layers',
              config,
              workspaceId,
              providerId: activeProviderId,
              source: { name: 'layers-element-source.png', image: source, file: sourceFile },
              references: row.mask
                ? [
                    {
                      name: `layers-element-${rowIndex + 1}-highlight.png`,
                      image: { width, height, data: highlightRgba(source.data, row.mask) },
                    },
                  ]
                : [],
              outputBackground: transparent ? 'transparent' : undefined,
              prompt: withNote(
                buildLayerElementPrompt({
                  element: names[rowIndex],
                  inFront: names.slice(0, rowIndex),
                  hint,
                }),
              ),
              params: {
                role: 'element',
                element: names[rowIndex],
                inFront: names.slice(0, rowIndex).join(', '),
                hint,
              },
              signal: controller.signal,
            });
          }
          setMade((current) => ({ ...current, [key]: image }));
        }
        setProgress(t('layers.done'));
      } catch (reason) {
        setProgress(null);
        if (!controller.signal.aborted) setError(errorText(reason));
      } finally {
        abortRef.current = null;
        setBusy(null);
      }
    },
    // `rowLabel` reads `rows` and `t`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeProviderId, config, source, sourceFile, t, transparent, valid, workspaceId],
  );

  const makeAll = () => void drawLayers([BACKGROUND_KEY, ...valid.map((row) => row.id)]);

  const exportZip = useCallback(async () => {
    if (!source || !stack) return;
    setBusy('export');
    setError(null);
    try {
      const background = made[BACKGROUND_KEY];
      await exportLayersZip({
        sourceName,
        stack,
        layers: [
          ...(background
            ? [{ name: 'background', role: 'background' as const, image: background }]
            : []),
          ...[...valid]
            .reverse()
            .filter((row) => made[row.id])
            .map((row) => ({
              name: row.name.trim() || `element-${valid.indexOf(row) + 1}`,
              role: 'element' as const,
              image: made[row.id],
            })),
        ],
      });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  }, [made, source, sourceName, stack, valid]);

  const move = (id: string, step: -1 | 1) =>
    setRows((current) => {
      const index = current.findIndex((row) => row.id === id);
      const target = index + step;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const orderByDepth = () => {
    if (!depth) return;
    setRows((current) =>
      [...current].sort(
        (a, b) =>
          (b.mask ? maskDepth(b.mask, depth.field.values) : -1) -
          (a.mask ? maskDepth(a.mask, depth.field.values) : -1),
      ),
    );
  };

  const toggleHidden = (key: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const anyBusy = Boolean(busy) || isGenerating;
  const disabled = anyBusy || !source || !canCallProvider;
  const markedCount = rows.filter((row) => row.mask).length;

  const iconButton = (
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    options: { disabled?: boolean; pressed?: boolean } = {},
  ) => (
    <Button
      type="button"
      size="icon-xs"
      variant={options.pressed ? 'secondary' : 'ghost'}
      aria-label={label}
      aria-pressed={options.pressed}
      data-tooltip={label}
      disabled={options.disabled}
      onClick={onClick}
    >
      {icon}
    </Button>
  );

  const visibility = (key: string) =>
    made[key]
      ? iconButton(
          t('layers.element.show'),
          hidden.has(key) ? (
            <EyeOffIcon width={13} height={13} />
          ) : (
            <EyeIcon width={13} height={13} />
          ),
          () => toggleHidden(key),
        )
      : null;

  const redo = (key: string) =>
    made[key]
      ? iconButton(
          t('layers.element.redo'),
          <RedoIcon width={13} height={13} />,
          () => void drawLayers([key]),
          { disabled },
        )
      : null;

  const providerNote =
    activeProviderId === 'google' ? (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[color:var(--wb-ink)]">
        <span>{t('layers.provider.google')}</span>
        <Hint text={t('layers.provider.googleHint')} />
        {isNb3 ? null : (
          <button
            type="button"
            onClick={applyNb3}
            className="font-medium text-[color:var(--wb-accent-ink)] underline-offset-2 hover:underline"
          >
            {t('layers.provider.googleSet')}
          </button>
        )}
      </div>
    ) : activeProviderId === 'chatgpt' ? (
      <div className="flex items-center gap-1.5 text-[11px] text-[color:var(--wb-ink)]">
        <span>{t('layers.provider.chatgpt')}</span>
        <ExperimentalBadge
          label={t('layers.provider.experimental')}
          hint={t('layers.provider.chatgptHint')}
        />
      </div>
    ) : activeProviderId === 'dry_run' ? (
      <Note>{t('layers.provider.dryRun')}</Note>
    ) : (
      <Note tone="warn">{t('layers.provider.unsupported')}</Note>
    );

  const BottomDock = (
    <div className="create-tool-block min-w-0">
      <section className="create-option-group" aria-label={t('layers.step.elements')}>
        <StepHeading index={1} hint={t('layers.step.elementsHint')}>
          {t('layers.step.elements')}
        </StepHeading>
        {source ? null : <Note>{t('layers.source.none')}</Note>}
        <ul className="grid gap-1">
          {rows.map((row, index) => (
            <li key={row.id} className="flex min-w-0 items-center gap-1">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: ELEMENT_COLORS[index % ELEMENT_COLORS.length] }}
              />
              <Input
                aria-label={t('layers.element.name', { index: index + 1 })}
                placeholder={t('layers.element.placeholder')}
                value={row.name}
                maxLength={LAYERS_NAME_MAX_LENGTH}
                onChange={(event) => {
                  const name = event.target.value;
                  setRows((current) =>
                    current.map((entry) => (entry.id === row.id ? { ...entry, name } : entry)),
                  );
                }}
                className="h-7 min-w-0 flex-1 text-xs"
              />
              {iconButton(
                picking === row.id
                  ? t('layers.element.picking')
                  : row.mask
                    ? t('layers.element.picked')
                    : depth
                      ? t('layers.element.pick')
                      : t('layers.pick.needDepth'),
                <PointIcon width={13} height={13} />,
                () => {
                  setView('stack');
                  setPicking((current) => (current === row.id ? null : row.id));
                },
                { disabled: !depth || anyBusy, pressed: picking === row.id || Boolean(row.mask) },
              )}
              {visibility(row.id)}
              {redo(row.id)}
              {iconButton(
                t('layers.element.up'),
                <UpIcon width={13} height={13} />,
                () => move(row.id, -1),
                {
                  disabled: index === 0 || anyBusy,
                },
              )}
              {iconButton(
                t('layers.element.down'),
                <DownIcon width={13} height={13} />,
                () => move(row.id, 1),
                { disabled: index === rows.length - 1 || anyBusy },
              )}
              {iconButton(
                t('layers.element.remove'),
                <RemoveIcon width={13} height={13} />,
                () => setRows((current) => current.filter((entry) => entry.id !== row.id)),
                { disabled: rows.length === 1 || anyBusy },
              )}
            </li>
          ))}
          <li className="flex min-w-0 items-center gap-1 text-xs text-[color:var(--wb-muted)]">
            <LayersIcon width={12} height={12} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t('layers.background')}</span>
            {visibility(BACKGROUND_KEY)}
            {redo(BACKGROUND_KEY)}
          </li>
        </ul>
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={rows.length >= LAYERS_MAX_ELEMENTS || anyBusy}
            onClick={() => setRows((current) => [...current, newRow()])}
          >
            <PlusIcon width={13} height={13} aria-hidden="true" />
            {t('layers.element.add')}
          </Button>
          {markedCount >= 2 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={anyBusy}
              data-tooltip={t('layers.order.depthHint')}
              onClick={orderByDepth}
            >
              {t('layers.order.depth')}
            </Button>
          ) : null}
        </div>
      </section>

      <section className="create-option-group" aria-label={t('layers.step.shape')}>
        <StepHeading index={2} hint={t('layers.step.shapeHint')}>
          {t('layers.step.shape')}
        </StepHeading>
        <DepthModelPanel
          status={depthModel.status}
          statusError={depthModel.statusError}
          busy={anyBusy}
          onRefresh={depthModel.refresh}
        />
        {depthModel.ready ? (
          <Button
            type="button"
            size="sm"
            variant={depth ? 'secondary' : 'default'}
            disabled={anyBusy || !source}
            onClick={() => void estimateDepth()}
            data-tooltip={t('depth.run.localHint')}
            className="w-full"
          >
            <DepthIcon width={13} height={13} aria-hidden="true" />
            {t('depth.run.local')}
          </Button>
        ) : null}
        {depth ? <Note>{depth.note}</Note> : null}
      </section>

      <section className="create-option-group" aria-label={t('layers.step.output')}>
        <StepHeading index={3}>{t('layers.step.output')}</StepHeading>
        {providerNote}
        {anyMade ? (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={anyBusy}
            data-tooltip={t('layers.export.hint')}
            onClick={() => void exportZip()}
          >
            <DownloadIcon width={13} height={13} aria-hidden="true" />
            {t('layers.export.zip')}
          </Button>
        ) : null}
      </section>

      <RecipePrimaryAction execute={makeAll} disabled={disabled}>
        {providerBlock ? (
          <p role="status" className="mb-2 break-words text-xs text-[color:var(--wb-warning)]">
            {providerBlock}
          </p>
        ) : null}
        {progress ? <Note>{progress}</Note> : null}
        {error ? <Note tone="warn">{t('layers.error', { message: error })}</Note> : null}
        <div className="flex min-w-0 gap-1.5">
          <Button
            type="button"
            variant="default"
            onClick={makeAll}
            disabled={disabled}
            data-tooltip={t('layers.action.hint', { count: calls, provider: providerLabel })}
            className="min-w-0 flex-1"
          >
            {busy === 'layers' ? (
              <Loader size={13} className="animate-spin" />
            ) : (
              <LayersIcon width={13} height={13} aria-hidden="true" />
            )}
            {t('layers.action', { count: calls })}
          </Button>
          {busy === 'layers' ? (
            <Button type="button" variant="secondary" onClick={() => abortRef.current?.abort()}>
              {t('layers.cancel')}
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
            aria-label={t('layers.editor')}
            size="sm"
            required
            value={[view]}
            onValueChange={(next: string[]) => {
              if (next[0]) setView(next[0] as LayersView);
            }}
          >
            {VIEWS.map((value) => (
              <Toggle key={value} value={value} className="h-7 px-2.5 text-xs">
                {t(`layers.view.${value}`)}
              </Toggle>
            ))}
          </ToggleGroup>
          {busy === 'depth' || busy === 'layers' ? (
            <Loader size={14} className="animate-spin" />
          ) : null}
          <span className="ml-auto truncate text-[11px] text-[color:var(--wb-muted)]">
            {picking
              ? t('layers.element.picking')
              : source
                ? `${sourceName} · ${source.width} × ${source.height}`
                : null}
          </span>
        </div>
        <div className="min-h-0 flex-1">
          <LayersStage
            view={view}
            original={source}
            stack={stack}
            layers={stageLayers}
            picking={Boolean(picking)}
            emptyLabel={t('layers.view.empty')}
            notMadeLabel={t('layers.view.notMade')}
            label={t('layers.view.stack')}
            onPick={pick}
          />
        </div>
      </div>
    </RecipeLayout>
  );
};
