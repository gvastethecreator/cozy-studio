import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconSunFilled as LightIcon,
  IconUserFilled as LikenessIcon,
  IconWandFilled as RemasterIcon,
  IconZoomInFilled as DetailIcon,
} from '@tabler/icons-react';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { useModuleMessagesReady, useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import { AdvancedButton, AdvancedGroup, AdvancedPanel, AdvancedRow } from './dock/AdvancedPanel';
import { ChoiceTiles, OptionList, RangeField } from './dock/dockControls';
import { registerDockMessages } from './dock/i18n/register';
import {
  DockGroup,
  DockRow,
  StageEmpty,
  StagePicture,
  WorkflowDockLayout,
} from './dock/WorkflowDockLayout';
import {
  getRecipeModuleUiModel,
  getRecipeNumberDefault,
  getRecipeRange,
  getRecipeStringDefault,
} from './recipeModuleUi';
import { REMASTER_SAMPLES } from './remaster/remasterSamples';

interface RemasterRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onFileSelect: (files: File[]) => void;
}

const { module: REMASTER_MODULE, defaults: REMASTER_DEFAULTS } = getRecipeModuleUiModel('remaster');

const CONTROL_OPTIONS = {
  style: getRecipeParameterOptions(REMASTER_MODULE, 'style'),
  lighting: getRecipeParameterOptions(REMASTER_MODULE, 'lighting'),
  camera: getRecipeParameterOptions(REMASTER_MODULE, 'camera'),
  anatomy: getRecipeParameterOptions(REMASTER_MODULE, 'anatomy'),
  text: getRecipeParameterOptions(REMASTER_MODULE, 'text'),
  color: getRecipeParameterOptions(REMASTER_MODULE, 'color'),
};

const FIDELITY_RANGE = getRecipeRange(REMASTER_MODULE, 'fidelity', { min: 0, max: 100, step: 1 });

const DEFAULT_PARAMS = {
  style: getRecipeStringDefault(REMASTER_DEFAULTS, 'style', 'Archive Restoration'),
  lighting: getRecipeStringDefault(REMASTER_DEFAULTS, 'lighting', 'Preserve Lighting'),
  camera: getRecipeStringDefault(REMASTER_DEFAULTS, 'camera', 'Preserve Detail'),
  anatomy: getRecipeStringDefault(REMASTER_DEFAULTS, 'anatomy', 'Preserve Geometry and Identity'),
  text: getRecipeStringDefault(REMASTER_DEFAULTS, 'text', 'Keep Original'),
  color: getRecipeStringDefault(REMASTER_DEFAULTS, 'color', 'Preserve Colors'),
  fidelity: getRecipeNumberDefault(REMASTER_DEFAULTS, 'fidelity', 100),
};

const MODULE_MESSAGES = ['workflow-dock'];

type RemasterParams = typeof DEFAULT_PARAMS;
type RemasterOption = Exclude<keyof RemasterParams, 'fidelity'>;

/** Reinterpret releases each preserve control to its correction counterpart. */
const REINTERPRET_PARAMS: Partial<RemasterParams> = {
  style: 'Realistic Reconstruction',
  lighting: 'Lighting Correction',
  camera: 'Texture Enhancement',
  anatomy: 'Fix Anatomy',
  color: 'Color Correction',
  fidelity: 35,
};

type Goal = 'restore' | 'reinterpret';
const GOAL_PARAMS: Record<Goal, Partial<RemasterParams>> = {
  restore: DEFAULT_PARAMS,
  reinterpret: REINTERPRET_PARAMS,
};

const STYLE_TILES = [
  { id: 'Archive Restoration', look: 'archive' },
  { id: 'Realistic Reconstruction', look: 'realistic' },
  { id: 'Cinematic Rendering', look: 'cinematic' },
  { id: 'Pro Digital Art', look: 'digital' },
  { id: 'Analog Film', look: 'film' },
  { id: 'Oil Detail', look: 'oil' },
] as const;

const FIDELITY_BANDS = ['close', 'moderate', 'free'] as const;

const ADVANCED_OPTIONS = ['anatomy', 'text', 'lighting', 'color', 'camera'] as const;

function readRemasterParams(config: ImageGenerationConfig): RemasterParams {
  const stored = config.recipeId === 'remaster' ? (config.recipeParams ?? {}) : {};
  // A value that is not in its list would stop the run, so it falls back to the default.
  const option = (key: RemasterOption) => {
    const value = stored[key];
    return typeof value === 'string' && CONTROL_OPTIONS[key].includes(value)
      ? value
      : DEFAULT_PARAMS[key];
  };
  return {
    style: option('style'),
    lighting: option('lighting'),
    camera: option('camera'),
    anatomy: option('anatomy'),
    text: option('text'),
    color: option('color'),
    fidelity:
      typeof stored.fidelity === 'number'
        ? Math.min(FIDELITY_RANGE.max, Math.max(FIDELITY_RANGE.min, stored.fidelity))
        : DEFAULT_PARAMS.fidelity,
  };
}

