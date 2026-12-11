import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { IconBulbFilled as LightIcon, IconRulerMeasure as DepthIcon } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import type { GenerationProviderId } from '../../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../packages/shared/src/googleImageContract';
import {
  RELIGHT_INTENSITY,
  RELIGHT_MAX_VARIANTS,
  RELIGHT_MIN_VARIANTS,
  RELIGHT_PRESET_IDS,
  RELIGHT_SOFTNESS,
  buildRelightPrompt,
  countRelightCalls,
  relightParamsFromPreset,
  type RelightParams,
  type RelightPresetId,
} from '../../packages/shared/src/relight';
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
import { registerRelightMessages } from './relight/i18n/register';
import { LightPad, type LightPosition } from './relight/LightPad';
import { RelightStage, type RelightView } from './relight/RelightStage';
import { blurField, normalsFromDepth, shadeRelight } from './relight/relightShading';
import {
  ExperimentalBadge,
  Hint,
  Note,
  Segments,
  StepHeading,
  errorText,
} from './workflowControls';

type GenerateOptions = { preventModal?: boolean; useCurrentAttachments?: boolean };

interface RelightRecipeProps {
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

/** The preview and light guide run at this size; the provider still gets the full source. */
const PREVIEW_MAX_SIDE = 1024;
const RELIGHT_PROVIDERS: readonly GenerationProviderId[] = ['google', 'chatgpt', 'dry_run'];
const VIEWS: readonly RelightView[] = ['preview', 'original', 'depth'];

export const RelightRecipe: React.FC<RelightRecipeProps> = ({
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
  const [light, setLight] = useState<RelightParams>(() => relightParamsFromPreset('golden-hour'));
  const [variants, setVariants] = useState(1);
  const [view, setView] = useState<RelightView>('preview');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const depthModel = useDepthModelStatus();

  useRecipeContextRegistration(updateConfig, 'relight', light);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([registerRelightMessages(), registerDepthMessages()]).finally(() => {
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

  // Nano Banana 3 keeps identity and framing best; set it once, like Parallax does.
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

  const normals = useMemo(() => {
    if (!source) return null;
    const { width, height } = source;
    const values = depth
      ? blurField(
          depth.field.values,
          width,
          height,
          Math.max(1, Math.round(Math.max(width, height) * 0.006)),
        )
      : null;
    return normalsFromDepth(values, width, height);
  }, [depth, source]);

  const shaded = useMemo<RgbaImage | null>(() => {
    if (!source || !normals) return null;
    return {
      width: source.width,
      height: source.height,
      data: shadeRelight({
        rgba: source.data,
        width: source.width,
        height: source.height,
        normals,
        light,
      }),
    };
  }, [light, normals, source]);

  const depthImage = useMemo(() => (depth ? depthToRgba(depth.field) : null), [depth]);
  const stageImage =
    view === 'original' ? source : view === 'depth' ? (depthImage ?? source) : shaded;

  const setPosition = useCallback(
    (next: LightPosition) =>
      setLight((current) => ({ ...current, preset: 'custom', lightX: next.x, lightY: next.y })),
    [],
  );
  const patchLight = (patch: Partial<RelightParams>) =>
    setLight((current) => ({ ...current, ...patch, preset: 'custom' }));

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

  const supported = RELIGHT_PROVIDERS.includes(activeProviderId);
  const calls = countRelightCalls(variants);
  const providerLabel = providerBrandChipLabel(activeProviderId);
  const disabled =
    isGenerating || busy || !attachment || !source || !supported || Boolean(providerBlock);

  const relight = useCallback(() => {
    if (!attachment || !source) return;
    const guide =
      light.guide && shaded
        ? {
            id: `relight-guide-${Date.now()}`,
            name: `${sourceName.replace(/\.[a-z0-9]+$/i, '')}-light-guide.png`,
            dataUrl: rgbaToPngDataUrl(shaded),
            strength: 1,
          }
        : null;
    // A note typed in the composer travels with the light, never in place of it.
    const note = config.prompt?.trim();
    onGenerate(
      note ? `${buildRelightPrompt(light)} Extra direction: ${note}` : buildRelightPrompt(light),
      {
        recipeId: 'relight',
        recipeParams: { ...light },
        batchCount: calls,
        aspectRatio: closestAspectRatio(source.width, source.height),
        outputMimeType: 'image/png',
        attachments: guide ? [attachment, guide] : [attachment],
      },
      { preventModal: true },
    );
    setError(null);
    setMessage(t('relight.queued'));
  }, [attachment, calls, config.prompt, light, onGenerate, shaded, source, sourceName, t]);

  const providerNote =
    activeProviderId === 'google' ? (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[color:var(--wb-ink)]">
        <span>{t('relight.provider.google')}</span>
        <Hint text={t('relight.provider.googleHint')} />
        {isNb3 ? null : (
          <button
            type="button"
            onClick={applyNb3}
            className="font-medium text-[color:var(--wb-accent-ink)] underline-offset-2 hover:underline"
          >
            {t('relight.provider.googleSet')}
          </button>
        )}
      </div>
    ) : activeProviderId === 'chatgpt' ? (
      <div className="flex items-center gap-1.5 text-[11px] text-[color:var(--wb-ink)]">
        <span>{t('relight.provider.chatgpt')}</span>
        <ExperimentalBadge
          label={t('relight.provider.experimental')}
          hint={t('relight.provider.chatgptHint')}
        />
      </div>
    ) : activeProviderId === 'dry_run' ? (
      <Note>{t('relight.provider.dryRun')}</Note>
    ) : (
      <Note tone="warn">{t('relight.provider.unsupported')}</Note>
    );

  const presetLabel = (id: RelightPresetId | 'custom') => t(`relight.preset.${id}`);

  const BottomDock = (
    <div className="create-tool-block min-w-0">
      <section className="create-option-group" aria-label={t('relight.step.light')}>
        <StepHeading index={1}>{t('relight.step.light')}</StepHeading>
        {source ? null : <Note>{t('relight.source.none')}</Note>}
        <ToggleGroup
          aria-label={t('relight.preset.label')}
          size="sm"
          value={[light.preset]}
          onValueChange={(next: string[]) => {
            const id = next[0];
            if (id && (RELIGHT_PRESET_IDS as readonly string[]).includes(id))
              setLight(relightParamsFromPreset(id as RelightPresetId, light.guide));
          }}
          className="flex flex-wrap gap-1"
        >
          {RELIGHT_PRESET_IDS.map((id) => (
            <Toggle key={id} value={id} className="h-7 px-2 text-xs">
              {presetLabel(id)}
            </Toggle>
          ))}
        </ToggleGroup>
        <div className="flex min-w-0 items-start gap-3">
          <LightPad
            value={{ x: light.lightX, y: light.lightY }}
            behind={light.behind}
            color={light.color}
            label={t('relight.pad.label')}
            hint={t('relight.pad.hint')}
            valueText={t('relight.pad.value', { x: light.lightX, y: light.lightY })}
            onChange={setPosition}
          />
          <div className="grid min-w-0 flex-1 gap-1.5">
            <label className="create-option-row create-option-row-inline">
              <span className="create-option-label">{t('relight.color')}</span>
              <Input
                type="color"
                aria-label={t('relight.color')}
                value={light.color}
                onChange={(event) => patchLight({ color: event.target.value.toLowerCase() })}
                className="h-7 w-12 justify-self-end rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-0.5"
              />
            </label>
            <div className="create-option-row create-option-row-inline">
              <span
                className="create-option-label cursor-help"
                data-tooltip={t('relight.behind.hint')}
              >
                {t('relight.behind')}
              </span>
              <Switch
                size="sm"
                aria-label={t('relight.behind')}
                checked={light.behind}
                className="justify-self-end"
                onCheckedChange={(checked: boolean) => patchLight({ behind: checked })}
              />
            </div>
          </div>
        </div>
        <Segments
          label={t('relight.softness.label')}
          value={light.softness}
          options={RELIGHT_SOFTNESS.map((value) => ({
            value,
            label: t(`relight.softness.${value}`),
          }))}
          onChange={(softness) => patchLight({ softness })}
        />
        <Segments
          label={t('relight.intensity.label')}
          value={light.intensity}
          options={RELIGHT_INTENSITY.map((value) => ({
            value,
            label: t(`relight.intensity.${value}`),
          }))}
          onChange={(intensity) => patchLight({ intensity })}
        />
      </section>

      <section className="create-option-group" aria-label={t('relight.step.shape')}>
        <StepHeading index={2} hint={t('relight.step.shapeHint')}>
          {t('relight.step.shape')}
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

      <section className="create-option-group" aria-label={t('relight.step.output')}>
        <StepHeading index={3}>{t('relight.step.output')}</StepHeading>
        {providerNote}
        <Segments
          label={t('relight.variants')}
          value={String(variants)}
          options={Array.from(
            { length: RELIGHT_MAX_VARIANTS - RELIGHT_MIN_VARIANTS + 1 },
            (_, index) => {
              const count = String(RELIGHT_MIN_VARIANTS + index);
              return { value: count, label: count, hint: t('relight.variants.hint') };
            },
          )}
          onChange={(next) => setVariants(Number(next))}
        />
        <div className="create-option-row create-option-row-inline">
          <span className="create-option-label cursor-help" data-tooltip={t('relight.guide.hint')}>
            {t('relight.guide')}
          </span>
          <Switch
            size="sm"
            aria-label={t('relight.guide')}
            checked={light.guide}
            className="justify-self-end"
            onCheckedChange={(checked: boolean) =>
              setLight((current) => ({ ...current, guide: checked }))
            }
          />
        </div>
      </section>

      <RecipePrimaryAction execute={relight} disabled={disabled}>
        {providerBlock ? (
          <p role="status" className="mb-2 break-words text-xs text-[color:var(--wb-warning)]">
            {providerBlock}
          </p>
        ) : null}
        {message ? <Note>{message}</Note> : null}
        {error ? <Note tone="warn">{t('relight.error', { message: error })}</Note> : null}
        <Button
          type="button"
          variant="default"
          onClick={relight}
          disabled={disabled}
          data-tooltip={t('relight.action.hint', { count: calls, provider: providerLabel })}
          className="w-full min-w-0"
        >
          {isGenerating ? (
            <Loader size={13} className="animate-spin" />
          ) : (
            <LightIcon width={13} height={13} aria-hidden="true" />
          )}
          {t('relight.action', { count: calls })}
        </Button>
      </RecipePrimaryAction>
    </div>
  );

  return (
    <RecipeLayout
      isGenerating={isGenerating}
      bottomDock={BottomDock}
      editorLabel={t('relight.editor')}
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-center gap-2 border-b border-[color:var(--wb-line)] px-3 py-2">
          <ToggleGroup
            aria-label={t('relight.editor')}
            size="sm"
            required
            value={[view]}
            onValueChange={(next: string[]) => {
              if (next[0]) setView(next[0] as RelightView);
            }}
          >
            {VIEWS.map((value) => (
              <Toggle
                key={value}
                value={value}
                disabled={value === 'depth' && !depth}
                className="h-7 px-2.5 text-xs"
              >
                {t(`relight.view.${value}`)}
              </Toggle>
            ))}
          </ToggleGroup>
          {busy ? <Loader size={14} className="animate-spin" /> : null}
          <span className="ml-auto truncate text-[11px] text-[color:var(--wb-muted)]">
            {source ? `${sourceName} · ${source.width} × ${source.height}` : null}
          </span>
        </div>
        <div className="min-h-0 flex-1">
          <RelightStage
            image={stageImage}
            light={{ x: light.lightX, y: light.lightY }}
            color={light.color}
            behind={light.behind}
            showMarker={view === 'preview'}
            emptyLabel={t('relight.view.empty')}
            label={t('relight.view.preview')}
            onLightChange={setPosition}
          />
        </div>
      </div>
    </RecipeLayout>
  );
};
