import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { IconCameraRotate as ViewIcon, IconRulerMeasure as DepthIcon } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import type { GenerationProviderId } from '../../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../packages/shared/src/googleImageContract';
import {
  NEW_VIEW_FRAMING,
  NEW_VIEW_MAX_VARIANTS,
  NEW_VIEW_MIN_VARIANTS,
  NEW_VIEW_PRESET_IDS,
  buildNewViewPrompt,
  countNewViewCalls,
  newViewGuideReaches,
  newViewParamsFromPreset,
  type NewViewParams,
  type NewViewPresetId,
} from '../../packages/shared/src/newView';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { useT } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { CozyLoader as Loader } from '../CozyMascot';
import { RecipeLayout } from './RecipeLayout';
import { RecipePrimaryAction } from './RecipeWorkbenchContext';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { DepthModelPanel, useDepthModelStatus } from './depth/DepthModelPanel';
import { closestAspectRatio, type DepthField } from './depth/depthField';
import {
  depthToRgba,
  estimateLocalDepth,
  loadRgba,
  rgbaToPngDataUrl,
  type RgbaImage,
} from './depth/depthImage';
import { registerDepthMessages } from './depth/i18n/register';
import { CameraPad, type CameraAngle } from './newView/CameraPad';
import { registerNewViewMessages } from './newView/i18n/register';
import { NewViewStage, type NewViewView } from './newView/NewViewStage';
import { warpView } from './newView/viewWarp';
import {
  ExperimentalBadge,
  Hint,
  Note,
  Segments,
  StepHeading,
  errorText,
} from './workflowControls';

type GenerateOptions = { preventModal?: boolean; useCurrentAttachments?: boolean };

interface NewViewRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: GenerateOptions,
  ) => void;
  isGenerating: boolean;
  activeProviderId?: GenerationProviderId;
}

/** The preview and camera guide run at this size; the provider still gets the full source. */
const PREVIEW_MAX_SIDE = 768;
const NEW_VIEW_PROVIDERS: readonly GenerationProviderId[] = ['google', 'chatgpt', 'dry_run'];
const VIEWS: readonly NewViewView[] = ['preview', 'original', 'depth'];