export const RemasterRecipe: React.FC<RemasterRecipeProps> = ({
  config,
  updateConfig,
  onFileSelect,
}) => {
  const { t } = useT();
  const messagesReady = useModuleMessagesReady(MODULE_MESSAGES, registerDockMessages);

  const stored = JSON.stringify(readRemasterParams(config));
  const params = useMemo(() => JSON.parse(stored) as RemasterParams, [stored]);
  useRecipeContextRegistration(updateConfig, 'remaster', params);
  const setParams = useCallback(
    (patch: Partial<RemasterParams>) => updateConfig('recipeParams', { ...params, ...patch }),
    [params, updateConfig],
  );

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedButton = useRef<HTMLButtonElement>(null);
  if (!messagesReady) return null;

  const source = config.attachments.find((item) => !item.id.startsWith('mask-')) ?? null;
  const sourceSrc = source?.dataUrl || source?.sourceUrl || null;

  // Fidelity decides what the run does, so it also decides which goal is on.
  const goal: Goal = params.fidelity < 50 ? 'reinterpret' : 'restore';
  const automatic = { ...DEFAULT_PARAMS, ...GOAL_PARAMS[goal] };
  const changed = ADVANCED_OPTIONS.some((key) => params[key] !== automatic[key]);
  const band = params.fidelity >= 80 ? 'close' : params.fidelity >= 50 ? 'moderate' : 'free';

  const closeAdvanced = () => {
    setAdvancedOpen(false);
    advancedButton.current?.focus();
  };
  const row = (key: (typeof ADVANCED_OPTIONS)[number], label: string, hint: string) => (
    <AdvancedRow
      label={label}
      hint={hint}
      auto={{
        active: params[key] === automatic[key],
        onAuto: () => setParams({ [key]: automatic[key] }),
      }}
      stack
    >
      <OptionList
        label={label}
        value={params[key]}
        options={CONTROL_OPTIONS[key].map((id) => ({ id, label: recipeOptionLabel(id) }))}
        onChange={(value) => setParams({ [key]: value })}
      />
    </AdvancedRow>
  );
  const groupIcon = { width: 14, height: 14, 'aria-hidden': true } as const;

  return (
    <WorkflowDockLayout
      title={t('create.workflow.title.remaster')}
      icon={<RemasterIcon width={17} height={17} aria-hidden="true" />}
      stage={
        sourceSrc ? (
          <StagePicture src={sourceSrc} label={t('remaster.picture')} />
        ) : (
          <StageEmpty workflow="remaster" title={t('remaster.empty')} onFiles={onFileSelect} />
        )
      }
      dock={
        <>
          <DockRow>
            <DockGroup name={t('remaster.goal')}>
              <ChoiceTiles<Goal>
                label={t('remaster.goal')}
                value={goal}
                changed={Object.entries(GOAL_PARAMS[goal]).some(
                  ([key, value]) => params[key as keyof RemasterParams] !== value,
                )}
                choices={[
                  {
                    id: 'restore',
                    label: t('remaster.goal.restore'),
                    hint: t('remaster.goal.restoreHint'),
                    image: REMASTER_SAMPLES.restore,
                  },
                  {
                    id: 'reinterpret',
                    label: t('recipe.remaster.reinterpret'),
                    hint: t('remaster.goal.reinterpretHint'),
                    image: REMASTER_SAMPLES.reinterpret,
                  },
                ]}
                onChange={(id) => setParams(GOAL_PARAMS[id])}
              />
            </DockGroup>
            <DockGroup name={t('recipe.remaster.style')}>
              <ChoiceTiles<string>
                label={t('recipe.remaster.style')}
                value={params.style}
                choices={STYLE_TILES.map(({ id, look }) => ({
                  id,
                  label: t(`remaster.style.${look}`),
                  hint: recipeOptionLabel(id),
                  image: REMASTER_SAMPLES[look],
                }))}
                onChange={(style) => setParams({ style })}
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
              <span className="dock-name" data-tooltip={t('remaster.fidelity.hint')}>
                {t('recipe.remaster.fidelity')}
              </span>
              <RangeField
                label={t('recipe.remaster.fidelity')}
                inputLabel={t('recipe.remaster.fidelityValue')}
                value={params.fidelity}
                min={FIDELITY_RANGE.min}
                max={FIDELITY_RANGE.max}
                onChange={(fidelity) => setParams({ fidelity })}
              />
              <span className="dock-word">
                {FIDELITY_BANDS.map((id) => (
                  <span key={id} data-on={id === band || undefined} aria-hidden={id !== band}>
                    {t(`remaster.fidelity.${id}`)}
                  </span>
                ))}
              </span>
            </DockGroup>
          </DockRow>
        </>
      }
      advanced={
        <AdvancedPanel
          open={advancedOpen}
          changed={changed}
          onClose={closeAdvanced}
          onReset={() =>
            setParams(Object.fromEntries(ADVANCED_OPTIONS.map((key) => [key, automatic[key]])))
          }
        >
          <AdvancedGroup
            title={t('remaster.group.likeness')}
            icon={<LikenessIcon {...groupIcon} />}
          >
            {row('anatomy', t('recipe.remaster.correction'), t('remaster.correction.hint'))}
            {row('text', t('recipe.remaster.text'), t('remaster.text.hint'))}
          </AdvancedGroup>
          <AdvancedGroup title={t('remaster.group.look')} icon={<LightIcon {...groupIcon} />}>
            {row('lighting', t('recipe.remaster.lighting'), t('remaster.lighting.hint'))}
            {row('color', t('recipe.remaster.color'), t('remaster.color.hint'))}
          </AdvancedGroup>
          <AdvancedGroup title={t('remaster.group.detail')} icon={<DetailIcon {...groupIcon} />}>
            {row('camera', t('recipe.remaster.detail'), t('remaster.detail.hint'))}
          </AdvancedGroup>
        </AdvancedPanel>
      }
      advancedOpen={advancedOpen}
    />
  );
};
