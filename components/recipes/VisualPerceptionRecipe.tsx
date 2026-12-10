import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCrosshair as CrosshairIcon,
  IconCube3dSphere as SphereIcon,
  IconInfoCircle as InfoIcon,
  IconLayersIntersect as LayersIcon,
  IconPhoto as PhotoIcon,
  IconPolygon as PolygonIcon,
  IconRulerMeasure as DepthIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import type { GenerationProviderId } from '../../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../packages/shared/src/googleImageContract';
import {
  CAMERA_SPACE_NORMAL_LEGEND,
  VISUAL_PERCEPTION_DEPTH_RANGES,
  VISUAL_PERCEPTION_RECOMMENDED_EXECUTION,
  VISUAL_PERCEPTION_SEGMENTATION_VARIANTS,
  VISUAL_PERCEPTION_SHADER_PRESETS,
  buildVisualPerceptionPrompt,
  normalizePerceptionAnnotations,
  normalizeVisualPerceptionParams,
  serializeGeometricAnnotationsJson,
  type VisualPerceptionAnnotation,
  type VisualPerceptionMode,
  type VisualPerceptionParams,
  type VisualPerceptionSegmentationVariant,
} from '../../packages/shared/src/visualPerceptionContract';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { useT } from '../../lib/i18n';
import Tooltip from '../StudioTooltip';
import { RecipeLayout } from './RecipeLayout';
import { RecipeResults } from './RecipeWorkbenchContext';
import { VisualPerceptionAnnotator } from './VisualPerceptionAnnotator';
import { VISUAL_PERCEPTION_MODE_ART } from './visualPerceptionArt';

interface VisualPerceptionRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  isGenerating: boolean;
  activeProviderId?: GenerationProviderId;
}

type StoredPerceptionParams = Omit<VisualPerceptionParams, 'annotations'> & {
  targetFocus: string;
  annotationsJson: string;
};

type Translate = ReturnType<typeof useT>['t'];

const MODE_ICONS: Record<VisualPerceptionMode, React.ReactNode> = {
  normals: <SphereIcon width={14} height={14} aria-hidden="true" />,
  depth: <DepthIcon width={14} height={14} aria-hidden="true" />,
  segmentation: <PolygonIcon width={14} height={14} aria-hidden="true" />,
  shader_sheet: <LayersIcon width={14} height={14} aria-hidden="true" />,
};

const MODES: readonly VisualPerceptionMode[] = ['normals', 'depth', 'segmentation', 'shader_sheet'];

/** Segmentation variants that read the point and box annotations. */
const ANNOTATOR_VARIANTS: ReadonlySet<VisualPerceptionSegmentationVariant> = new Set([
  'geometric',
  'referring',
]);

function readPerceptionParams(config: ImageGenerationConfig): StoredPerceptionParams {
  const stored = config.recipeId === 'visual-perception' ? (config.recipeParams ?? {}) : {};
  const normalized = normalizeVisualPerceptionParams({
    ...stored,
    annotations: stored.annotations ?? stored.annotationsJson,
  });
  return {
    mode: normalized.mode,
    segmentationVariant: normalized.segmentationVariant,
    depthRange: normalized.depthRange,
    transparentRule: normalized.transparentRule,
    depictedRule: normalized.depictedRule,
    occlusionRule: normalized.occlusionRule,
    mirrorRule: normalized.mirrorRule,
    mediumRule: normalized.mediumRule,
    shaderPreset: normalized.shaderPreset,
    targetFocus: normalized.targetFocus ?? '',
    annotationsJson:
      (normalized.annotations?.length ?? 0) > 0
        ? serializeGeometricAnnotationsJson(normalized.annotations ?? [])
        : '',
  };
}

function isNb3Ready(config: ImageGenerationConfig) {
  return (
    config.googleImageModel === GOOGLE_NANO_BANANA_3_MODEL &&
    config.imageSize === VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.imageSize &&
    config.googleImageOptions?.thinkingLevel ===
      VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.googleThinkingLevel &&
    !config.googleImageOptions?.operation &&
    (config.outputMimeType ?? 'image/png') === 'image/png'
  );
}

function isAgyReady(config: ImageGenerationConfig) {
  return (
    ['high', 'xhigh', 'max'].includes(config.antigravityReasoningEffort ?? '') &&
    (config.outputMimeType ?? 'image/png') === 'image/png'
  );
}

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

