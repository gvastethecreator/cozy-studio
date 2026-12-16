import { Slider } from '@/components/ui/Slider';
import { Button } from '@/components/ui/button';
import { RecipeControls } from './RecipeWorkbenchContext';
import React, { useMemo } from 'react';
import {
  IconRefresh as RotateCw,
  IconArrowUp as ArrowUpFromLine,
  IconZoomInFilled as ZoomIn,
  IconEyeFilled as Eye,
  IconAxisX as Move3d,
  IconPointerFilled as MousePointer2,
} from '@tabler/icons-react';
import type { ImageGenerationConfig } from '../../types';
import { parseAspectRatio, useCameraViewport } from '../../hooks/useCameraViewport';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { createCameraRecipeParams } from '../../lib/recipeModules/camera';
import { formatPercent, useT } from '../../lib/i18n';
import { RecipeLayout } from './RecipeLayout';
import { getRecipeModuleUiModel, getRecipeNumberDefault, getRecipeRange } from './recipeModuleUi';

interface CameraAnglesRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  isGenerating: boolean;
}

const { module: CAMERA_MODULE, defaults: CAMERA_DEFAULTS } = getRecipeModuleUiModel('camera');
const CAMERA_RANGES = {
  azimuth: getRecipeRange(CAMERA_MODULE, 'azimuth', { min: -180, max: 180, step: 1 }),
  elevation: getRecipeRange(CAMERA_MODULE, 'elevation', { min: -85, max: 85, step: 1 }),
  distance: getRecipeRange(CAMERA_MODULE, 'distance', { min: 20, max: 200, step: 1 }),
};
// The camera-view preview keeps the output aspect ratio inside a 240×180 box.
const PIP_BOX = { width: 240, height: 180 };
const pipSize = (aspectRatio: string): React.CSSProperties => {
  const ratio = parseAspectRatio(aspectRatio);
  const width = ratio >= PIP_BOX.width / PIP_BOX.height ? PIP_BOX.width : PIP_BOX.height * ratio;
  return {
    ['--pip-w' as string]: `${Math.round(width)}px`,
    ['--pip-h' as string]: `${Math.round(width / ratio)}px`,
  };
};

const CAMERA_RESET = {
  azimuth: getRecipeNumberDefault(CAMERA_DEFAULTS, 'azimuth', 0),
  elevation: getRecipeNumberDefault(CAMERA_DEFAULTS, 'elevation', 0),
  distance: getRecipeNumberDefault(CAMERA_DEFAULTS, 'distance', 100),
};

interface CameraAnglesInfoPanelProps {
  hPos: string;
  vPos: string;
  framing: string;
}

function CameraAnglesInfoPanel({ hPos, vPos, framing }: CameraAnglesInfoPanelProps) {
  const { t } = useT();
  return (
    <>
      {/* Output Stats */}
      <div className="shrink-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-5 shadow-xl">
        <div className="flex items-center gap-3 mb-3">
          <div className="p-2 bg-cyan-500/10 rounded-[var(--wb-radius)]">
            <Eye width={14} height={14} className="text-[color:var(--wb-info)]" />
          </div>
          <div>
            <h3 className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)] tracking-normal">
              {t('recipe.camera.virtualFraming')}
            </h3>
            <p className="text-[length:var(--wbp-label)] text-[color:var(--wb-muted)] font-bold">
              {t('recipe.camera.virtualFramingHint')}
            </p>
          </div>
        </div>
        <div className="p-3 bg-[color:var(--wb-well)] rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] space-y-2">
          <p className="text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-ink)] leading-relaxed">
            <span
              aria-hidden="true"
              className="mr-1.5 inline-block size-2 rounded-full align-middle bg-[color:var(--wb-info)]"
            />
            {t('recipe.camera.position')}: {hPos}
          </p>
          <p className="text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-ink)] leading-relaxed">
            <span
              aria-hidden="true"
              className="mr-1.5 inline-block size-2 rounded-full align-middle bg-[color:var(--wb-danger)]"
            />
            {t('recipe.camera.angle')}: {vPos}
          </p>
          <p className="text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-ink)] leading-relaxed">
            <span
              aria-hidden="true"
              className="mr-1.5 inline-block size-2 rounded-full align-middle bg-[color:var(--wb-warning)]"
            />
            {t('recipe.camera.framing')}: {framing}
          </p>
        </div>
      </div>
    </>
  );
}

