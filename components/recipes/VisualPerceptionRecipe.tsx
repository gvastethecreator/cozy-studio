import React, { useCallback, useMemo, useState } from 'react';
import {
  IconCheck as CheckIcon,
  IconCrosshair as CrosshairIcon,
  IconCube3dSphere as SphereIcon,
  IconEyeFilled as EyeIcon,
  IconLayersIntersect as LayersIcon,
  IconPolygon as PolygonIcon,
  IconRulerMeasure as DepthIcon,
  IconSparklesFilled as SparksIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { GenerationProviderId } from '../../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../packages/shared/src/googleImageContract';
import {
  CAMERA_SPACE_NORMAL_LEGEND,
  VISUAL_PERCEPTION_DEFAULTS,
  VISUAL_PERCEPTION_RECOMMENDED_EXECUTION,
  buildVisualPerceptionPrompt,
  normalizePerceptionAnnotations,
  normalizeVisualPerceptionParams,
  serializeGeometricAnnotationsJson,
  type VisualPerceptionAnnotation,
  type VisualPerceptionDepthRange,
  type VisualPerceptionDepictedRule,
  type VisualPerceptionMediumRule,
  type VisualPerceptionMirrorRule,
  type VisualPerceptionMode,
  type VisualPerceptionOcclusionRule,
  type VisualPerceptionParams,
  type VisualPerceptionSegmentationVariant,
  type VisualPerceptionShaderSheetPreset,
  type VisualPerceptionTransparentRule,
} from '../../packages/shared/src/visualPerceptionContract';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { RecipeLayout } from './RecipeLayout';
import { RecipeResults } from './RecipeWorkbenchContext';
import { ControlDropdown } from './RecipeUI';
import { VisualPerceptionAnnotator } from './VisualPerceptionAnnotator';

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

const MODE_OPTIONS: Array<{ id: VisualPerceptionMode; label: string; icon: React.ReactNode }> = [
  { id: 'normals', label: '3D Normals', icon: <SphereIcon width={14} height={14} /> },
  { id: 'depth', label: 'Metric Depth', icon: <DepthIcon width={14} height={14} /> },
  { id: 'segmentation', label: 'Segmentation', icon: <PolygonIcon width={14} height={14} /> },
  { id: 'shader_sheet', label: 'Shader Sheet', icon: <LayersIcon width={14} height={14} /> },
];

const SEGMENTATION_LABELS: Record<VisualPerceptionSegmentationVariant, string> = {
  instance: 'Dense Instances',
  semantic: 'Semantic Classes',
  referring: 'Referring / Focus',
  typography: 'Typography / Characters',
  world_knowledge: 'World-Knowledge Order',
  face_orientation: '3D Face Orientation',
  geometric: 'Pure Geometric [0–1000]',
};

const DEPTH_RANGE_LABELS: Record<VisualPerceptionDepthRange, string> = {
  auto: 'Auto scene scale',
  macro: 'Macro (0.05m – 2m)',
  indoor: 'Indoor (0.1m – 10m)',
  outdoor: 'Outdoor (0.5m – 80m)',
};

const TRANSPARENT_LABELS: Record<VisualPerceptionTransparentRule, string> = {
  through_glass: 'Through glass (background)',
  first_surface: 'First surface (glass plane)',
};

const DEPICTED_LABELS: Record<VisualPerceptionDepictedRule, string> = {
  flat_surface: 'Flat canvas / screen',
  depicted_scene: 'Depicted 3D scene',
};

const OCCLUSION_LABELS: Record<VisualPerceptionOcclusionRule, string> = {
  preserve: 'Keep foreground occluders',
  remove_occluder: 'Remove occluder & reconstruct',
};

const MIRROR_LABELS: Record<VisualPerceptionMirrorRule, string> = {
  flat_plane: 'Flat mirror plane',
  reflected_scene: 'Reflected virtual geometry',
};

const MEDIUM_LABELS: Record<VisualPerceptionMediumRule, string> = {
  physical_medium: 'Physical medium (paper/flat)',
  depicted_3d: 'Depicted 3D subject',
};

const SHADER_LABELS: Record<VisualPerceptionShaderSheetPreset, string> = {
  gbuffer_relighting: 'G-Buffer Relighting (Normals + Depth)',
  character_parts: 'Character Part IDs (Multi-View)',
  shader_25d: '2.5D Single-Pass Shader Sheet',
};

function reverseLookup<T extends string>(map: Record<T, string>, label: string, fallback: T): T {
  const entry = (Object.entries(map) as Array<[T, string]>).find(([, value]) => value === label);
  return entry ? entry[0] : fallback;
}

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

function PerceptionProviderBanner({
  activeProviderId,
  config,
  onApplyNb3,
  onApplyAgy,
}: {
  activeProviderId: GenerationProviderId;
  config: ImageGenerationConfig;
  onApplyNb3: () => void;
  onApplyAgy: () => void;
}) {
  if (activeProviderId === 'google') {
    const isNb3Optimal =
      config.googleImageModel === GOOGLE_NANO_BANANA_3_MODEL &&
      config.imageSize === VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.imageSize &&
      config.googleImageOptions?.thinkingLevel ===
        VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.googleThinkingLevel &&
      !config.googleImageOptions?.operation &&
      (config.outputMimeType ?? 'image/png') === 'image/png';
    return (
      <div className="create-tool-block min-w-0">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[color:var(--wb-ink)]">Nano Banana 3 (Google)</span>
            {isNb3Optimal ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--wb-success)]">
                <CheckIcon width={12} height={12} aria-hidden="true" />
                2K · High · PNG
              </span>
            ) : null}
          </div>
          {!isNb3Optimal ? (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={onApplyNb3}
              className="w-full justify-center"
            >
              <SparksIcon width={13} height={13} aria-hidden="true" />
              Apply NB3 benchmark defaults (2K · High · PNG)
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
  if (activeProviderId === 'antigravity') {
    const isAgyOptimal = ['high', 'xhigh', 'max'].includes(config.antigravityReasoningEffort ?? '');
    return (
      <div className="create-tool-block min-w-0">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[color:var(--wb-ink)]">Antigravity (AGY)</span>
            {isAgyOptimal ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--wb-success)]">
                <CheckIcon width={12} height={12} aria-hidden="true" />
                High effort · PNG
              </span>
            ) : null}
          </div>
          {!isAgyOptimal ? (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={onApplyAgy}
              className="w-full justify-center"
            >
              <SparksIcon width={13} height={13} aria-hidden="true" />
              Apply AGY optimal (High effort · PNG)
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <div className="create-tool-block min-w-0 border-[color:var(--wb-warning,var(--wb-accent))]/40">
      <p className="text-xs leading-snug text-[color:var(--wb-ink)]">
        Visual Perception runs only on{' '}
        <strong className="font-semibold">Google (Nano Banana 3)</strong> or{' '}
        <strong className="font-semibold">Antigravity (AGY)</strong>. Switch the provider below to
        generate calibrated pixel-aligned RGB maps.
      </p>
    </div>
  );
}

function PerceptionSteerableControls({
  params,
  annotatorVisible,
  annotationCount,
  onPatch,
  onToggleAnnotator,
  onOpenAnnotator,
}: {
  params: StoredPerceptionParams;
  annotatorVisible: boolean;
  annotationCount: number;
  onPatch: (patch: Partial<StoredPerceptionParams>) => void;
  onToggleAnnotator: () => void;
  onOpenAnnotator: () => void;
}) {
  if (params.mode === 'normals') {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap gap-1" aria-label="Camera-space normal color legend">
          {CAMERA_SPACE_NORMAL_LEGEND.map((item) => (
            <span
              key={item.axis}
              title={`${item.axis} ${item.direction} · RGB(${item.rgb.join(', ')})`}
              className="inline-flex items-center gap-1 rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-1.5 py-0.5 font-mono text-[10px] text-[color:var(--wb-ink)]"
            >
              <span
                className="size-2.5 rounded-full border border-black/30"
                style={{ backgroundColor: item.hex }}
                aria-hidden="true"
              />
              {item.axis}
            </span>
          ))}
        </div>
        <ControlDropdown
          title="Occlusions"
          icon={<EyeIcon width={14} height={14} />}
          label={OCCLUSION_LABELS[params.occlusionRule]}
          options={Object.values(OCCLUSION_LABELS)}
          onSelect={(label) =>
            onPatch({
              occlusionRule: reverseLookup(
                OCCLUSION_LABELS,
                label,
                VISUAL_PERCEPTION_DEFAULTS.occlusionRule,
              ),
            })
          }
        />
        <ControlDropdown
          title="Mirrors & Reflections"
          icon={<SphereIcon width={14} height={14} />}
          label={MIRROR_LABELS[params.mirrorRule]}
          options={Object.values(MIRROR_LABELS)}
          onSelect={(label) =>
            onPatch({
              mirrorRule: reverseLookup(
                MIRROR_LABELS,
                label,
                VISUAL_PERCEPTION_DEFAULTS.mirrorRule,
              ),
            })
          }
        />
        <ControlDropdown
          title="Depicted Scene vs Medium"
          icon={<LayersIcon width={14} height={14} />}
          label={MEDIUM_LABELS[params.mediumRule]}
          options={Object.values(MEDIUM_LABELS)}
          onSelect={(label) =>
            onPatch({
              mediumRule: reverseLookup(
                MEDIUM_LABELS,
                label,
                VISUAL_PERCEPTION_DEFAULTS.mediumRule,
              ),
            })
          }
        />
      </div>
    );
  }
  if (params.mode === 'depth') {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <ControlDropdown
          title="Metric Scale"
          icon={<DepthIcon width={14} height={14} />}
          label={DEPTH_RANGE_LABELS[params.depthRange]}
          options={Object.values(DEPTH_RANGE_LABELS)}
          onSelect={(label) =>
            onPatch({
              depthRange: reverseLookup(
                DEPTH_RANGE_LABELS,
                label,
                VISUAL_PERCEPTION_DEFAULTS.depthRange,
              ),
            })
          }
        />
        <ControlDropdown
          title="Transparent Surfaces"
          icon={<EyeIcon width={14} height={14} />}
          label={TRANSPARENT_LABELS[params.transparentRule]}
          options={Object.values(TRANSPARENT_LABELS)}
          onSelect={(label) =>
            onPatch({
              transparentRule: reverseLookup(
                TRANSPARENT_LABELS,
                label,
                VISUAL_PERCEPTION_DEFAULTS.transparentRule,
              ),
            })
          }
        />
        <ControlDropdown
          title="Depicted Artwork"
          icon={<LayersIcon width={14} height={14} />}
          label={DEPICTED_LABELS[params.depictedRule]}
          options={Object.values(DEPICTED_LABELS)}
          onSelect={(label) =>
            onPatch({
              depictedRule: reverseLookup(
                DEPICTED_LABELS,
                label,
                VISUAL_PERCEPTION_DEFAULTS.depictedRule,
              ),
            })
          }
        />
      </div>
    );
  }
  if (params.mode === 'segmentation') {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <ControlDropdown
          title="Segmentation Mode"
          icon={<PolygonIcon width={14} height={14} />}
          label={SEGMENTATION_LABELS[params.segmentationVariant]}
          options={Object.values(SEGMENTATION_LABELS)}
          onSelect={(label) => {
            const nextVariant = reverseLookup(
              SEGMENTATION_LABELS,
              label,
              VISUAL_PERCEPTION_DEFAULTS.segmentationVariant,
            );
            onPatch({ segmentationVariant: nextVariant });
            if (nextVariant === 'geometric') onOpenAnnotator();
          }}
        />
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
            ? `Hide [0–1000] Annotator (${annotationCount})`
            : `Open [0–1000] Point & Box Annotator${annotationCount ? ` (${annotationCount})` : ''}`}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ControlDropdown
        title="Multi-Pass Pipeline"
        icon={<LayersIcon width={14} height={14} />}
        label={SHADER_LABELS[params.shaderPreset]}
        options={Object.values(SHADER_LABELS)}
        onSelect={(label) =>
          onPatch({
            shaderPreset: reverseLookup(
              SHADER_LABELS,
              label,
              VISUAL_PERCEPTION_DEFAULTS.shaderPreset,
            ),
          })
        }
      />
    </div>
  );
}

