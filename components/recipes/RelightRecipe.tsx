import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconBrightnessUpFilled as BacklightIcon,
  IconBulbFilled as LightIcon,
  IconEyeFilled as EyeIcon,
} from '@tabler/icons-react';
import type { GenerationProviderId } from '../../packages/shared/src';
import {
  GOOGLE_NANO_BANANA_3_MODEL,
  getGoogleImageModelOption,
} from '../../packages/shared/src/googleImageContract';
import {
  RELIGHT_INTENSITY,
  RELIGHT_MAX_VARIANTS,
  RELIGHT_MIN_VARIANTS,
  RELIGHT_PRESETS,
  RELIGHT_PRESET_IDS,
  RELIGHT_SOFTNESS,
  buildRelightPrompt,
  countRelightCalls,
  relightLightZone,
  relightNoteFromPrompt,
  relightParamsFromPreset,
  withRelightNote,
  type RelightPresetId,
} from '../../packages/shared/src/relight';
import type { Job } from '../../packages/shared/src/types';
import type { ImageGenerationConfig, ImageSize } from '../../types';
import { useT } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { useDepthModelStatus } from './depth/DepthModelPanel';
import { closestAspectRatio } from './depth/depthField';
import { depthToRgba, rgbaToPngDataUrl, type RgbaImage } from './depth/depthImage';
import { registerDepthMessages } from './depth/i18n/register';
import { AdvancedButton, AdvancedPanel } from './dock/AdvancedPanel';
import {
  ChoiceTiles,
  ColorSwatches,
  IconChoice,
  IconSwitch,
  LevelBars,
  Stepper,
} from './dock/dockControls';
import { useWorkflowRun } from './dock/useWorkflowRun';
import { DockGroup, DockRow, StageEmpty, WorkflowDockLayout } from './dock/WorkflowDockLayout';
import { WorkflowRunAction, type RunNeed } from './dock/WorkflowRunAction';
import { RecipeControls } from './RecipeWorkbenchContext';
import { registerRelightMessages } from './relight/i18n/register';
import type { LightPosition } from './relight/LightPad';
import { AUTO_RELIEF, RELIEF_LEVELS, RelightAdvanced } from './relight/RelightAdvanced';
import { shadeTiles } from './relight/relightPictures';
import { blurField, normalsFromDepth, shadeRelight } from './relight/relightShading';
import { RelightStage } from './relight/RelightStage';
import { ReliefChip } from './relight/ReliefChip';
import { useRelightLight, useRelightSource } from './relight/useRelight';

type GenerateOptions = {
  preventModal?: boolean;
  useCurrentAttachments?: boolean;
  onJobCreated?: (job: Job) => void;
};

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
  onFileSelect: (files: File[]) => void;
  activeProviderId?: GenerationProviderId;
}

const RELIGHT_PROVIDERS: readonly GenerationProviderId[] = ['google', 'chatgpt', 'dry_run'];
const AUTO_SIZE: ImageSize = '1K';
const GUIDE_SUFFIX = '-light-guide.png';
/** A saved guide can come back in another file type. */
const SAVED_GUIDE = /-light-guide\.[a-z0-9]+$/i;
const LIGHT_COLORS = [
  { color: RELIGHT_PRESETS['golden-hour'].color, id: 'amber' },
  { color: RELIGHT_PRESETS['studio-soft'].color, id: 'white' },
  { color: RELIGHT_PRESETS.moonlight.color, id: 'blue' },
  { color: RELIGHT_PRESETS.neon.color, id: 'magenta' },
] as const;

/** The light of a tile while there is no picture to show it on. */
function presetGlyph(id: RelightPresetId) {
  const { color, lightX, lightY, behind } = RELIGHT_PRESETS[id];
  const style = {
    '--light': color,
    '--light-x': `${50 + lightX * 45}%`,
    '--light-y': `${50 - lightY * 45}%`,
  } as React.CSSProperties;
  return <span className="relight-tile-glyph" data-behind={behind || undefined} style={style} />;
}

