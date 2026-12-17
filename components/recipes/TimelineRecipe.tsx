import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconClockFilled as TimelineIcon,
  IconLockFilled as LockedIcon,
  IconStack2Filled as OnionIcon,
  IconSunFilled as LightIcon,
  IconUpload as ReplaceIcon,
  IconVideoFilled as MovingIcon,
} from '@tabler/icons-react';
import { FileUploadInput } from '@/components/ui/file-upload';
import { useLatestRef } from '../../hooks/useLatestRef';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { createTimelineRecipeParams } from '../../lib/recipeModules/timeline';
import { useModuleMessagesReady, useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import type { Attachment, ImageGenerationConfig } from '../../types';
import { AdvancedButton, AdvancedGroup, AdvancedPanel, AdvancedRow } from './dock/AdvancedPanel';
import { ChoiceTiles, ChoiceWord, IconChoice, IconSwitch, LevelBars } from './dock/dockControls';
import { registerDockMessages } from './dock/i18n/register';
import {
  DockGroup,
  DockRow,
  StageEmpty,
  StagePicture,
  WorkflowDockLayout,
} from './dock/WorkflowDockLayout';
import { getRecipeModuleUiModel, getRecipeStringDefault } from './recipeModuleUi';
import { FilmStrip } from './timeline/FilmStrip';
import { DirectionGlyph, IntervalGlyph, LightGlyph } from './timeline/timelineGlyphs';
import { focusFramePrompt, useFrameSequence, type TimelineItem } from './useFrameSequence';

interface TimelineRecipeProps {
  workspaceId?: string;
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onFileSelect: (files: File[], replaceId?: string, options?: Pick<Attachment, 'strength'>) => void;
}

const { module: TIMELINE_MODULE, defaults: TIMELINE_DEFAULTS } = getRecipeModuleUiModel('timeline');

const CONTROL_OPTIONS = {
  timeDeltaLabel: getRecipeParameterOptions(TIMELINE_MODULE, 'timeDeltaLabel'),
  motionAmount: getRecipeParameterOptions(TIMELINE_MODULE, 'motionAmount'),
  lightingMode: getRecipeParameterOptions(TIMELINE_MODULE, 'lightingMode'),
};

const DEFAULT_PARAMS = {
  timeDeltaLabel: getRecipeStringDefault(TIMELINE_DEFAULTS, 'timeDeltaLabel', 'Seconds'),
  motionAmount: getRecipeStringDefault(TIMELINE_DEFAULTS, 'motionAmount', 'Subtle'),
  lightingMode: getRecipeStringDefault(TIMELINE_DEFAULTS, 'lightingMode', 'Locked'),
};

const MODULE_MESSAGES = ['workflow-dock'];
const DIRECTIONS = ['backward', 'forward'] as const;
const CAMERA_MODES = ['locked', 'dynamic'] as const;

type TimelineOption = keyof typeof DEFAULT_PARAMS;
type TimelineChoices = typeof DEFAULT_PARAMS & {
  direction: (typeof DIRECTIONS)[number];
  cameraMode: (typeof CAMERA_MODES)[number];
};

/** Hours and years move the light, so it changes with them until the person chooses. */
const automaticLighting = (interval: string) =>
  interval === 'Hours' || interval === 'Years' ? 'Evolving' : DEFAULT_PARAMS.lightingMode;

function readTimelineChoices(config: ImageGenerationConfig): TimelineChoices {
  const stored = config.recipeId === 'timeline' ? (config.recipeParams ?? {}) : {};
  // A value that is not in its list would stop the run, so it falls back to the default.
  const option = (key: TimelineOption) => {
    const value = stored[key];
    return typeof value === 'string' && CONTROL_OPTIONS[key].includes(value)
      ? value
      : DEFAULT_PARAMS[key];
  };
  return {
    direction: stored.direction === 'backward' ? 'backward' : 'forward',
    timeDeltaLabel: option('timeDeltaLabel'),
    cameraMode: stored.cameraMode === 'dynamic' ? 'dynamic' : 'locked',
    motionAmount: option('motionAmount'),
    lightingMode: option('lightingMode'),
  };
}

/** Left and right go through the frames, from the page or from the stage. */
function useTimelineKeyboard(
  items: TimelineItem[],
  active: Attachment | undefined,
  onSelect: (item: TimelineItem) => void,
) {
  const latest = useLatestRef({ items, active, onSelect });
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (
        !step ||
        event.defaultPrevented ||
        document.querySelector('[aria-modal="true"], dialog[open]:not([aria-modal="false"])')
      )
        return;
      // Only page-level focus or focus on the stage steers the sequence, so arrows keep working
      // in tablists, menus, and other widgets.
      const target = event.target;
      if (target instanceof Element && target !== document.body) {
        if (!target.closest('[data-timeline-surface]')) return;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      }
      const { items, active, onSelect } = latest.current;
      const from = active ? items.findIndex((item) => item.src === active.dataUrl) : -1;
      if (from === -1) return;
      event.preventDefault();
      const next = items[from + step];
      if (next) onSelect(next);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [latest]);
}