export const VisualPerceptionRecipe: React.FC<VisualPerceptionRecipeProps> = ({
  config,
  updateConfig,
  isGenerating,
  activeProviderId = 'google',
}) => {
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

  const compiledContract = useMemo(
    () => buildVisualPerceptionPrompt({ ...params, annotations }),
    [annotations, params],
  );
  const annotatorVisible =
    params.mode === 'segmentation' &&
    (showAnnotator || params.segmentationVariant === 'geometric' || annotations.length > 0);
  const primaryReference = config.attachments[0] ?? null;

  const focusPlaceholder =
    params.mode === 'segmentation'
      ? 'e.g. "only the ceramic mugs", "left-to-right cups"'
      : params.mode === 'normals'
        ? 'e.g. "reconstruct wall behind bars"'
        : 'Optional target or constraint…';

  const BottomDock = (
    <>
      <div className="create-tool-block min-w-0">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--wb-muted)]">
              Perception Mode
            </span>
            <span className="rounded bg-[color:var(--wb-well)] px-1.5 py-0.5 font-mono text-[10px] text-[color:var(--wb-muted)]">
              Lossless PNG
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {MODE_OPTIONS.map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant="secondary"
                aria-pressed={params.mode === item.id}
                onClick={() => setParams({ mode: item.id })}
                className="min-w-0 justify-start gap-1.5 px-2.5 aria-pressed:border-[color:var(--wb-accent)] aria-pressed:bg-[color:var(--wb-segment-selected)]"
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </Button>
            ))}
          </div>
        </div>
      </div>
      <PerceptionProviderBanner
        activeProviderId={activeProviderId}
        config={config}
        onApplyNb3={applyNb3Optimal}
        onApplyAgy={applyAgyOptimal}
      />
      <PerceptionSteerableControls
        params={params}
        annotatorVisible={annotatorVisible}
        annotationCount={annotations.length}
        onPatch={setParams}
        onToggleAnnotator={() => setShowAnnotator((open) => !open)}
        onOpenAnnotator={() => setShowAnnotator(true)}
      />
      <div className="flex min-w-0 flex-col gap-1">
        <label
          htmlFor="visual-perception-focus"
          className="text-xs font-medium text-[color:var(--wb-muted)]"
        >
          Focus / Steerable note (optional)
        </label>
        <Input
          id="visual-perception-focus"
          value={params.targetFocus}
          maxLength={320}
          placeholder={focusPlaceholder}
          className="text-xs"
          onChange={(event) => setParams({ targetFocus: event.target.value })}
        />
      </div>
      <details className="recipe-advanced">
        <summary>RGB contract preview</summary>
        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2 font-mono text-[11px] leading-relaxed text-[color:var(--wb-muted)]">
          {compiledContract}
        </pre>
      </details>
    </>
  );

  return (
    <RecipeLayout isGenerating={isGenerating} bottomDock={BottomDock}>
      {annotatorVisible ? (
        <div className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-3">
          <VisualPerceptionAnnotator
            imageSrc={primaryReference?.dataUrl || primaryReference?.sourceUrl || null}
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
