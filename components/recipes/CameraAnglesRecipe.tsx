import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconBubbleTextFilled as WordsIcon,
  IconCameraFilled as CameraIcon,
  IconPictureInPictureFilled as PreviewIcon,
  IconRotate as ResetIcon,
  IconViewfinder as PositionIcon,
} from '@tabler/icons-react';
import { getCameraZones } from '../../packages/shared/src/cameraAngles';
import type { ImageGenerationConfig } from '../../types';
import { parseAspectRatio, useCameraViewport } from '../../hooks/useCameraViewport';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { createCameraRecipeParams } from '../../lib/recipeModules/camera';
import { useModuleMessagesReady, useT } from '../../lib/i18n';
import { CozyLoader } from '../CozyMascot';
import { FramingGlyph, HeightGlyph, OrbitGlyph } from './camera/cameraGlyphs';
import { AdvancedButton, AdvancedGroup, AdvancedPanel, AdvancedRow } from './dock/AdvancedPanel';
import { ChoiceTiles, IconChoice, IconSwitch, RangeField } from './dock/dockControls';
import { registerDockMessages } from './dock/i18n/register';
import { DockGroup, DockRow, WorkflowDockLayout } from './dock/WorkflowDockLayout';
import { getRecipeModuleUiModel, getRecipeNumberDefault, getRecipeRange } from './recipeModuleUi';

interface CameraAnglesRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
}

const { module: CAMERA_MODULE, defaults: CAMERA_DEFAULTS } = getRecipeModuleUiModel('camera');
const CAMERA_RANGES = {
  azimuth: getRecipeRange(CAMERA_MODULE, 'azimuth', { min: -180, max: 180, step: 1 }),
  elevation: getRecipeRange(CAMERA_MODULE, 'elevation', { min: -85, max: 85, step: 1 }),
  distance: getRecipeRange(CAMERA_MODULE, 'distance', { min: 20, max: 200, step: 1 }),
};
const CAMERA_RESET = {
  azimuth: getRecipeNumberDefault(CAMERA_DEFAULTS, 'azimuth', 0),
  elevation: getRecipeNumberDefault(CAMERA_DEFAULTS, 'elevation', 0),
  distance: getRecipeNumberDefault(CAMERA_DEFAULTS, 'distance', 100),
};

// One choice per zone of the prompt, at the middle of the zone, so the words and the picture agree.
// The order is a walk around the subject, with the front near the middle.
const SIDES = [
  { id: 'backLeft', azimuth: -135 },
  { id: 'left', azimuth: -90 },
  { id: 'frontLeft', azimuth: -45 },
  { id: 'front', azimuth: 0 },
  { id: 'frontRight', azimuth: 45 },
  { id: 'right', azimuth: 90 },
  { id: 'backRight', azimuth: 135 },
  { id: 'back', azimuth: 180 },
] as const;
const HEIGHTS = [
  { id: 'ground', elevation: -72 },
  { id: 'low', elevation: -40 },
  { id: 'level', elevation: 0 },
  { id: 'high', elevation: 40 },
  { id: 'overhead', elevation: 75 },
] as const;
const FRAMINGS = [
  { id: 'wide', distance: 35, scale: 0.9 },
  { id: 'medium', distance: 100, scale: 1.7 },
  { id: 'close', distance: 150, scale: 2.8 },
  { id: 'detail', distance: 185, scale: 4.6 },
] as const;

type SideId = (typeof SIDES)[number]['id'];

function sideOf(azimuth: number, zone: ReturnType<typeof getCameraZones>['orbit']): SideId {
  const right = azimuth > 0;
  if (zone === 'threeQuarter') return right ? 'frontRight' : 'frontLeft';
  if (zone === 'side') return right ? 'right' : 'left';
  if (zone === 'rearThreeQuarter') return right ? 'backRight' : 'backLeft';
  return zone;
}

const TILE = { width: 176, height: 122 };
/** The tiles follow the height and the framing after the drag, not during it. */
const TILE_DELAY = 180;

// The camera preview keeps the output shape inside this box.
const PREVIEW_BOX = { width: 220, height: 165 };
const previewSize = (aspectRatio: string): React.CSSProperties => {
  const ratio = parseAspectRatio(aspectRatio);
  const width = Math.min(PREVIEW_BOX.width, PREVIEW_BOX.height * ratio);
  return {
    ['--preview-w' as string]: `${Math.round(width)}px`,
    ['--preview-h' as string]: `${Math.round(width / ratio)}px`,
  };
};

const MODULE_MESSAGES = ['workflow-dock'];

export const CameraAnglesRecipe: React.FC<CameraAnglesRecipeProps> = ({ config, updateConfig }) => {
  const messagesReady = useModuleMessagesReady(MODULE_MESSAGES, registerDockMessages);
  // The 3D view mounts with its container, so nothing opens before the texts are ready.
  return messagesReady ? <CameraEditor config={config} updateConfig={updateConfig} /> : null;
};

