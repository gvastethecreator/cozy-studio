import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/Slider';
import React, { useCallback, useMemo } from 'react';
import {
  IconSunFilled as Sun,
  IconCameraFilled as Camera,
  IconPaletteFilled as Palette,
  IconDeviceTvFilled as MonitorPlay,
  IconFingerprint as Fingerprint,
  IconTypography as TextIcon,
} from '@tabler/icons-react';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { RecipeLayout } from './RecipeLayout';
import { RecipeResults } from './RecipeWorkbenchContext';
import { ControlDropdown } from './RecipeUI';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import {
  getRecipeModuleUiModel,
  getRecipeNumberDefault,
  getRecipeRange,
  getRecipeStringDefault,
} from './recipeModuleUi';

interface RemasterRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  isGenerating: boolean;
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

type RemasterParams = typeof DEFAULT_PARAMS;

/** Reinterpret releases each preserve control to its correction counterpart. */
const REINTERPRET_PARAMS: Partial<RemasterParams> = {
  style: 'Realistic Reconstruction',
  lighting: 'Lighting Correction',
  camera: 'Texture Enhancement',
  anatomy: 'Fix Anatomy',
  color: 'Color Correction',
  fidelity: 35,
};

function readRemasterParams(config: ImageGenerationConfig): RemasterParams {
  const stored = config.recipeId === 'remaster' ? (config.recipeParams ?? {}) : {};
  const text = (key: Exclude<keyof RemasterParams, 'fidelity'>) => {
    const value = stored[key];
    return typeof value === 'string' ? value : DEFAULT_PARAMS[key];
  };
  return {
    style: text('style'),
    lighting: text('lighting'),
    camera: text('camera'),
    anatomy: text('anatomy'),
    text: text('text'),
    color: text('color'),
    fidelity: typeof stored.fidelity === 'number' ? stored.fidelity : DEFAULT_PARAMS.fidelity,
  };
}

export const RemasterRecipe: React.FC<RemasterRecipeProps> = ({
  config,
  updateConfig,
  isGenerating,
}) => {
  const { t, language } = useT();
  const stored = readRemasterParams(config);
  const params = useMemo(
    () => ({
      style: stored.style,
      lighting: stored.lighting,
      camera: stored.camera,
      anatomy: stored.anatomy,
      text: stored.text,
      color: stored.color,
      fidelity: stored.fidelity,
    }),
    [
      stored.anatomy,
      stored.camera,
      stored.color,
      stored.fidelity,
      stored.lighting,
      stored.style,
      stored.text,
    ],
  );

  useRecipeContextRegistration(updateConfig, 'remaster', params);

  const setParams = useCallback(
    (patch: Partial<RemasterParams>) => updateConfig('recipeParams', { ...params, ...patch }),
    [params, updateConfig],
  );

  const restoresSource = Object.entries(DEFAULT_PARAMS).every(
    ([key, value]) => params[key as keyof RemasterParams] === value,
  );
  const reinterpretsSource = Object.entries(REINTERPRET_PARAMS).every(
    ([key, value]) => params[key as keyof RemasterParams] === value,
  );
  const BottomDock = useMemo(
    () => (
      <>
        <div className="create-tool-block min-w-0">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              type="button"
              aria-pressed={restoresSource}
              onClick={() => setParams(DEFAULT_PARAMS)}
              className="min-w-0 flex-1 px-3 py-2 aria-pressed:bg-[color:var(--wb-segment-selected)]"
            >
              {t('recipe.remaster.restoreSafely')}
            </Button>
            <Button
              variant="secondary"
              type="button"
              aria-pressed={reinterpretsSource}
              onClick={() => setParams(REINTERPRET_PARAMS)}
              className="min-w-0 flex-1 px-3 py-2 aria-pressed:bg-[color:var(--wb-segment-selected)]"
            >
              {t('recipe.remaster.reinterpret')}
            </Button>
          </div>
          <p className="mt-2 break-words text-xs text-[color:var(--wb-muted)]">
            {recipeOptionLabel(params.anatomy)} · {recipeOptionLabel(params.text)} ·{' '}
            {recipeOptionLabel(params.lighting)} · {recipeOptionLabel(params.color)} ·{' '}
            {recipeOptionLabel(params.camera)}. {t('recipe.remaster.summaryHint')}
          </p>
        </div>
        <div className="flex w-full min-w-0 flex-col gap-2">
          <div className="flex flex-wrap justify-between gap-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
            <span>{t('recipe.remaster.creativeFreedom')}</span>
            <span>{t('recipe.remaster.faithful')}</span>
          </div>
          <label className="flex items-center justify-between gap-2 text-xs">
            {t('recipe.remaster.fidelity')}
            <Input
              type="number"
              min={FIDELITY_RANGE.min}
              max={FIDELITY_RANGE.max}
              step={FIDELITY_RANGE.step}
              aria-label={t('recipe.remaster.fidelityValue')}
              value={params.fidelity}
              onChange={(event) => {
                if (!Number.isFinite(event.currentTarget.valueAsNumber)) return;
                setParams({
                  fidelity: Math.max(
                    FIDELITY_RANGE.min,
                    Math.min(FIDELITY_RANGE.max, event.currentTarget.valueAsNumber),
                  ),
                });
              }}
              className="w-16 rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-1"
            />
          </label>
          <Slider
            min={FIDELITY_RANGE.min}
            max={FIDELITY_RANGE.max}
            step={FIDELITY_RANGE.step}
            value={params.fidelity}
            aria-label={t('recipe.remaster.fidelity')}
            className=""
            onValueChange={(nextValue) => setParams({ fidelity: Math.trunc(nextValue) })}
          />
        </div>
        <div className="w-full min-w-0">
          <ControlDropdown
            title={t('recipe.remaster.style')}
            icon={<MonitorPlay width={14} height={14} />}
            label={params.style}
            options={CONTROL_OPTIONS.style}
            onSelect={(v) => setParams({ style: v })}
          />
        </div>
        <details className="recipe-advanced">
          <summary>{t('recipe.remaster.advanced')}</summary>
          <div className="recipe-advanced-grid">
            <ControlDropdown
              title={t('recipe.remaster.lighting')}
              icon={<Sun width={14} height={14} />}
              label={params.lighting}
              options={CONTROL_OPTIONS.lighting}
              onSelect={(v) => setParams({ lighting: v })}
            />
            <ControlDropdown
              title={t('recipe.remaster.correction')}
              icon={<Fingerprint width={14} height={14} />}
              label={params.anatomy}
              options={CONTROL_OPTIONS.anatomy}
              onSelect={(v) => setParams({ anatomy: v })}
            />
            <ControlDropdown
              title={t('recipe.remaster.text')}
              icon={<TextIcon width={14} height={14} />}
              label={params.text}
              options={CONTROL_OPTIONS.text}
              onSelect={(v) => setParams({ text: v })}
            />
            <ControlDropdown
              title={t('recipe.remaster.color')}
              icon={<Palette width={14} height={14} />}
              label={params.color}
              options={CONTROL_OPTIONS.color}
              onSelect={(v) => setParams({ color: v })}
            />
            <ControlDropdown
              title={t('recipe.remaster.detail')}
              icon={<Camera width={14} height={14} />}
              label={params.camera}
              options={CONTROL_OPTIONS.camera}
              onSelect={(v) => setParams({ camera: v })}
            />
          </div>
        </details>
      </>
    ),
    [params, setParams, restoresSource, reinterpretsSource, t, language],
  );

  return (
    <RecipeLayout isGenerating={isGenerating} bottomDock={BottomDock}>
      <RecipeResults />
    </RecipeLayout>
  );
};
