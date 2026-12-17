import React, { useCallback, useMemo, useRef, useState } from 'react';
import { IconPhotoFilled as SheetIcon, IconUserFilled as CharacterIcon } from '@tabler/icons-react';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { useModuleMessagesReady, useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import { CropGlyph } from './character/characterGlyphs';
import { SHEET_SAMPLES } from './character/characterSamples';
import { AdvancedButton, AdvancedGroup, AdvancedPanel, AdvancedRow } from './dock/AdvancedPanel';
import { ChoiceTiles, ChoiceWord, IconChoice, OptionList } from './dock/dockControls';
import { registerDockMessages } from './dock/i18n/register';
import {
  DockGroup,
  DockRow,
  StageEmpty,
  StagePicture,
  WorkflowDockLayout,
} from './dock/WorkflowDockLayout';
import { getRecipeModuleUiModel, getRecipeStringDefault } from './recipeModuleUi';

interface CharacterSheetRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onFileSelect: (files: File[]) => void;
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

const MODULE_MESSAGES = ['workflow-dock'];

const SHEET_TILES = [
  { id: 'Classic Turnaround', look: 'turnaround' },
  { id: 'Isometric Sheet', look: 'isometric' },
  { id: 'Dynamic Sheet', look: 'action' },
  { id: 'Expression Sheet', look: 'expressions' },
  { id: 'Wireframe Sheet', look: 'wireframe' },
  { id: 'Anatomy Sheet', look: 'anatomy' },
  { id: 'Clothing Layers', look: 'clothes' },
] as const;

const ADVANCED_OPTIONS = ['focus', 'style'] as const;

/** Controls follow the config so restored jobs show their saved values. */
function readSheetParams(config: ImageGenerationConfig) {
  const saved = config.recipeId === 'character' ? (config.recipeParams ?? {}) : {};
  // A value that is not in its list would stop the run, so it falls back to the default.
  const read = (key: SheetParamKey) => {
    const value = saved[key];
    return typeof value === 'string' && CONTROL_OPTIONS[key].includes(value)
      ? value
      : DEFAULT_PARAMS[key];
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
  onFileSelect,
}) => {
  const { t } = useT();
  const messagesReady = useModuleMessagesReady(MODULE_MESSAGES, registerDockMessages);
  const { layout, style, shot, focus } = readSheetParams(config);
  const hasReference = config.attachments.length > 0;
  const recipeParams = useMemo(
    () => ({ layout, style, shot, focus, hasReference }),
    [focus, layout, shot, style, hasReference],
  );
  useRecipeContextRegistration(updateConfig, 'character', recipeParams);
  const setParams = useCallback(
    (patch: Partial<Record<SheetParamKey, string>>) =>
      updateConfig('recipeParams', withCompatibleShot({ ...recipeParams, ...patch })),
    [recipeParams, updateConfig],
  );

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedButton = useRef<HTMLButtonElement>(null);
  if (!messagesReady) return null;

  const source = config.attachments.find((item) => !item.id.startsWith('mask-')) ?? null;
  const sourceSrc = source?.dataUrl || source?.sourceUrl || null;
  const sheet = SHEET_TILES.find((tile) => tile.id === layout) ?? SHEET_TILES[0];
  const shots = getShotOptions(layout);
  const changed = ADVANCED_OPTIONS.some((key) => recipeParams[key] !== DEFAULT_PARAMS[key]);

  const closeAdvanced = () => {
    setAdvancedOpen(false);
    advancedButton.current?.focus();
  };
  const row = (key: (typeof ADVANCED_OPTIONS)[number], label: string, hint: string) => (
    <AdvancedRow
      label={label}
      hint={hint}
      auto={{
        active: recipeParams[key] === DEFAULT_PARAMS[key],
        onAuto: () => setParams({ [key]: DEFAULT_PARAMS[key] }),
      }}
      stack
    >
      <OptionList
        label={label}
        value={recipeParams[key]}
        options={CONTROL_OPTIONS[key].map((id) => ({
          id,
          label:
            key === 'style' && id === DEFAULT_PARAMS.style
              ? t(hasReference ? 'character.style.source' : 'character.style.prompt')
              : recipeOptionLabel(id),
        }))}
        onChange={(value) => setParams({ [key]: value })}
      />
    </AdvancedRow>
  );
  const groupIcon = { width: 14, height: 14, 'aria-hidden': true } as const;

  return (
    <WorkflowDockLayout
      title={t('create.workflow.title.character')}
      icon={<CharacterIcon width={17} height={17} aria-hidden="true" />}
      stage={
        sourceSrc ? (
          <StagePicture src={sourceSrc} label={t('character.picture')} />
        ) : (
          <StageEmpty workflow="character" title={t('character.empty')} onFiles={onFileSelect} />
        )
      }
      dock={
        <>
          <DockRow>
            <DockGroup name={t('recipe.character.sheetType')}>
              <ChoiceTiles<string>
                label={t('recipe.character.sheetType')}
                value={layout}
                choices={SHEET_TILES.map(({ id, look }) => ({
                  id,
                  label: t(`character.sheet.${look}`),
                  hint: t(`character.sheet.${look}Hint`),
                  image: SHEET_SAMPLES[look],
                }))}
                onChange={(next) => setParams({ layout: next })}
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
              <span className="dock-name" data-tooltip={t('character.framing.hint')}>
                {t('recipe.character.framing')}
              </span>
              <IconChoice<string>
                label={t('recipe.character.framing')}
                value={shot}
                choices={CONTROL_OPTIONS.shot.map((id) => ({
                  id,
                  label: recipeOptionLabel(id),
                  icon: <CropGlyph shot={id} />,
                  off: shots.includes(id)
                    ? null
                    : t('character.framing.off', { sheet: t(`character.sheet.${sheet.look}`) }),
                }))}
                onChange={(next) => setParams({ shot: next })}
              />
              <ChoiceWord
                value={shot}
                words={CONTROL_OPTIONS.shot.map((id) => ({ id, label: recipeOptionLabel(id) }))}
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
          onReset={() =>
            setParams(Object.fromEntries(ADVANCED_OPTIONS.map((key) => [key, DEFAULT_PARAMS[key]])))
          }
        >
          <AdvancedGroup
            title={t('character.group.design')}
            icon={<CharacterIcon {...groupIcon} />}
          >
            <AdvancedRow
              label={t('character.identity')}
              hint={t('character.identity.hint')}
              value={t(hasReference ? 'character.identity.picture' : 'character.identity.new')}
            />
            {row('focus', t('recipe.character.detailFocus'), t('character.focus.hint'))}
          </AdvancedGroup>
          <AdvancedGroup title={t('character.group.sheet')} icon={<SheetIcon {...groupIcon} />}>
            {row('style', t('recipe.character.artStyle'), t('character.style.hint'))}
            <AdvancedRow
              label={t('character.background')}
              hint={t('character.background.hint')}
              value={t(
                config.outputBackground === 'transparent'
                  ? 'character.background.transparent'
                  : hasReference
                    ? 'character.background.source'
                    : 'character.background.studio',
              )}
            />
          </AdvancedGroup>
        </AdvancedPanel>
      }
      advancedOpen={advancedOpen}
    />
  );
};