export const NewViewRecipe: React.FC<NewViewRecipeProps> = ({
  config,
  updateConfig,
  onGenerate,
  isGenerating,
  activeProviderId = 'google',
}) => {
  const { t } = useT();
  const providerBlock = useContext(RecipeWorkbenchContext).generateBlock ?? null;
  const [, setMessagesReady] = useState(false);
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [depth, setDepth] = useState<{ field: DepthField; note: string } | null>(null);
  const [camera, setCamera] = useState<NewViewParams>(() => newViewParamsFromPreset('right'));
  const [variants, setVariants] = useState(1);
  const [view, setView] = useState<NewViewView>('preview');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const depthModel = useDepthModelStatus();

  useRecipeContextRegistration(updateConfig, 'new-view', camera);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([registerNewViewMessages(), registerDepthMessages()]).finally(() => {
      if (!cancelled) setMessagesReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const attachment = config.attachments.find((item) => !item.id.startsWith('mask-')) ?? null;
  const sourceSrc = attachment?.dataUrl || attachment?.sourceUrl || null;
  const sourceName = attachment?.name ?? 'image.png';

  // A new source image clears the depth made from the old one.
  useEffect(() => {
    let cancelled = false;
    setSource(null);
    setDepth(null);
    setError(null);
    setMessage(null);
    if (!sourceSrc) return;
    loadRgba(sourceSrc)
      .then((full) => {
        const scale = Math.min(1, PREVIEW_MAX_SIDE / Math.max(full.width, full.height));
        return scale < 1
          ? loadRgba(sourceSrc, {
              width: Math.max(1, Math.round(full.width * scale)),
              height: Math.max(1, Math.round(full.height * scale)),
            })
          : full;
      })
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

  // Nano Banana 3 keeps the scene most consistent; set it once, like the other depth workflows.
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

  const reaches = newViewGuideReaches(camera);
  const warped = useMemo<RgbaImage | null>(() => {
    if (!source || !reaches) return null;
    return {
      width: source.width,
      height: source.height,
      data: warpView({
        rgba: source.data,
        width: source.width,
        height: source.height,
        depth: depth?.field.values ?? null,
        azimuth: camera.azimuth,
        elevation: camera.elevation,
        framing: camera.framing,
      }),
    };
  }, [camera.azimuth, camera.elevation, camera.framing, depth, reaches, source]);

  const depthImage = useMemo(() => (depth ? depthToRgba(depth.field) : null), [depth]);
  const stageImage =
    view === 'original' ? source : view === 'depth' ? (depthImage ?? source) : (warped ?? source);

  // The guide needs real shapes and an angle the warp can still show.
  const guideReady = Boolean(depth) && reaches;
  const sendsGuide = camera.guide && guideReady && Boolean(warped);

  const setAngle = useCallback(
    (next: CameraAngle) => setCamera((current) => ({ ...current, ...next, preset: 'custom' })),
    [],
  );

  const estimateDepth = useCallback(async () => {
    if (!source) return;
    setBusy(true);
    setError(null);
    setMessage(t('depth.running'));
    try {
      const result = await estimateLocalDepth(source);
      setDepth({
        field: result.field,
        note: t('depth.done', {
          backend: result.backend === 'webgpu' ? 'WebGPU' : 'WASM',
          ms: result.ms,
        }),
      });
      setMessage(null);
    } catch (reason) {
      setMessage(null);
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }, [source, t]);

  const supported = NEW_VIEW_PROVIDERS.includes(activeProviderId);
  const calls = countNewViewCalls(variants);
  const providerLabel = providerBrandChipLabel(activeProviderId);
  const disabled =
    isGenerating || busy || !attachment || !source || !supported || Boolean(providerBlock);

  const generate = useCallback(() => {
    if (!attachment || !source) return;
    const params: NewViewParams = { ...camera, guide: sendsGuide };
    const guide =
      sendsGuide && warped
        ? {
            id: `new-view-guide-${Date.now()}`,
            name: `${sourceName.replace(/\.[a-z0-9]+$/i, '')}-camera-guide.png`,
            dataUrl: rgbaToPngDataUrl(warped),
            strength: 1,
          }
        : null;
    // A note typed in the composer travels with the camera move, never in place of it.
    const note = config.prompt?.trim();
    const prompt = buildNewViewPrompt(params);
    onGenerate(
      note ? `${prompt} Extra direction: ${note}` : prompt,
      {
        recipeId: 'new-view',
        recipeParams: { ...params },
        batchCount: calls,
        aspectRatio: closestAspectRatio(source.width, source.height),
        outputMimeType: 'image/png',
        attachments: guide ? [attachment, guide] : [attachment],
      },
      { preventModal: true },
    );
    setError(null);
    setMessage(t('newView.queued'));
  }, [
    attachment,
    calls,
    camera,
    config.prompt,
    onGenerate,
    sendsGuide,
    source,
    sourceName,
    t,
    warped,
  ]);

  const providerNote =
    activeProviderId === 'google' ? (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[color:var(--wb-ink)]">
        <span>{t('newView.provider.google')}</span>
        <Hint text={t('newView.provider.googleHint')} />
        {isNb3 ? null : (
          <button
            type="button"
            onClick={applyNb3}
            className="font-medium text-[color:var(--wb-accent-ink)] underline-offset-2 hover:underline"
          >
            {t('newView.provider.googleSet')}
          </button>
        )}
      </div>
    ) : activeProviderId === 'chatgpt' ? (
      <div className="flex items-center gap-1.5 text-[11px] text-[color:var(--wb-ink)]">
        <span>{t('newView.provider.chatgpt')}</span>
        <ExperimentalBadge
          label={t('newView.provider.experimental')}
          hint={t('newView.provider.chatgptHint')}
        />
      </div>
    ) : activeProviderId === 'dry_run' ? (
      <Note>{t('newView.provider.dryRun')}</Note>
    ) : (
      <Note tone="warn">{t('newView.provider.unsupported')}</Note>
    );

  const guideHint = !depth
    ? t('newView.guide.needDepth')
    : !reaches
      ? t('newView.guide.tooFar')
      : t('newView.guide.hint');

  const BottomDock = (
    <div className="create-tool-block min-w-0">
      <section className="create-option-group" aria-label={t('newView.step.camera')}>
        <StepHeading index={1}>{t('newView.step.camera')}</StepHeading>
        {source ? null : <Note>{t('newView.source.none')}</Note>}
        <ToggleGroup
          aria-label={t('newView.preset.label')}
          size="sm"
          value={[camera.preset]}
          onValueChange={(next: string[]) => {
            const id = next[0];
            if (id && (NEW_VIEW_PRESET_IDS as readonly string[]).includes(id))
              setCamera(newViewParamsFromPreset(id as NewViewPresetId, camera.guide));
          }}
          className="flex flex-wrap gap-1"
        >
          {NEW_VIEW_PRESET_IDS.map((id) => (
            <Toggle key={id} value={id} className="h-7 px-2 text-xs">
              {t(`newView.preset.${id}`)}
            </Toggle>
          ))}
        </ToggleGroup>
        <div className="flex min-w-0 items-center gap-3">
          <CameraPad
            value={camera}
            label={t('newView.pad.label')}
            hint={t('newView.pad.hint')}
            valueText={t('newView.pad.value', {
              azimuth: camera.azimuth,
              elevation: camera.elevation,
            })}
            onChange={setAngle}
          />
          <div className="grid min-w-0 flex-1 gap-1 text-[11px] text-[color:var(--wb-muted)]">
            <span className="tabular-nums">
              {t('newView.pad.value', { azimuth: camera.azimuth, elevation: camera.elevation })}
            </span>
            <button
              type="button"
              onClick={() => setAngle({ azimuth: 0, elevation: 0 })}
              className="justify-self-start font-medium text-[color:var(--wb-accent-ink)] underline-offset-2 hover:underline"
            >
              {t('newView.reset')}
            </button>
          </div>
        </div>
        <Segments
          label={t('newView.framing.label')}
          value={camera.framing}
          options={NEW_VIEW_FRAMING.map((value) => ({
            value,
            label: t(`newView.framing.${value}`),
          }))}
          onChange={(framing) =>
            setCamera((current) => ({ ...current, framing, preset: 'custom' }))
          }
        />
      </section>

      <section className="create-option-group" aria-label={t('newView.step.shape')}>
        <StepHeading index={2} hint={t('newView.step.shapeHint')}>
          {t('newView.step.shape')}
        </StepHeading>
        <DepthModelPanel
          status={depthModel.status}
          statusError={depthModel.statusError}
          busy={busy || isGenerating}
          onRefresh={depthModel.refresh}
        />
        {depthModel.ready ? (
          <Button
            type="button"
            size="sm"
            variant={depth ? 'secondary' : 'default'}
            disabled={busy || !source}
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

      <section className="create-option-group" aria-label={t('newView.step.output')}>
        <StepHeading index={3}>{t('newView.step.output')}</StepHeading>
        {providerNote}
        <Segments
          label={t('newView.variants')}
          value={String(variants)}
          options={Array.from(
            { length: NEW_VIEW_MAX_VARIANTS - NEW_VIEW_MIN_VARIANTS + 1 },
            (_, index) => {
              const count = String(NEW_VIEW_MIN_VARIANTS + index);
              return { value: count, label: count, hint: t('newView.variants.hint') };
            },
          )}
          onChange={(next) => setVariants(Number(next))}
        />
        <div className="create-option-row create-option-row-inline">
          <span className="create-option-label cursor-help" data-tooltip={guideHint}>
            {t('newView.guide')}
          </span>
          <Switch
            size="sm"
            aria-label={t('newView.guide')}
            checked={camera.guide && guideReady}
            disabled={!guideReady}
            className="justify-self-end"
            onCheckedChange={(checked: boolean) =>
              setCamera((current) => ({ ...current, guide: checked }))
            }
          />
        </div>
      </section>

      <RecipePrimaryAction execute={generate} disabled={disabled}>
        {providerBlock ? (
          <p role="status" className="mb-2 break-words text-xs text-[color:var(--wb-warning)]">
            {providerBlock}
          </p>
        ) : null}
        {message ? <Note>{message}</Note> : null}
        {error ? <Note tone="warn">{t('newView.error', { message: error })}</Note> : null}
        <Button
          type="button"
          variant="default"
          onClick={generate}
          disabled={disabled}
          data-tooltip={t('newView.action.hint', { count: calls, provider: providerLabel })}
          className="w-full min-w-0"
        >
          {isGenerating ? (
            <Loader size={13} className="animate-spin" />
          ) : (
            <ViewIcon width={13} height={13} aria-hidden="true" />
          )}
          {t('newView.action', { count: calls })}
        </Button>
      </RecipePrimaryAction>
    </div>
  );

  const stageNote =
    view !== 'preview' || !source
      ? null
      : !reaches
        ? { text: t('newView.view.tooFar'), hint: t('newView.view.tooFarHint') }
        : !depth
          ? { text: t('newView.view.flat'), hint: t('newView.view.flatHint') }
          : null;

  return (
    <RecipeLayout
      isGenerating={isGenerating}
      bottomDock={BottomDock}
      editorLabel={t('newView.editor')}
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-center gap-2 border-b border-[color:var(--wb-line)] px-3 py-2">
          <ToggleGroup
            aria-label={t('newView.editor')}
            size="sm"
            required
            value={[view]}
            onValueChange={(next: string[]) => {
              if (next[0]) setView(next[0] as NewViewView);
            }}
          >
            {VIEWS.map((value) => (
              <Toggle
                key={value}
                value={value}
                disabled={value === 'depth' && !depth}
                className="h-7 px-2.5 text-xs"
              >
                {t(`newView.view.${value}`)}
              </Toggle>
            ))}
          </ToggleGroup>
          {busy ? <Loader size={14} className="animate-spin" /> : null}
          {stageNote ? (
            <span
              className="cursor-help truncate text-[11px] text-[color:var(--wb-warning)]"
              data-tooltip={stageNote.hint}
            >
              {stageNote.text}
            </span>
          ) : null}
          <span className="ml-auto truncate text-[11px] text-[color:var(--wb-muted)]">
            {source ? `${sourceName} · ${source.width} × ${source.height}` : null}
          </span>
        </div>
        <div className="min-h-0 flex-1">
          <NewViewStage
            image={stageImage}
            angle={camera}
            draggable={view === 'preview'}
            dimmed={view === 'preview' && !reaches}
            emptyLabel={t('newView.view.empty')}
            label={t('newView.view.preview')}
            onAngleChange={setAngle}
          />
        </div>
      </div>
    </RecipeLayout>
  );
};