export const TimelineRecipe: React.FC<TimelineRecipeProps> = ({
  config,
  updateConfig,
  workspaceId,
  onFileSelect,
}) => {
  const { t } = useT();
  const messagesReady = useModuleMessagesReady(MODULE_MESSAGES, registerDockMessages);

  const storedChoices = JSON.stringify(readTimelineChoices(config));
  const choices = useMemo(() => JSON.parse(storedChoices) as TimelineChoices, [storedChoices]);
  const {
    activeImage,
    sessionOrigin,
    sequenceId,
    activeFrame,
    currentRefIndex,
    timelineItems,
    uploadError,
    handleLocalUpload,
    select,
    frames,
  } = useFrameSequence({ config, updateConfig, onFileSelect, workspaceId, recipeId: 'timeline' });

  // A recipe loaded while the view is open brings the place of another frame, so the place is
  // written again when the saved values change.
  const storedParams = JSON.stringify(config.recipeId === 'timeline' ? config.recipeParams : null);
  const anchored = config.attachments.length > 1;
  const recipeParams = useMemo(
    () =>
      createTimelineRecipeParams({
        ...choices,
        currentRefIndex,
        sequenceIndices: timelineItems.map((item) => item.index),
        sequenceId,
        sourceFrameId: activeFrame.sourceFrameId,
        isAnchored: anchored,
      }),
    [
      activeFrame.sourceFrameId,
      anchored,
      choices,
      currentRefIndex,
      sequenceId,
      storedParams,
      timelineItems,
    ],
  );
  useRecipeContextRegistration(updateConfig, 'timeline', recipeParams);
  const setParams = useCallback(
    (patch: Partial<TimelineChoices>) =>
      updateConfig('recipeParams', { ...recipeParams, ...patch }),
    [recipeParams, updateConfig],
  );

  const handleItemClick = useCallback(
    (item: TimelineItem) => {
      select(item.id);
      // Going through the frames also says where the next one goes.
      const from = timelineItems.findIndex((frame) => frame.src === activeImage?.dataUrl);
      const to = timelineItems.findIndex((frame) => frame.src === item.src);
      if (from !== -1 && to !== -1) setParams({ direction: to > from ? 'forward' : 'backward' });
    },
    [activeImage, select, setParams, timelineItems],
  );
  useTimelineKeyboard(timelineItems, activeImage, handleItemClick);

  const [lightChosen, setLightChosen] = useState(false);
  const [onionSkin, setOnionSkin] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedButton = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  if (!messagesReady) return null;

  const { direction, timeDeltaLabel, cameraMode, motionAmount, lightingMode } = choices;
  const forward = direction === 'forward';
  const nextIndex = recipeParams.nextIndex;
  const automatic = automaticLighting(timeDeltaLabel);
  const changed = lightingMode !== automatic;
  const neighbor =
    currentRefIndex === null
      ? undefined
      : timelineItems.find((item) => item.index === currentRefIndex + (forward ? -1 : 1));
  const motionLevel = Math.max(0, CONTROL_OPTIONS.motionAmount.indexOf(motionAmount));

  const setInterval = (next: string) =>
    setParams({
      timeDeltaLabel: next,
      // A light the person chose stays; the automatic one follows the interval.
      ...(!lightChosen && !changed ? { lightingMode: automaticLighting(next) } : {}),
    });
  const resetLight = () => {
    setLightChosen(false);
    setParams({ lightingMode: automatic });
  };
  const closeAdvanced = () => {
    setAdvancedOpen(false);
    advancedButton.current?.focus();
  };
  const groupIcon = { width: 14, height: 14, 'aria-hidden': true } as const;

  const uploadAlert = uploadError ? (
    <span role="alert" className="film-alert">
      {t('recipe.timeline.uploadError', { name: uploadError })}
    </span>
  ) : null;

  return (
    <WorkflowDockLayout
      title={t('create.workflow.title.timeline')}
      icon={<TimelineIcon width={17} height={17} aria-hidden="true" />}
      stageActions={
        activeImage ? (
          <>
            <IconSwitch
              label={t('recipe.timeline.onionSkin')}
              hint={`${t('recipe.timeline.onionSkin')} · ${t('timeline.onion.hint')}`}
              off={neighbor ? null : t('timeline.onion.off')}
              pressed={onionSkin}
              onChange={setOnionSkin}
            >
              <OnionIcon width={18} height={18} aria-hidden="true" />
            </IconSwitch>
            <button
              type="button"
              className="dock-icon-switch"
              aria-label={t('recipe.timeline.replaceKeyframe')}
              data-tooltip={t('timeline.replace.hint')}
              onClick={() => fileInput.current?.click()}
            >
              <ReplaceIcon width={18} height={18} aria-hidden="true" />
            </button>
            <FileUploadInput
              ref={fileInput}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                if (files.length) handleLocalUpload(files);
              }}
              aria-label={t('recipe.timeline.uploadFile')}
              className="hidden"
              accept="image/*"
            />
          </>
        ) : undefined
      }
      stage={
        activeImage ? (
          <div className="film-stage" data-timeline-surface="">
            <div className="film-picture">
              <StagePicture src={activeImage.dataUrl} label={t('recipe.timeline.currentFrame')}>
                {onionSkin && neighbor ? (
                  <img
                    src={neighbor.src}
                    alt={t('recipe.timeline.onionSkin')}
                    className="film-onion"
                    draggable={false}
                  />
                ) : null}
              </StagePicture>
            </div>
            <FilmStrip
              items={timelineItems}
              activeSrc={activeImage.dataUrl}
              originSrc={sessionOrigin?.dataUrl ?? null}
              nextIndex={nextIndex}
              nextLabel={t(forward ? 'timeline.new.after' : 'timeline.new.before')}
              onSelect={handleItemClick}
            >
              <span className="film-now">
                {t('recipe.timeline.frameNumber', { index: currentRefIndex ?? '?' })}
              </span>
              {uploadAlert}
              {frames.hasError ? (
                <span role="alert" className="film-alert">
                  {t('recipe.timeline.loadError')}
                  <button type="button" className="film-action" onClick={frames.retry}>
                    {t('recipe.timeline.retry')}
                  </button>
                </span>
              ) : frames.isLoading ? (
                <span role="status">{t('recipe.timeline.loadingFrames')}</span>
              ) : currentRefIndex === null ? (
                <span role="status">{t('recipe.timeline.cannotPlaceFrame')}</span>
              ) : null}
              <span className="film-count">
                <span>{t('recipe.timeline.frameCount', { count: timelineItems.length })}</span>
                {frames.hasMore ? (
                  <button
                    type="button"
                    className="film-action"
                    disabled={frames.isLoading}
                    onClick={frames.loadMore}
                  >
                    {t('recipe.timeline.loadMoreFrames')}
                  </button>
                ) : null}
              </span>
            </FilmStrip>
          </div>
        ) : (
          <div className="film-stage" data-timeline-surface="">
            <div className="film-picture">
              <StageEmpty
                workflow="timeline"
                title={t('timeline.empty')}
                onFiles={handleLocalUpload}
                action={{
                  label: t('recipe.timeline.createFromPrompt'),
                  onClick: focusFramePrompt,
                }}
              />
            </div>
            {uploadAlert ? <div className="film-head">{uploadAlert}</div> : null}
          </div>
        )
      }
      dock={
        <>
          <DockRow>
            <DockGroup name={t('timeline.direction')}>
              <ChoiceTiles<TimelineChoices['direction']>
                label={t('timeline.direction')}
                value={direction}
                choices={DIRECTIONS.map((id) => ({
                  id,
                  label: t(`timeline.direction.${id}`),
                  hint: t(`timeline.direction.${id}Hint`),
                  glyph: <DirectionGlyph direction={id} />,
                }))}
                onChange={(next) => setParams({ direction: next })}
              />
            </DockGroup>
            <DockGroup name={t(forward ? 'timeline.interval.later' : 'timeline.interval.earlier')}>
              <ChoiceTiles<string>
                label={t('recipe.timeline.interval')}
                value={timeDeltaLabel}
                choices={CONTROL_OPTIONS.timeDeltaLabel.map((id) => ({
                  id,
                  label: recipeOptionLabel(id),
                  glyph: <IntervalGlyph interval={id} />,
                }))}
                onChange={setInterval}
              />
            </DockGroup>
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
              <span className="dock-name" data-tooltip={t('timeline.motion.hint')}>
                {t('recipe.timeline.motion')}
              </span>
              <LevelBars
                label={t('recipe.timeline.motion')}
                levels={CONTROL_OPTIONS.motionAmount.map(recipeOptionLabel)}
                value={motionLevel}
                onChange={(level) =>
                  setParams({ motionAmount: CONTROL_OPTIONS.motionAmount[level]! })
                }
              />
              <ChoiceWord
                value={motionAmount}
                words={CONTROL_OPTIONS.motionAmount.map((id) => ({
                  id,
                  label: recipeOptionLabel(id),
                }))}
              />
            </DockGroup>
            <DockGroup>
              <span className="dock-name">{t('recipe.timeline.camera')}</span>
              <IconChoice<TimelineChoices['cameraMode']>
                label={t('recipe.timeline.camera')}
                value={cameraMode}
                choices={CAMERA_MODES.map((id) => ({
                  id,
                  label: recipeOptionLabel(id),
                  hint: t(`timeline.camera.${id}Hint`),
                  icon:
                    id === 'locked' ? (
                      <LockedIcon width={17} height={17} aria-hidden="true" />
                    ) : (
                      <MovingIcon width={17} height={17} aria-hidden="true" />
                    ),
                }))}
                onChange={(next) => setParams({ cameraMode: next })}
              />
              <ChoiceWord
                value={cameraMode}
                words={CAMERA_MODES.map((id) => ({ id, label: recipeOptionLabel(id) }))}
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
          onReset={resetLight}
        >
          <AdvancedGroup title={t('timeline.group.light')} icon={<LightIcon {...groupIcon} />}>
            <AdvancedRow
              label={t('recipe.timeline.lighting')}
              hint={t('timeline.light.hint')}
              value={recipeOptionLabel(lightingMode)}
              auto={{ active: !changed, onAuto: resetLight }}
              stack
            >
              <IconChoice<string>
                label={t('recipe.timeline.lighting')}
                value={lightingMode}
                choices={CONTROL_OPTIONS.lightingMode.map((id) => ({
                  id,
                  label: recipeOptionLabel(id),
                  icon: <LightGlyph mode={id} />,
                }))}
                onChange={(next) => {
                  setLightChosen(true);
                  setParams({ lightingMode: next });
                }}
              />
            </AdvancedRow>
          </AdvancedGroup>
          <AdvancedGroup
            title={t('timeline.group.sequence')}
            icon={<TimelineIcon {...groupIcon} />}
          >
            <AdvancedRow
              label={t('timeline.follows')}
              hint={t('timeline.follows.hint')}
              value={t(
                !activeImage
                  ? 'timeline.follows.prompt'
                  : anchored
                    ? 'timeline.follows.both'
                    : 'timeline.follows.frame',
              )}
            />
            <AdvancedRow
              label={t('timeline.place')}
              hint={t('timeline.place.hint')}
              value={nextIndex === null ? '?' : String(nextIndex)}
            />
          </AdvancedGroup>
        </AdvancedPanel>
      }
      advancedOpen={advancedOpen}
    />
  );
};