export const RelightRecipe: React.FC<RelightRecipeProps> = ({
  config,
  updateConfig,
  onGenerate,
  onFileSelect,
  activeProviderId = 'google',
}) => {
  const { t } = useT();
  const [messagesReady, setMessagesReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void Promise.all([registerRelightMessages(), registerDepthMessages()]).finally(() => {
      if (!cancelled) setMessagesReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const { light, key: lightKey, preset, patch, write } = useRelightLight(config, updateConfig);
  /** Null follows Auto. */
  const [manualRelief, setManualRelief] = useState<number | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [showRelief, setShowRelief] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedButton = useRef<HTMLButtonElement>(null);
  const depthModel = useDepthModelStatus();

  const attachments = config.attachments.filter((item) => !item.id.startsWith('mask-'));
  const attachment = attachments[0] ?? null;
  const sourceSrc = attachment?.dataUrl || attachment?.sourceUrl || null;
  const sourceName = attachment?.name ?? 'image.png';

  const reliefLevel = depthModel.ready ? (manualRelief ?? AUTO_RELIEF) : 0;
  const source = useRelightSource(
    attachment?.id ?? null,
    sourceSrc,
    reliefLevel > 0,
    depthModel.ready,
  );
  const { image, tile, field, reading, loadError, depthError, retryDepth } = source;

  // A loaded recipe brings the whole prompt of its run. Only the person's note goes back in the
  // prompt field, because the instruction is built again from the light.
  const savedNote = relightNoteFromPrompt(config.prompt);
  useEffect(() => {
    if (savedNote !== null) updateConfig('prompt', savedNote);
  }, [savedNote, updateConfig]);

  // Nano Banana 3 keeps identity and framing best; set it once, like Parallax does.
  const isGoogle = activeProviderId === 'google';
  const isNb3 = config.googleImageModel === GOOGLE_NANO_BANANA_3_MODEL;
  const applyNb3 = useCallback(() => {
    updateConfig('googleImageModel', GOOGLE_NANO_BANANA_3_MODEL);
    updateConfig('googleImageOptions', { ...config.googleImageOptions, operation: undefined });
  }, [config.googleImageOptions, updateConfig]);
  const nb3Applied = useRef(false);
  useEffect(() => {
    if (!isGoogle || nb3Applied.current) return;
    nb3Applied.current = true;
    if (!isNb3) applyNb3();
  }, [applyNb3, isGoogle, isNb3]);

  const relief = field ? (RELIEF_LEVELS[reliefLevel] ?? 0) : 0;
  const normals = useMemo(() => {
    if (!image) return null;
    const { width, height } = image;
    const radius = Math.max(1, Math.round(Math.max(width, height) * 0.006));
    return normalsFromDepth(
      field && relief ? blurField(field.values, width, height, radius) : null,
      width,
      height,
      relief,
    );
  }, [field, image, relief]);
  const shaded = useMemo<RgbaImage | null>(() => {
    if (!image || !normals) return null;
    const { width, height } = image;
    return {
      width,
      height,
      data: shadeRelight({ rgba: image.data, width, height, normals, light }),
    };
  }, [image, light, normals]);
  const tiles = useMemo(
    () => (tile ? shadeTiles(tile, relief ? field : null, relief) : null),
    [field, relief, tile],
  );
  const reliefImage = useMemo(
    () => (showRelief && field ? depthToRgba(field) : null),
    [field, showRelief],
  );
  const stageImage = showOriginal ? image : (reliefImage ?? shaded);

  // The guide of a loaded recipe is already a picture. While its light is unchanged it travels
  // again, so the request is the same as the saved one.
  const savedGuide = SAVED_GUIDE.test(attachments[1]?.name ?? '') ? attachments[1] : null;
  const savedGuideId = savedGuide && attachment ? `${attachment.id}:${savedGuide.id}` : null;
  const [loadedGuide, setLoadedGuide] = useState<{ id: string; key: string } | null>(null);
  if (savedGuideId && loadedGuide?.id !== savedGuideId)
    setLoadedGuide({ id: savedGuideId, key: lightKey });
  const reusesGuide =
    savedGuideId !== null &&
    loadedGuide?.id === savedGuideId &&
    loadedGuide.key === lightKey &&
    manualRelief === null;

  const state = useWorkflowRun(t('relight.title'));
  const { begin, clear, onJobCreated } = state;
  const versions = countRelightCalls(config.batchCount || 1);
  // A retry is for the same light, picture and count.
  useEffect(() => clear(), [clear, lightKey, attachment?.id, versions]);

  const relight = (count: number) => {
    if (!attachment || !image || !shaded) return;
    const guide = !light.guide
      ? null
      : reusesGuide && savedGuide
        ? savedGuide
        : {
            id: `relight-guide-${Date.now()}`,
            name: `${sourceName.replace(/\.[a-z0-9]+$/i, '')}${GUIDE_SUFFIX}`,
            dataUrl: rgbaToPngDataUrl(shaded),
            strength: 1,
          };
    begin(count);
    onGenerate(
      // A note typed in the composer travels with the light, never in place of it.
      withRelightNote(buildRelightPrompt(light), config.prompt),
      {
        recipeId: 'relight',
        recipeParams: { ...light },
        batchCount: count,
        aspectRatio: closestAspectRatio(image.width, image.height),
        outputMimeType: 'image/png',
        attachments: guide ? [attachment, guide] : [attachment],
      },
      { preventModal: true, onJobCreated },
    );
  };

  const setPosition = useCallback(
    (next: LightPosition) => {
      setShowRelief(false);
      patch({ lightX: next.x, lightY: next.y });
    },
    [patch],
  );

  if (!messagesReady) return null;

  const providerName = providerBrandChipLabel(activeProviderId);
  const googleModel = getGoogleImageModelOption(config.googleImageModel);
  const isChatgpt = activeProviderId === 'chatgpt';
  const size = config.imageSize ?? AUTO_SIZE;
  const operation = isGoogle && isNb3 ? config.googleImageOptions?.operation : undefined;

  const need: RunNeed | null = !attachment
    ? { text: t('relight.need.image') }
    : loadError
      ? { text: t('relight.error'), detail: loadError }
      : !RELIGHT_PROVIDERS.includes(activeProviderId)
        ? { text: t('relight.need.provider') }
        : operation
          ? {
              text: t('relight.need.operation'),
              detail: t('relight.need.operationHint'),
              fix: { label: t('relight.need.operationFix'), onClick: applyNb3 },
            }
          : !shaded || !source.current
            ? { text: t('relight.need.loading'), busy: true }
            : reading && light.guide
              ? { text: t('relight.need.relief'), busy: true }
              : null;

  const base = RELIGHT_PRESETS[preset];
  const zone = relightLightZone(light);
  const positionText = `${t(`relight.side.${zone.side}`)}, ${t(`relight.height.${zone.height}`)}`;
  const autoPosition = { lightX: base.lightX, lightY: base.lightY };
  const positionAuto = light.lightX === base.lightX && light.lightY === base.lightY;
  const changed =
    !positionAuto ||
    manualRelief !== null ||
    !light.guide ||
    (isGoogle && size !== AUTO_SIZE) ||
    (isGoogle && !isNb3);
  const reset = () => {
    patch({ ...autoPosition, guide: true });
    setManualRelief(null);
    updateConfig('imageSize', AUTO_SIZE);
    if (isGoogle && !isNb3) applyNb3();
  };
  const closeAdvanced = () => {
    setAdvancedOpen(false);
    setShowRelief(false);
    advancedButton.current?.focus();
  };

  const advanced = (
    <AdvancedPanel open={advancedOpen} changed={changed} onClose={closeAdvanced} onReset={reset}>
      <RelightAdvanced
        light={light}
        position={{
          text: positionText,
          auto: { active: positionAuto, onAuto: () => patch(autoPosition) },
          onChange: setPosition,
        }}
        relief={{
          level: reliefLevel,
          auto: { active: manualRelief === null, onAuto: () => setManualRelief(null) },
          onChange: (level) => {
            setShowOriginal(false);
            setManualRelief(level);
          },
          shown: Boolean(reliefImage),
          onShow: (shown) => {
            setShowOriginal(false);
            setShowRelief(shown);
          },
          busy: reading || state.running,
        }}
        model={depthModel}
        onGuideChange={(guide) => patch({ guide })}
        provider={{ name: providerName, isChatgpt }}
        size={{
          value: size,
          used: isGoogle,
          choices: googleModel.sizes,
          auto: {
            active: size === AUTO_SIZE,
            onAuto: () => updateConfig('imageSize', AUTO_SIZE),
          },
          onChange: (next) => updateConfig('imageSize', next),
        }}
        googleModel={
          isGoogle
            ? { name: googleModel.displayName, auto: { active: isNb3, onAuto: applyNb3 } }
            : null
        }
        shape={image ? `${closestAspectRatio(image.width, image.height)} · PNG` : null}
      />
    </AdvancedPanel>
  );

  const dock = (
    <>
      <DockRow>
        <ChoiceTiles
          label={t('relight.preset.label')}
          value={preset}
          changed={light.preset === 'custom'}
          choices={RELIGHT_PRESET_IDS.map((id) => ({
            id,
            label: t(`relight.preset.${id}`),
            image: tiles?.[id] ?? null,
            glyph: presetGlyph(id),
          }))}
          onChange={(id) => {
            setShowOriginal(false);
            write(relightParamsFromPreset(id, light.guide));
          }}
        />
      </DockRow>
      <DockRow>
        <DockGroup>
          <ColorSwatches
            label={t('relight.color')}
            anyLabel={t('relight.color.any')}
            value={light.color}
            colors={LIGHT_COLORS.map(({ color, id }) => ({
              color,
              label: t(`relight.color.${id}`),
            }))}
            onChange={(color) => patch({ color })}
          />
        </DockGroup>
        <DockGroup>
          <IconChoice
            label={t('relight.softness.label')}
            value={light.softness}
            choices={RELIGHT_SOFTNESS.map((id) => ({
              id,
              label: t(`relight.softness.${id}`),
              icon: <span className="relight-shadow-glyph" data-edge={id} aria-hidden="true" />,
            }))}
            onChange={(softness) => patch({ softness })}
          />
          <LevelBars
            label={t('relight.intensity.label')}
            levels={RELIGHT_INTENSITY.map((id) => t(`relight.intensity.${id}`))}
            value={RELIGHT_INTENSITY.indexOf(light.intensity)}
            onChange={(level) => patch({ intensity: RELIGHT_INTENSITY[level] })}
          />
          <IconSwitch
            label={t('relight.behind')}
            hint={t('relight.behind.hint')}
            pressed={light.behind}
            onChange={(behind) => patch({ behind })}
          >
            <BacklightIcon width={18} height={18} aria-hidden="true" />
          </IconSwitch>
        </DockGroup>
        <DockGroup>
          <ReliefChip
            status={depthModel.status}
            failed={depthError}
            onRefresh={depthModel.refresh}
            onRetry={retryDepth}
          />
        </DockGroup>
        <DockGroup>
          <AdvancedButton
            ref={advancedButton}
            open={advancedOpen}
            changed={changed}
            onToggle={() => (advancedOpen ? closeAdvanced() : setAdvancedOpen(true))}
          />
        </DockGroup>
      </DockRow>
    </>
  );

  return (
    <>
      <WorkflowDockLayout
        title={t('relight.title')}
        icon={<LightIcon width={17} height={17} aria-hidden="true" />}
        stageActions={
          image ? (
            <IconSwitch
              label={t('relight.view.original')}
              pressed={showOriginal}
              onChange={setShowOriginal}
            >
              <EyeIcon width={18} height={18} aria-hidden="true" />
            </IconSwitch>
          ) : null
        }
        stage={
          stageImage ? (
            <RelightStage
              image={stageImage}
              light={{ x: light.lightX, y: light.lightY }}
              color={light.color}
              behind={light.behind}
              showMarker={!showOriginal && !reliefImage}
              label={t('relight.stage.label')}
              markerLabel={t('relight.pad.label')}
              markerValue={positionText}
              onLightChange={setPosition}
            />
          ) : attachment && !loadError ? null : (
            <StageEmpty workflow="relight" title={t('relight.empty')} onFiles={onFileSelect} />
          )
        }
        dock={dock}
        advanced={advanced}
        advancedOpen={advancedOpen}
      />
      <RecipeControls compact>
        <Stepper
          label={t('relight.versions')}
          hint={t('relight.versions.hint')}
          value={versions}
          min={RELIGHT_MIN_VARIANTS}
          max={RELIGHT_MAX_VARIANTS}
          onChange={(count) => updateConfig('batchCount', count)}
        />
      </RecipeControls>
      <WorkflowRunAction
        label={t('relight.title')}
        icon={<LightIcon width={15} height={15} aria-hidden="true" />}
        cost={versions}
        costHint={t('dock.run.cost', { count: versions, provider: providerName })}
        need={need}
        state={state}
        onRun={relight}
      />
    </>
  );
};