function CameraEditor({ config, updateConfig }: CameraAnglesRecipeProps) {
  const { t } = useT();
  const saved = config.recipeId === 'camera' ? (config.recipeParams ?? undefined) : undefined;
  const {
    mountRef,
    viewportError,
    stageVersion,
    renderViews,
    cameraState: { azimuth, elevation, distance },
    setAzimuth,
    setElevation,
    setDistance,
  } = useCameraViewport({
    aspectRatio: config.aspectRatio,
    initialState: saved,
    ranges: CAMERA_RANGES,
    labels: { front: t('recipe.camera.front'), back: t('recipe.camera.back') },
  });

  // Parameters this view did not write come from a loaded recipe: the camera goes there.
  const written = useRef(new WeakSet<object>());
  const recipeParams = useMemo(() => {
    const params = createCameraRecipeParams({ azimuth, elevation, distance });
    written.current.add(params);
    return params;
  }, [azimuth, distance, elevation]);
  useRecipeContextRegistration(updateConfig, 'camera', recipeParams);
  useEffect(() => {
    if (!saved || written.current.has(saved)) return;
    written.current.add(saved);
    const { azimuth: side, elevation: height, distance: zoom } = saved;
    if (typeof side === 'number') setAzimuth(side);
    if (typeof height === 'number') setElevation(height);
    if (typeof zoom === 'number') setDistance(zoom);
  }, [saved, setAzimuth, setDistance, setElevation]);

  const [tiles, setTiles] = useState<string[]>([]);
  useEffect(() => {
    if (!stageVersion) return;
    const timer = window.setTimeout(
      () =>
        setTiles(
          renderViews(
            SIDES.map((side) => ({ azimuth: side.azimuth, elevation, distance })),
            TILE.width,
            TILE.height,
          ),
        ),
      TILE_DELAY,
    );
    return () => window.clearTimeout(timer);
  }, [distance, elevation, renderViews, stageVersion]);

  const [showPreview, setShowPreview] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedButton = useRef<HTMLButtonElement>(null);
  const closeAdvanced = () => {
    setAdvancedOpen(false);
    advancedButton.current?.focus();
  };

  const zones = getCameraZones(recipeParams.azimuth, recipeParams.elevation, recipeParams.distance);
  const side = sideOf(recipeParams.azimuth, zones.orbit);
  // -180 and 180 are the same place.
  const sideAzimuth = SIDES.find((item) => item.id === side)!.azimuth;
  const heightElevation = HEIGHTS.find((item) => item.id === zones.height)!.elevation;
  const framingDistance = FRAMINGS.find((item) => item.id === zones.framing)!.distance;
  const onSide =
    recipeParams.azimuth === sideAzimuth ||
    (side === 'back' && Math.abs(recipeParams.azimuth) === sideAzimuth);
  const onHeight = recipeParams.elevation === heightElevation;
  const onFraming = recipeParams.distance === framingDistance;
  const changed = !onSide || !onHeight || !onFraming;
  const atStart =
    recipeParams.azimuth === CAMERA_RESET.azimuth &&
    recipeParams.elevation === CAMERA_RESET.elevation &&
    recipeParams.distance === CAMERA_RESET.distance;
  const groupIcon = { width: 14, height: 14, 'aria-hidden': true } as const;

  return (
    <WorkflowDockLayout
      title={t('create.workflow.title.camera')}
      icon={<CameraIcon width={17} height={17} aria-hidden="true" />}
      stageActions={
        <>
          <IconSwitch
            label={t('recipe.camera.camView')}
            pressed={showPreview}
            onChange={setShowPreview}
          >
            <PreviewIcon width={18} height={18} aria-hidden="true" />
          </IconSwitch>
          <button
            type="button"
            className="dock-icon-switch"
            aria-label={t('recipe.camera.reset')}
            data-tooltip={t('recipe.camera.reset')}
            disabled={atStart}
            onClick={() => {
              setAzimuth(CAMERA_RESET.azimuth);
              setElevation(CAMERA_RESET.elevation);
              setDistance(CAMERA_RESET.distance);
            }}
          >
            <ResetIcon width={18} height={18} aria-hidden="true" />
          </button>
        </>
      }
      stage={
        <div className="camera-stage">
          <div
            ref={mountRef}
            className="camera-stage-view"
            role="img"
            aria-label={t('camera.stage')}
          >
            <div
              className="pip-viewport camera-preview"
              data-off={!showPreview || !stageVersion || Boolean(viewportError) || undefined}
              style={previewSize(config.aspectRatio)}
            />
          </div>
          {viewportError ? (
            <div role="status" className="camera-stage-note">
              <strong>{t('camera.error')}</strong>
              <span>{t('camera.errorHint')}</span>
            </div>
          ) : !stageVersion ? (
            <div role="status" className="camera-stage-note">
              <CozyLoader size={28} />
              <span>{t('camera.loading')}</span>
            </div>
          ) : null}
          <div className="camera-stage-foot">
            {config.attachments.length > 0 ? (
              <span className="is-warning">{t('recipe.camera.imagesIgnored')}</span>
            ) : atStart && stageVersion > 0 && !viewportError ? (
              <span>
                {t('recipe.camera.dragToOrbit')} · {t('recipe.camera.scrollToZoom')}
              </span>
            ) : null}
          </div>
        </div>
      }
      dock={
        <>
          <DockRow>
            <ChoiceTiles<SideId>
              label={t('camera.side')}
              value={side}
              changed={!onSide}
              choices={SIDES.map((item, index) => ({
                id: item.id,
                label: t(`camera.side.${item.id}`),
                image: tiles[index] ?? null,
                glyph: <OrbitGlyph azimuth={item.azimuth} />,
              }))}
              onChange={(id) => setAzimuth(SIDES.find((item) => item.id === id)!.azimuth)}
            />
          </DockRow>
          <DockRow
            end={
              <AdvancedButton
                ref={advancedButton}
                open={advancedOpen}
                changed={changed}
                onToggle={() => (advancedOpen ? closeAdvanced() : setAdvancedOpen(true))}
              />
            }
          >
            <DockGroup>
              <IconChoice
                label={t('camera.height')}
                value={zones.height}
                choices={HEIGHTS.map((item) => ({
                  id: item.id,
                  label: t(`camera.height.${item.id}`),
                  icon: <HeightGlyph elevation={item.elevation} />,
                }))}
                onChange={(id) => setElevation(HEIGHTS.find((item) => item.id === id)!.elevation)}
              />
            </DockGroup>
            <DockGroup>
              <IconChoice
                label={t('camera.framing')}
                value={zones.framing}
                choices={FRAMINGS.map((item) => ({
                  id: item.id,
                  label: t(`camera.framing.${item.id}`),
                  icon: <FramingGlyph scale={item.scale} />,
                }))}
                onChange={(id) => setDistance(FRAMINGS.find((item) => item.id === id)!.distance)}
              />
            </DockGroup>
          </DockRow>
        </>
      }
      advanced={
        <AdvancedPanel
          open={advancedOpen}
          changed={changed}
          onClose={closeAdvanced}
          onReset={() => {
            setAzimuth(sideAzimuth);
            setElevation(heightElevation);
            setDistance(framingDistance);
          }}
        >
          <AdvancedGroup title={t('camera.group.position')} icon={<PositionIcon {...groupIcon} />}>
            <AdvancedRow
              label={t('recipe.camera.orbit')}
              hint={t('camera.orbit.hint')}
              value={t(`camera.side.${side}`)}
              auto={{ active: onSide, onAuto: () => setAzimuth(sideAzimuth) }}
              stack
            >
              <RangeField
                label={t('recipe.camera.orbit')}
                value={recipeParams.azimuth}
                min={CAMERA_RANGES.azimuth.min}
                max={CAMERA_RANGES.azimuth.max}
                unit="°"
                onChange={setAzimuth}
              />
            </AdvancedRow>
            <AdvancedRow
              label={t('recipe.camera.height')}
              hint={t('camera.height.hint')}
              value={t(`camera.height.${zones.height}`)}
              auto={{ active: onHeight, onAuto: () => setElevation(heightElevation) }}
              stack
            >
              <RangeField
                label={t('recipe.camera.height')}
                value={recipeParams.elevation}
                min={CAMERA_RANGES.elevation.min}
                max={CAMERA_RANGES.elevation.max}
                unit="°"
                onChange={setElevation}
              />
            </AdvancedRow>
            <AdvancedRow
              label={t('recipe.camera.zoom')}
              hint={t('camera.zoom.hint')}
              value={t(`camera.framing.${zones.framing}`)}
              auto={{ active: onFraming, onAuto: () => setDistance(framingDistance) }}
              stack
            >
              <RangeField
                label={t('recipe.camera.zoom')}
                value={recipeParams.distance}
                min={CAMERA_RANGES.distance.min}
                max={CAMERA_RANGES.distance.max}
                unit="%"
                onChange={setDistance}
              />
            </AdvancedRow>
          </AdvancedGroup>
          <AdvancedGroup title={t('camera.group.words')} icon={<WordsIcon {...groupIcon} />}>
            {(
              [
                ['recipe.camera.position', recipeParams.hPos],
                ['recipe.camera.angle', recipeParams.vPos],
                ['recipe.camera.framing', recipeParams.framing],
              ] as const
            ).map(([label, words]) => (
              <AdvancedRow key={label} label={t(label)} hint={t('camera.words.hint')} stack>
                <p className="camera-words" lang="en">
                  {words}
                </p>
              </AdvancedRow>
            ))}
          </AdvancedGroup>
        </AdvancedPanel>
      }
      advancedOpen={advancedOpen}
    />
  );
}
