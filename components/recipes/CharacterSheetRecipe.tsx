import React, { useMemo } from 'react';
import {
  IconLayoutSidebarFilled as Layout,
  IconPaletteFilled as Palette,
  IconCameraFilled as Camera,
  IconUserScan as ScanFace,
} from '@tabler/icons-react';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { RecipeLayout } from './RecipeLayout';
import { RecipeResults } from './RecipeWorkbenchContext';
import { ControlDropdown } from './RecipeUI';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import { getRecipeModuleUiModel, getRecipeStringDefault } from './recipeModuleUi';

interface CharacterSheetRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  isGenerating: boolean;
}

const { module: CHARACTER_MODULE, defaults: CHARACTER_DEFAULTS } =
  getRecipeModuleUiModel('character');

const CONTROL_OPTIONS = {
  layout: getRecipeParameterOptions(CHARACTER_MODULE, 'layout'),
  style: getRecipeParameterOptions(CHARACTER_MODULE, 'style'),
  shot: getRecipeParameterOptions(CHARACTER_MODULE, 'shot'),
  focus: getRecipeParameterOptions(CHARACTER_MODULE, 'focus'),
};

const DEFAULT_PARAMS = {
  layout: getRecipeStringDefault(CHARACTER_DEFAULTS, 'layout', 'Classic Turnaround'),
  style: getRecipeStringDefault(CHARACTER_DEFAULTS, 'style', 'Preserve Source Style'),
  shot: getRecipeStringDefault(CHARACTER_DEFAULTS, 'shot', 'Full Body'),
  focus: getRecipeStringDefault(CHARACTER_DEFAULTS, 'focus', 'General Design'),
};

type SheetParamKey = keyof typeof DEFAULT_PARAMS;

/** Framings each layout instruction can honor. Unlisted layouts accept any framing. */
const LAYOUT_SHOTS: Partial<Record<string, readonly string[]>> = {
  'Classic Turnaround': ['Full Body'],
  'Isometric Sheet': ['Full Body'],
  'Dynamic Sheet': ['Full Body', 'Knee Up'],
  'Expression Sheet': ['Portrait (Headshot)', 'Upper Body'],
};

function getShotOptions(layout: string) {
  const allowed = LAYOUT_SHOTS[layout];
  if (!allowed) return CONTROL_OPTIONS.shot;
  const allowedSet = new Set(allowed);
  return CONTROL_OPTIONS.shot.filter((shot) => allowedSet.has(shot));
}

function withCompatibleShot<T extends Record<SheetParamKey, string>>(params: T): T {
  const shots = getShotOptions(params.layout);
  return shots.includes(params.shot) ? params : { ...params, shot: shots[0] ?? params.shot };
}

/** Controls follow the config so restored jobs show their saved values. */
function readSheetParams(config: ImageGenerationConfig) {
  const saved = config.recipeId === 'character' ? (config.recipeParams ?? {}) : {};
  const read = (key: SheetParamKey) => {
    const value = saved[key];
    return typeof value === 'string' && value ? value : DEFAULT_PARAMS[key];
  };
  return withCompatibleShot({
    layout: read('layout'),
    style: read('style'),
    shot: read('shot'),
    focus: read('focus'),
  });
}

export const CharacterSheetRecipe: React.FC<CharacterSheetRecipeProps> = ({
  config,
  updateConfig,
  isGenerating,
}) => {
  const { t, language } = useT();
  const { layout, style, shot, focus } = readSheetParams(config);
  const hasReference = config.attachments.length > 0;
  const recipeParams = useMemo(
    () => ({ layout, style, shot, focus, hasReference }),
    [focus, layout, shot, style, hasReference],
  );

  useRecipeContextRegistration(updateConfig, 'character', recipeParams);

  const BottomDock = useMemo(() => {
    const select = (key: SheetParamKey) => (value: string) =>
      updateConfig('recipeParams', withCompatibleShot({ ...recipeParams, [key]: value }));
    const shotOptions = getShotOptions(recipeParams.layout);
    return (
      <>
        <ControlDropdown
          title={t('recipe.character.sheetType')}
          icon={<Layout width={14} height={14} />}
          label={recipeParams.layout}
          options={CONTROL_OPTIONS.layout}
          onSelect={select('layout')}
        />
        <div className="w-px h-8 bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] mx-1 hidden sm:block" />
        {shotOptions.length === 1 ? (
          <div className="grid min-w-0 gap-1 px-1 text-[length:var(--wbp-label)]">
            <span className="text-[color:var(--wb-muted)]">{t('recipe.character.framing')}</span>
            <span className="flex min-w-0 items-center gap-2 font-semibold text-[color:var(--wb-ink)]">
              <Camera width={14} height={14} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{recipeOptionLabel(recipeParams.shot)}</span>
            </span>
          </div>
        ) : (
          <ControlDropdown
            title={t('recipe.character.framing')}
            icon={<Camera width={14} height={14} />}
            label={recipeParams.shot}
            options={shotOptions}
            onSelect={select('shot')}
          />
        )}
        <details className="recipe-advanced">
          <summary>{t('recipe.character.advanced')}</summary>
          <div className="recipe-advanced-grid">
            <ControlDropdown
              title={t('recipe.character.detailFocus')}
              icon={<ScanFace width={14} height={14} />}
              label={recipeParams.focus}
              options={CONTROL_OPTIONS.focus}
              onSelect={select('focus')}
            />
            <ControlDropdown
              title={t('recipe.character.artStyle')}
              icon={<Palette width={14} height={14} />}
              label={recipeParams.style}
              options={CONTROL_OPTIONS.style}
              onSelect={select('style')}
            />
          </div>
        </details>
      </>
    );
  }, [recipeParams, updateConfig, t, language]);

  return (
    <RecipeLayout isGenerating={isGenerating} bottomDock={BottomDock}>
      <RecipeResults />
    </RecipeLayout>
  );
};