/** One segmented choice; each option explains itself in a tooltip. */
function PerceptionSegments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; hint: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className={`create-option-row${options.length > 2 ? ' create-option-row-stack' : ''}`}>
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
          <Toggle
            key={item.value}
            value={item.value}
            data-tooltip={item.hint}
            className="h-7 min-w-0 px-2 text-xs"
          >
            {item.label}
          </Toggle>
        ))}
      </ToggleGroup>
    </div>
  );
}

function PerceptionModeArt({
  mode,
  variant,
  className = '',
}: {
  mode: VisualPerceptionMode;
  variant: 'icon' | 'card';
  className?: string;
}) {
  const art = VISUAL_PERCEPTION_MODE_ART[mode];
  const src = variant === 'icon' ? art.icon : art.card;
  return src ? (
    <img src={src} alt="" draggable={false} className={`object-cover ${className}`} />
  ) : (
    <span aria-hidden="true" className={className} style={{ background: art.fallback }} />
  );
}

function PerceptionOptions({
  params,
  annotatorVisible,
  annotationCount,
  onPatch,
  onToggleAnnotator,
  onOpenAnnotator,
  t,
}: {
  params: StoredPerceptionParams;
  annotatorVisible: boolean;
  annotationCount: number;
  onPatch: (patch: Partial<StoredPerceptionParams>) => void;
  onToggleAnnotator: () => void;
  onOpenAnnotator: () => void;
  t: Translate;
}) {
  if (params.mode === 'normals') {
    return (
      <>
        <PerceptionSegments
          label={t('perception.normals.occluders')}
          value={params.occlusionRule}
          options={[
            {
              value: 'preserve',
              label: t('perception.normals.occluders.keep'),
              hint: t('perception.normals.occluders.keepHint'),
            },
            {
              value: 'remove_occluder',
              label: t('perception.normals.occluders.remove'),
              hint: t('perception.normals.occluders.removeHint'),
            },
          ]}
          onChange={(occlusionRule) => onPatch({ occlusionRule })}
        />
        <PerceptionSegments
          label={t('perception.normals.mirrors')}
          value={params.mirrorRule}
          options={[
            {
              value: 'flat_plane',
              label: t('perception.normals.mirrors.flat'),
              hint: t('perception.normals.mirrors.flatHint'),
            },
            {
              value: 'reflected_scene',
              label: t('perception.normals.mirrors.reflection'),
              hint: t('perception.normals.mirrors.reflectionHint'),
            },
          ]}
          onChange={(mirrorRule) => onPatch({ mirrorRule })}
        />
        <PerceptionSegments
          label={t('perception.artwork')}
          value={params.mediumRule}
          options={[
            {
              value: 'physical_medium',
              label: t('perception.normals.artwork.flat'),
              hint: t('perception.normals.artwork.flatHint'),
            },
            {
              value: 'depicted_3d',
              label: t('perception.normals.artwork.subject'),
              hint: t('perception.normals.artwork.subjectHint'),
            },
          ]}
          onChange={(mediumRule) => onPatch({ mediumRule })}
        />
      </>
    );
  }
  if (params.mode === 'depth') {
    return (
      <>
        <PerceptionSegments
          label={t('perception.depth.scale')}
          value={params.depthRange}
          options={VISUAL_PERCEPTION_DEPTH_RANGES.map((range) => ({
            value: range,
            label: t(`perception.depth.scale.${range}`),
            hint: t(`perception.depth.scale.${range}Hint`),
          }))}
          onChange={(depthRange) => onPatch({ depthRange })}
        />
        <PerceptionSegments
          label={t('perception.depth.glass')}
          value={params.transparentRule}
          options={[
            {
              value: 'through_glass',
              label: t('perception.depth.glass.through'),
              hint: t('perception.depth.glass.throughHint'),
            },
            {
              value: 'first_surface',
              label: t('perception.depth.glass.surface'),
              hint: t('perception.depth.glass.surfaceHint'),
            },
          ]}
          onChange={(transparentRule) => onPatch({ transparentRule })}
        />
        <PerceptionSegments
          label={t('perception.artwork')}
          value={params.depictedRule}
          options={[
            {
              value: 'flat_surface',
              label: t('perception.depth.artwork.flat'),
              hint: t('perception.depth.artwork.flatHint'),
            },
            {
              value: 'depicted_scene',
              label: t('perception.depth.artwork.scene'),
              hint: t('perception.depth.artwork.sceneHint'),
            },
          ]}
          onChange={(depictedRule) => onPatch({ depictedRule })}
        />
      </>
    );
  }
  if (params.mode === 'segmentation') {
    const usesAnnotator = ANNOTATOR_VARIANTS.has(params.segmentationVariant);
    const variantLabel = t('perception.segmentation.variant');
    return (
      <>
        <div className="create-option-row">
          <span className="create-option-label">{variantLabel}</span>
          <Select<string>
            modal={false}
            value={params.segmentationVariant}
            onValueChange={(next: string | null) => {
              if (!next) return;
              const segmentationVariant = next as VisualPerceptionSegmentationVariant;
              onPatch({ segmentationVariant });
              if (segmentationVariant === 'geometric') onOpenAnnotator();
            }}
            items={VISUAL_PERCEPTION_SEGMENTATION_VARIANTS.map((variant) => ({
              value: variant,
              label: t(`perception.segmentation.${variant}`),
            }))}
          >
            <SelectTrigger size="sm" className="w-full min-w-0" aria-label={variantLabel}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {VISUAL_PERCEPTION_SEGMENTATION_VARIANTS.map((variant) => (
                <SelectItem key={variant} value={variant}>
                  {t(`perception.segmentation.${variant}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-[11px] leading-snug text-[color:var(--wb-muted)]">
          {t(`perception.segmentation.${params.segmentationVariant}Hint`)}
        </p>
        {usesAnnotator ? (
          <Button
            type="button"
            size="xs"
            variant={annotatorVisible ? 'default' : 'secondary'}
            aria-pressed={annotatorVisible}
            onClick={onToggleAnnotator}
            className="w-full justify-center"
          >
            <CrosshairIcon width={13} height={13} aria-hidden="true" />
            {annotatorVisible
              ? t('perception.annotator.hide', { count: annotationCount })
              : annotationCount > 0
                ? t('perception.annotator.openWithCount', { count: annotationCount })
                : t('perception.annotator.open')}
          </Button>
        ) : null}
      </>
    );
  }
  return (
    <div
      className="grid gap-1.5"
      role="radiogroup"
      aria-label={t('perception.shader.presets')}
      data-tooltip-off=""
    >
      {VISUAL_PERCEPTION_SHADER_PRESETS.map((preset) => {
        const selected = params.shaderPreset === preset;
        return (
          <button
            key={preset}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onPatch({ shaderPreset: preset })}
            className={`grid min-w-0 gap-0.5 rounded-[var(--wb-radius)] border px-2.5 py-1.5 text-left transition-colors ${
              selected
                ? 'border-[color:var(--wb-accent)] bg-[color:var(--wb-segment-selected)]'
                : 'border-[color:var(--wb-line)] bg-[color:var(--wb-surface)] hover:bg-[color:var(--wb-well)]'
            }`}
          >
            <span className="truncate text-xs font-medium text-[color:var(--wb-ink)]">
              {t(`perception.shader.${preset}`)}
            </span>
            <span className="text-[11px] leading-snug text-[color:var(--wb-muted)]">
              {t(`perception.shader.${preset}Hint`)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function PerceptionProviderNote({
  activeProviderId,
  ready,
  onUseRecommended,
  t,
}: {
  activeProviderId: GenerationProviderId;
  ready: boolean;
  onUseRecommended: () => void;
  t: Translate;
}) {
  if (activeProviderId !== 'google' && activeProviderId !== 'antigravity') {
    return (
      <p className="rounded-[var(--wb-radius)] border border-[color:var(--wb-warning,var(--wb-accent))]/40 px-2 py-1.5 text-[11px] leading-snug text-[color:var(--wb-ink)]">
        {t('perception.provider.unsupported')}
      </p>
    );
  }
  const setup =
    activeProviderId === 'google'
      ? t('perception.provider.googleSetup')
      : t('perception.provider.agySetup');
  return (
    <p className="text-[11px] leading-snug text-[color:var(--wb-muted)]">
      {ready
        ? t('perception.provider.ready', { setup })
        : t('perception.provider.changed', { setup })}
      {ready ? null : (
        <>
          {' '}
          <button
            type="button"
            onClick={onUseRecommended}
            className="font-medium text-[color:var(--wb-accent)] underline-offset-2 hover:underline"
          >
            {t('perception.provider.useRecommended')}
          </button>
        </>
      )}
    </p>
  );
}

export const VisualPerceptionRecipe: React.FC<VisualPerceptionRecipeProps> = ({
  config,
  updateConfig,
  isGenerating,
  activeProviderId = 'google',
}) => {
  const { t } = useT();
  const [showAnnotator, setShowAnnotator] = useState(false);
  const params = useMemo(() => readPerceptionParams(config), [config]);
  const annotations = useMemo(
    () => normalizePerceptionAnnotations(params.annotationsJson),
    [params.annotationsJson],
  );
  useRecipeContextRegistration(updateConfig, 'visual-perception', params);

  const setParams = useCallback(
    (patch: Partial<StoredPerceptionParams>) =>
      updateConfig('recipeParams', { ...params, ...patch }),
    [params, updateConfig],
  );
  const handleAnnotationsChange = useCallback(
    (next: VisualPerceptionAnnotation[]) => {
      setParams({
        annotationsJson: next.length > 0 ? serializeGeometricAnnotationsJson(next) : '',
        ...(next.length > 0 && params.mode === 'segmentation'
          ? { segmentationVariant: 'geometric' }
          : {}),
      });
    },
    [params.mode, setParams],
  );

  const applyNb3Optimal = useCallback(() => {
    updateConfig('googleImageModel', GOOGLE_NANO_BANANA_3_MODEL);
    updateConfig('imageSize', VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.imageSize);
    updateConfig('outputMimeType', 'image/png');
    updateConfig('googleImageOptions', {
      ...config.googleImageOptions,
      operation: undefined,
      thinkingLevel: VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.googleThinkingLevel,
    });
  }, [config.googleImageOptions, updateConfig]);

  const applyAgyOptimal = useCallback(() => {
    updateConfig(
      'antigravityReasoningEffort',
      VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.antigravityReasoningEffort,
    );
    updateConfig('outputMimeType', 'image/png');
  }, [updateConfig]);

  const providerReady =
    activeProviderId === 'google'
      ? isNb3Ready(config)
      : activeProviderId === 'antigravity'
        ? isAgyReady(config)
        : false;
  const applyRecommended = activeProviderId === 'google' ? applyNb3Optimal : applyAgyOptimal;

  // Set the recommended execution once per provider; a later manual change stays the user's.
  const autoAppliedFor = useRef<GenerationProviderId | null>(null);
  useEffect(() => {
    if (activeProviderId !== 'google' && activeProviderId !== 'antigravity') return;
    if (autoAppliedFor.current === activeProviderId) return;
    autoAppliedFor.current = activeProviderId;
    if (!providerReady) applyRecommended();
  }, [activeProviderId, applyRecommended, providerReady]);

  const compiledContract = useMemo(
    () => buildVisualPerceptionPrompt({ ...params, annotations }),
    [annotations, params],
  );
  const annotatorVisible =
    params.mode === 'segmentation' &&
    ANNOTATOR_VARIANTS.has(params.segmentationVariant) &&
    (showAnnotator || params.segmentationVariant === 'geometric' || annotations.length > 0);
  const primaryReference = config.attachments[0] ?? null;
  const referenceSrc = primaryReference?.dataUrl || primaryReference?.sourceUrl || null;
  const modeLabel = t(`perception.mode.${params.mode}`);

  const resultInfo =
    params.mode === 'normals' ? (
      <div className="grid gap-1">
        <span>{t('perception.result.normalsLegend')}</span>
        {CAMERA_SPACE_NORMAL_LEGEND.map((item) => (
          <span key={item.axis} className="inline-flex items-center gap-1.5 font-mono text-[10px]">
            <span
              className="size-2.5 rounded-full border border-black/30"
              style={{ backgroundColor: item.hex }}
              aria-hidden="true"
            />
            {item.axis} {item.direction} · RGB({item.rgb.join(', ')})
          </span>
        ))}
      </div>
    ) : (
      t('perception.result.info')
    );

  const BottomDock = (
    <div className="create-tool-block min-w-0">
      <section className="create-option-group" aria-label={t('perception.step.mode')}>
        <StepHeading index={1}>{t('perception.step.mode')}</StepHeading>
        <div
          className="grid grid-cols-2 gap-1.5"
          role="radiogroup"
          aria-label={t('perception.step.mode')}
          data-tooltip-off=""
        >
          {MODES.map((mode) => {
            const selected = params.mode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setParams({ mode })}
                className={`flex min-w-0 items-center gap-2 rounded-[var(--wb-radius)] border p-1.5 text-left transition-colors ${
                  selected
                    ? 'border-[color:var(--wb-accent)] bg-[color:var(--wb-segment-selected)]'
                    : 'border-[color:var(--wb-line)] bg-[color:var(--wb-surface)] hover:bg-[color:var(--wb-well)]'
                }`}
              >
                <PerceptionModeArt
                  mode={mode}
                  variant="icon"
                  className="size-9 shrink-0 rounded-[calc(var(--wb-radius)-2px)]"
                />
                <span className="grid min-w-0">
                  <span className="flex min-w-0 items-center gap-1 text-xs font-medium text-[color:var(--wb-ink)]">
                    {MODE_ICONS[mode]}
                    <span className="truncate">{t(`perception.mode.${mode}`)}</span>
                  </span>
                  <span className="truncate text-[11px] text-[color:var(--wb-muted)]">
                    {t(`perception.mode.${mode}Hint`)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
      <section className="create-option-group" aria-label={t('perception.step.result')}>
        <StepHeading index={2}>{t('perception.step.result')}</StepHeading>
        <div className="grid grid-cols-2 gap-1.5">
          <figure className="grid min-w-0 gap-1">
            {referenceSrc ? (
              <img
                src={referenceSrc}
                alt={primaryReference?.name ?? ''}
                draggable={false}
                className="aspect-[4/3] w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] object-cover"
              />
            ) : (
              <span className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 text-center text-[10px] leading-snug text-[color:var(--wb-muted)]">
                <PhotoIcon width={16} height={16} aria-hidden="true" />
                {t('perception.result.noReference')}
              </span>
            )}
            <figcaption className="truncate text-[10px] text-[color:var(--wb-muted)]">
              {t('perception.result.yours')}
            </figcaption>
          </figure>
          <figure className="grid min-w-0 gap-1">
            <PerceptionModeArt
              mode={params.mode}
              variant="card"
              className="block aspect-[4/3] w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)]"
            />
            <figcaption className="truncate text-[10px] text-[color:var(--wb-muted)]">
              {t('perception.result.example')}
            </figcaption>
          </figure>
        </div>
        <div className="flex min-w-0 items-start gap-1">
          <p className="min-w-0 flex-1 text-[11px] leading-snug text-[color:var(--wb-ink)]">
            {t(`perception.result.${params.mode}`)}
          </p>
          <Tooltip content={resultInfo} contentClassName="max-w-72">
            <button
              type="button"
              aria-label={t('perception.result.more')}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            >
              <InfoIcon width={14} height={14} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </section>
      <section
        className="create-option-group"
        aria-label={t('perception.step.options', { mode: modeLabel })}
      >
        <StepHeading index={3}>{t('perception.step.options', { mode: modeLabel })}</StepHeading>
        <PerceptionOptions
          params={params}
          annotatorVisible={annotatorVisible}
          annotationCount={annotations.length}
          onPatch={setParams}
          onToggleAnnotator={() => setShowAnnotator((open) => !open)}
          onOpenAnnotator={() => setShowAnnotator(true)}
          t={t}
        />
        {params.targetFocus ? (
          <div className="flex min-w-0 items-center gap-2 text-[11px] text-[color:var(--wb-muted)]">
            <span className="min-w-0 flex-1 truncate" title={params.targetFocus}>
              {t('perception.focus.saved', { focus: params.targetFocus })}
            </span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setParams({ targetFocus: '' })}
            >
              {t('perception.focus.clear')}
            </Button>
          </div>
        ) : null}
        <PerceptionProviderNote
          activeProviderId={activeProviderId}
          ready={providerReady}
          onUseRecommended={applyRecommended}
          t={t}
        />
        <details className="recipe-advanced">
          <summary>{t('perception.instructions.show')}</summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2 font-mono text-[11px] leading-relaxed text-[color:var(--wb-muted)]">
            {compiledContract}
          </pre>
        </details>
      </section>
    </div>
  );

  return (
    <RecipeLayout isGenerating={isGenerating} bottomDock={BottomDock}>
      {annotatorVisible ? (
        <div className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-3">
          <VisualPerceptionAnnotator
            imageSrc={referenceSrc}
            imageName={primaryReference?.name}
            annotations={annotations}
            onChange={handleAnnotationsChange}
          />
          <div className="min-h-[260px] flex-1">
            <RecipeResults />
          </div>
        </div>
      ) : (
        <RecipeResults />
      )}
    </RecipeLayout>
  );
};