/** Re-angling an existing image is New view's job; attached images do not reach Camera View. */
function NewViewHint({ hasImages }: { hasImages: boolean }) {
  const { t } = useT();
  return (
    <p
      className={`flex min-w-0 flex-wrap items-center gap-x-1.5 text-[length:var(--wbp-label)] ${hasImages ? 'text-[color:var(--wb-warning)]' : 'text-[color:var(--wb-muted)]'}`}
    >
      <span className="cursor-help" data-tooltip={t('recipe.camera.newViewTooltip')}>
        {hasImages ? t('recipe.camera.imagesIgnored') : t('recipe.camera.newViewHint')}
      </span>
      <a
        href="#recipe-new-view"
        data-tooltip={t('recipe.camera.newViewTooltip')}
        className="font-medium text-[color:var(--wb-accent-ink)] underline-offset-2 hover:underline"
      >
        {t('recipe.camera.newViewLink')}
      </a>
    </p>
  );
}

export const CameraAnglesRecipe: React.FC<CameraAnglesRecipeProps> = ({
  config,
  updateConfig,
  isGenerating,
}) => {
  const { t, language } = useT();
  const hasImages = config.attachments.length > 0;
  const {
    mountRef,
    viewportError,
    cameraState: { azimuth, elevation, distance },
    setAzimuth,
    setElevation,
    setDistance,
  } = useCameraViewport({
    aspectRatio: config.aspectRatio,
    initialState: config.recipeId === 'camera' ? (config.recipeParams ?? undefined) : undefined,
    ranges: CAMERA_RANGES,
    labels: { front: t('recipe.camera.front'), back: t('recipe.camera.back') },
  });

  const recipeParams = useMemo(
    () => createCameraRecipeParams({ azimuth, elevation, distance }),
    [azimuth, distance, elevation],
  );
  const { hPos, vPos, framing } = recipeParams;

  useRecipeContextRegistration(updateConfig, 'camera', recipeParams);

  const handleResetCamera = () => {
    setAzimuth(CAMERA_RESET.azimuth);
    setElevation(CAMERA_RESET.elevation);
    setDistance(CAMERA_RESET.distance);
  };

  const BottomDock = useMemo(
    () => (
      <div className="flex w-full min-w-0 flex-col gap-4">
        <NewViewHint hasImages={hasImages} />
        <div className="min-w-0 space-y-2">
          <div className="flex justify-between gap-2 text-[length:var(--wbp-label)] font-normal tracking-normal text-[color:var(--wb-muted)]">
            <div className="flex min-w-0 items-center gap-2">
              <RotateCw width={12} height={12} className="shrink-0 text-[color:var(--wb-info)]" />{' '}
              {t('recipe.camera.orbit')}
            </div>
            <span className="shrink-0 text-[color:var(--wb-info)] font-mono">
              {Math.round(azimuth)}°
            </span>
          </div>
          <Slider
            min={CAMERA_RANGES.azimuth.min}
            max={CAMERA_RANGES.azimuth.max}
            step={CAMERA_RANGES.azimuth.step}
            value={azimuth}
            aria-label={t('recipe.camera.orbit')}
            className=""
            onValueChange={(nextValue) => setAzimuth(Math.trunc(nextValue))}
          />
        </div>

        <div className="min-w-0 space-y-2">
          <div className="flex justify-between gap-2 text-[length:var(--wbp-label)] font-normal tracking-normal text-[color:var(--wb-muted)]">
            <div className="flex min-w-0 items-center gap-2">
              <ArrowUpFromLine
                width={12}
                height={12}
                className="shrink-0 text-[color:var(--wb-danger)]"
              />{' '}
              {t('recipe.camera.height')}
            </div>
            <span className="shrink-0 text-[color:var(--wb-danger)] font-mono">
              {Math.round(elevation)}°
            </span>
          </div>
          <Slider
            min={CAMERA_RANGES.elevation.min}
            max={CAMERA_RANGES.elevation.max}
            step={CAMERA_RANGES.elevation.step}
            value={elevation}
            aria-label={t('recipe.camera.height')}
            className=""
            onValueChange={(nextValue) => setElevation(Math.trunc(nextValue))}
          />
        </div>

        <div className="min-w-0 space-y-2">
          <div className="flex justify-between gap-2 text-[length:var(--wbp-label)] font-normal tracking-normal text-[color:var(--wb-muted)]">
            <div className="flex min-w-0 items-center gap-2">
              <ZoomIn width={12} height={12} className="shrink-0 text-[color:var(--wb-warning)]" />{' '}
              {t('recipe.camera.zoom')}
            </div>
            <span className="shrink-0 text-[color:var(--wb-warning)] font-mono">
              {formatPercent(distance)}
            </span>
          </div>
          <Slider
            min={CAMERA_RANGES.distance.min}
            max={CAMERA_RANGES.distance.max}
            step={CAMERA_RANGES.distance.step}
            value={distance}
            aria-label={t('recipe.camera.zoom')}
            className=""
            onValueChange={(nextValue) => setDistance(Math.trunc(nextValue))}
          />
        </div>
      </div>
    ),
    [azimuth, elevation, distance, hasImages, setAzimuth, setElevation, setDistance, t, language],
  );

  return (
    <RecipeLayout
      editorLabel={t('recipe.camera.editor')}
      isGenerating={isGenerating}
      bottomDock={BottomDock}
      className="flex min-h-0 flex-col"
    >
      <div className="custom-scrollbar flex h-full min-h-0 min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain lg:flex-row lg:gap-6 lg:overflow-hidden">
        {/* LEFT: THREE.JS VIEWPORT */}
        <div className="relative flex min-h-[320px] min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[radial-gradient(120%_90%_at_50%_28%,var(--wb-panel)_0%,var(--wb-well)_100%)] sm:min-h-100 lg:min-h-0">
          {/* Viewport Overlay Controls */}
          <div className="absolute top-6 left-6 z-20 flex flex-col gap-2 pointer-events-none">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] backdrop-blur-sm">
              <Move3d width={12} height={12} className="text-[color:var(--wb-info)]" />
              <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)] tracking-normal">
                {t('recipe.camera.orbitAndZoom')}
              </span>
            </div>
            <div className="flex flex-col gap-1 text-[length:var(--wbp-label)] font-mono text-[color:var(--wb-muted)] bg-[color:var(--wb-well)] p-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)]">
              <span className="text-[color:var(--wb-info)]">
                {t('recipe.camera.orbit')}: {Math.round(azimuth)}°
              </span>
              <span className="text-[color:var(--wb-danger)]">
                {t('recipe.camera.height')}: {Math.round(elevation)}°
              </span>
              <span className="text-[color:var(--wb-warning)]">
                {t('recipe.camera.zoom')}: {formatPercent(distance)}
              </span>
            </div>
          </div>

          {/* CANVAS CONTAINER */}
          <div ref={mountRef} className="flex-1 size-full relative touch-none group">
            <div
              style={pipSize(config.aspectRatio)}
              className="pip-viewport absolute right-3 top-3 z-30 hidden h-[calc(var(--pip-h)*0.6)] w-[calc(var(--pip-w)*0.6)] overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[radial-gradient(120%_100%_at_50%_30%,var(--wb-panel)_0%,var(--wb-well)_100%)] shadow-lg pointer-events-none sm:block lg:right-6 lg:top-6 lg:h-[var(--pip-h)] lg:w-[var(--pip-w)]"
            >
              <div className="absolute top-0 left-0 px-2 py-0.5 bg-[color:var(--wb-well)] text-[color:var(--wb-info)] text-[length:var(--wbp-label)] font-semibold tracking-normal">
                {t('recipe.camera.camView')}
              </div>
            </div>

            {viewportError ? (
              <div
                role="status"
                className="absolute inset-0 z-40 grid place-items-center bg-[color:var(--wb-panel)] p-6 text-center text-sm text-[color:var(--wb-ink)]"
              >
                {viewportError}
              </div>
            ) : null}
            {/* Instruction Overlay */}
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] border border-[color:var(--wb-line)] backdrop-blur-sm text-[color:var(--wb-muted)] text-[length:var(--wbp-label)] font-semibold pointer-events-none hidden items-center gap-3 sm:flex">
              <span className="flex items-center gap-1.5">
                <MousePointer2 width={12} height={12} className="text-[color:var(--wb-ink)]" />{' '}
                {t('recipe.camera.dragToOrbit')}
              </span>
              <span className="w-px h-3 bg-[color:var(--wb-line)]" />
              <span className="flex items-center gap-1.5">
                <ZoomIn width={12} height={12} className="text-[color:var(--wb-ink)]" />{' '}
                {t('recipe.camera.scrollToZoom')}
              </span>
            </div>
          </div>
        </div>

        <RecipeControls>
          <div className="flex w-full min-h-0 min-w-0 shrink-0 flex-col gap-4">
            <Button
              variant="secondary"
              type="button"
              onClick={handleResetCamera}
              className=" self-start px-3 py-2"
            >
              {t('recipe.camera.reset')}
            </Button>
            <details className="recipe-advanced">
              <summary>{t('recipe.camera.details')}</summary>
              <CameraAnglesInfoPanel hPos={hPos} vPos={vPos} framing={framing} />
            </details>
          </div>
        </RecipeControls>
      </div>
    </RecipeLayout>
  );
};
