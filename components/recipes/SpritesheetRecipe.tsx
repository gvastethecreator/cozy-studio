import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  IconEyeFilled as GuidesIcon,
  IconLayoutGridFilled as SheetIcon,
  IconPhotoFilled as LookIcon,
  IconTrashFilled as ClearIcon,
} from '@tabler/icons-react';
import { RATIO_MAP } from '../../constants';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { parseSpritesheetGrid } from '../../lib/recipeModules/spritesheet';
import { useModuleMessagesReady, useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import { AdvancedButton, AdvancedGroup, AdvancedPanel, AdvancedRow } from './dock/AdvancedPanel';
import {
  ChoiceTiles,
  ChoiceWord,
  ColorSwatches,
  IconChoice,
  IconSwitch,
} from './dock/dockControls';
import { registerDockMessages } from './dock/i18n/register';
import { DockGroup, DockRow, WorkflowDockLayout } from './dock/WorkflowDockLayout';
import { getRecipeModuleUiModel, getRecipeStringDefault } from './recipeModuleUi';
import { OwnPictureGlyph, DividerGlyph, GridGlyph, ViewGlyph } from './spritesheet/sheetGlyphs';
import { STYLE_SAMPLES } from './spritesheet/sheetSamples';
import { SheetStage } from './spritesheet/SheetStage';

interface SpritesheetRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
}

const { module: SPRITESHEET_MODULE, defaults: SPRITESHEET_DEFAULTS } =
  getRecipeModuleUiModel('spritesheet');

const CONTROL_OPTIONS = {
  view: getRecipeParameterOptions(SPRITESHEET_MODULE, 'view'),
  style: getRecipeParameterOptions(SPRITESHEET_MODULE, 'style'),
  grid: getRecipeParameterOptions(SPRITESHEET_MODULE, 'grid'),
  background: getRecipeParameterOptions(SPRITESHEET_MODULE, 'background'),
  dividers: getRecipeParameterOptions(SPRITESHEET_MODULE, 'dividers'),
};

const DEFAULT_PARAMS = {
  view: getRecipeStringDefault(SPRITESHEET_DEFAULTS, 'view', 'Match Source'),
  style: getRecipeStringDefault(SPRITESHEET_DEFAULTS, 'style', 'Preserve Style'),
  grid: getRecipeStringDefault(SPRITESHEET_DEFAULTS, 'grid', '2x2'),
  background: getRecipeStringDefault(SPRITESHEET_DEFAULTS, 'background', 'Dark Grey'),
  dividers: getRecipeStringDefault(SPRITESHEET_DEFAULTS, 'dividers', 'No Dividers'),
};
const DEFAULT_CUSTOM_COLOR = '#3f3f46';
/** The view of a sheet made from the prompt alone, until the person chooses another. */
const PROMPT_VIEW = 'Front View';

const MODULE_MESSAGES = ['workflow-dock'];

type SheetOption = keyof typeof DEFAULT_PARAMS;
type CellPrompts = Record<number, string>;
type SheetParams = typeof DEFAULT_PARAMS & { customColor: string; cellPrompts: CellPrompts };

const STYLE_TILES = [
  { id: 'Pixel Art (16-bit)', look: 'pixel16' },
  { id: 'Pixel Art (32-bit)', look: 'pixel32' },
  { id: 'Vector Flat', look: 'vector' },
  { id: 'Hand Drawn', look: 'drawn' },
  { id: 'Voxel', look: 'voxel' },
  { id: 'Low Poly 3D', look: 'lowPoly' },
] as const;

/** The named backgrounds, as the person sees them on the stage. */
const BACKGROUND_COLORS: Record<string, string> = {
  'Dark Grey': '#27272a',
  Black: '#000000',
  'Chroma Green': '#00ff00',
  White: '#ffffff',
};
const DIVIDER_COLORS: Record<string, string> = {
  'Red Lines': '#ef4444',
  'Blue Lines': '#3b82f6',
  'Black Lines': '#000000',
  'White Lines': '#ffffff',
};

function readSheetParams(config: ImageGenerationConfig): SheetParams {
  const stored = config.recipeId === 'spritesheet' ? (config.recipeParams ?? {}) : {};
  // A value that is not in its list would stop the run, so it falls back to the default.
  const option = (key: SheetOption) => {
    const value = stored[key];
    return typeof value === 'string' && CONTROL_OPTIONS[key].includes(value)
      ? value
      : DEFAULT_PARAMS[key];
  };
  const cells = stored.cellPrompts;
  return {
    view: option('view'),
    style: option('style'),
    grid: option('grid'),
    background: option('background'),
    dividers: option('dividers'),
    customColor:
      typeof stored.customColor === 'string' && /^#[0-9a-f]{6}$/i.test(stored.customColor)
        ? stored.customColor
        : DEFAULT_CUSTOM_COLOR,
    cellPrompts:
      cells && typeof cells === 'object' && !Array.isArray(cells)
        ? Object.fromEntries(
            Object.entries(cells).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string',
            ),
          )
        : {},
  };
}

const cellsIn = (prompts: CellPrompts, keep: (cell: number) => boolean): CellPrompts =>
  Object.fromEntries(Object.entries(prompts).filter(([cell]) => keep(Number(cell))));

export const SpritesheetRecipe: React.FC<SpritesheetRecipeProps> = ({ config, updateConfig }) => {
  const { t } = useT();
  const messagesReady = useModuleMessagesReady(MODULE_MESSAGES, registerDockMessages);

  const stored = JSON.stringify(readSheetParams(config));
  const params = useMemo(() => JSON.parse(stored) as SheetParams, [stored]);
  useRecipeContextRegistration(updateConfig, 'spritesheet', params);
  const setParams = useCallback(
    (patch: Partial<SheetParams>) => updateConfig('recipeParams', { ...params, ...patch }),
    [params, updateConfig],
  );

  // Prompts of cells that a smaller grid took away. They come back with the larger grid.
  const parked = useRef<{ grid: string; prompts: CellPrompts }>({ grid: '', prompts: {} });
  const [guides, setGuides] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedButton = useRef<HTMLButtonElement>(null);
  if (!messagesReady) return null;

  const source = config.attachments.find((item) => !item.id.startsWith('mask-')) ?? null;
  const sourceSrc = source?.dataUrl || source?.sourceUrl || null;
  const transparent = config.outputBackground === 'transparent';
  const backgroundColor = BACKGROUND_COLORS[params.background] ?? params.customColor.toLowerCase();
  const { gridCols, gridRows } = parseSpritesheetGrid(params.grid);
  const hasCellPrompts = Object.values(params.cellPrompts).some((prompt) => prompt.trim());
  const autoLook = params.view === DEFAULT_PARAMS.view && params.style === DEFAULT_PARAMS.style;
  const changed = params.dividers !== DEFAULT_PARAMS.dividers;

  const setGrid = (grid: string) => {
    const size = parseSpritesheetGrid(grid);
    const count = size.gridCols * size.gridRows;
    const away = parked.current.grid === params.grid ? parked.current.prompts : {};
    const all = { ...away, ...params.cellPrompts };
    parked.current = { grid, prompts: cellsIn(all, (cell) => cell >= count) };
    setParams({ grid, cellPrompts: cellsIn(all, (cell) => cell < count) });
  };
  const closeAdvanced = () => {
    setAdvancedOpen(false);
    advancedButton.current?.focus();
  };
  const viewLabel = (id: string) =>
    id === DEFAULT_PARAMS.view ? t('sheet.view.source') : recipeOptionLabel(id);
  // Without a picture there is nothing to match, so one choice also settles the other.
  const setLook = (patch: { view: string } | { style: string }) => {
    const next = { view: params.view, style: params.style, ...patch };
    if (!source && 'style' in patch && next.view === DEFAULT_PARAMS.view) next.view = PROMPT_VIEW;
    if (!source && 'view' in patch && next.style === DEFAULT_PARAMS.style)
      next.style = STYLE_TILES[0].id;
    setParams(next);
  };
  const groupIcon = { width: 14, height: 14, 'aria-hidden': true } as const;

  return (
    <WorkflowDockLayout
      title={t('create.workflow.title.spritesheet')}
      icon={<SheetIcon width={17} height={17} aria-hidden="true" />}
      stageActions={
        <>
          <IconSwitch
            label={t('sheet.guides')}
            hint={`${t('sheet.guides')} · ${t('sheet.guides.hint')}`}
            pressed={guides}
            onChange={setGuides}
          >
            <GuidesIcon width={18} height={18} aria-hidden="true" />
          </IconSwitch>
          <button
            type="button"
            className="dock-icon-switch"
            aria-label={t('sheet.cells.clear')}
            aria-disabled={!hasCellPrompts || undefined}
            data-tooltip={t(hasCellPrompts ? 'sheet.cells.clear' : 'sheet.cells.clearOff')}
            onClick={() => {
              if (!hasCellPrompts) return;
              parked.current = { grid: '', prompts: {} };
              setParams({ cellPrompts: {} });
            }}
          >
            <ClearIcon width={18} height={18} aria-hidden="true" />
          </button>
        </>
      }
      stage={
        <SheetStage
          cols={gridCols}
          rows={gridRows}
          ratio={RATIO_MAP[config.aspectRatio] || 1}
          fill={transparent ? null : backgroundColor}
          divider={DIVIDER_COLORS[params.dividers] ?? null}
          guides={guides}
          prompts={params.cellPrompts}
          onPrompt={(cell, prompt) =>
            setParams({ cellPrompts: { ...params.cellPrompts, [cell]: prompt } })
          }
        />
      }
      dock={
        <>
          <DockRow>
            <DockGroup name={t('sheet.grid')}>
              <div className="sheet-grids">
                <IconChoice<string>
                  label={t('sheet.grid')}
                  value={params.grid}
                  choices={CONTROL_OPTIONS.grid.map((id) => {
                    const size = parseSpritesheetGrid(id);
                    return {
                      id,
                      label: t('sheet.grid.option', { cols: size.gridCols, rows: size.gridRows }),
                      hint: t('sheet.grid.hint', { count: size.gridCols * size.gridRows }),
                      icon: <GridGlyph cols={size.gridCols} rows={size.gridRows} />,
                    };
                  })}
                  onChange={setGrid}
                />
              </div>
            </DockGroup>
            <DockGroup name={t('recipe.spritesheet.style')}>
              <ChoiceTiles<string>
                label={t('recipe.spritesheet.style')}
                value={params.style}
                choices={[
                  {
                    id: DEFAULT_PARAMS.style,
                    label: t('sheet.style.source'),
                    hint: t(source ? 'sheet.style.sourceHint' : 'sheet.style.needsPicture'),
                    image: sourceSrc,
                    glyph: <OwnPictureGlyph />,
                  },
                  ...STYLE_TILES.map(({ id, look }) => ({
                    id,
                    label: t(`sheet.style.${look}`),
                    hint: recipeOptionLabel(id),
                    image: STYLE_SAMPLES[look],
                  })),
                ]}
                onChange={(style) => setLook({ style })}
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
              <span className="dock-name" data-tooltip={t('sheet.view.hint')}>
                {t('recipe.spritesheet.view')}
              </span>
              <IconChoice<string>
                label={t('recipe.spritesheet.view')}
                value={params.view}
                choices={CONTROL_OPTIONS.view.map((id) => ({
                  id,
                  label: viewLabel(id),
                  icon: <ViewGlyph view={id} />,
                }))}
                onChange={(view) => setLook({ view })}
              />
              <ChoiceWord
                value={params.view}
                words={CONTROL_OPTIONS.view.map((id) => ({ id, label: viewLabel(id) }))}
              />
            </DockGroup>
            <DockGroup>
              <span className="dock-name">{t('recipe.spritesheet.background')}</span>
              <fieldset
                className="sheet-background"
                disabled={transparent}
                data-tooltip={transparent ? t('sheet.background.off') : undefined}
              >
                <ColorSwatches
                  label={t('recipe.spritesheet.background')}
                  anyLabel={t('sheet.background.any')}
                  value={backgroundColor}
                  colors={Object.entries(BACKGROUND_COLORS).map(([id, color]) => ({
                    color,
                    label:
                      id === 'Chroma Green' ? t('sheet.background.green') : recipeOptionLabel(id),
                  }))}
                  onChange={(color) => {
                    const named = Object.entries(BACKGROUND_COLORS).find(
                      ([, value]) => value === color,
                    );
                    setParams(
                      named
                        ? { background: named[0] }
                        : { background: 'Custom', customColor: color },
                    );
                  }}
                />
              </fieldset>
            </DockGroup>
          </DockRow>
        </>
      }
      advanced={
        <AdvancedPanel
          open={advancedOpen}
          changed={changed}
          onClose={closeAdvanced}
          onReset={() => setParams({ dividers: DEFAULT_PARAMS.dividers })}
        >
          <AdvancedGroup title={t('sheet.group.look')} icon={<LookIcon {...groupIcon} />}>
            <AdvancedRow
              label={t('sheet.look')}
              hint={t('sheet.look.hint')}
              value={t(
                !autoLook
                  ? 'sheet.look.chosen'
                  : source
                    ? 'sheet.look.source'
                    : 'sheet.look.needsPicture',
              )}
              auto={{
                active: autoLook,
                onAuto: () => setParams({ view: DEFAULT_PARAMS.view, style: DEFAULT_PARAMS.style }),
              }}
            />
          </AdvancedGroup>
          <AdvancedGroup title={t('sheet.group.sheet')} icon={<SheetIcon {...groupIcon} />}>
            <AdvancedRow
              label={t('recipe.spritesheet.dividers')}
              hint={t('sheet.dividers.hint')}
              value={recipeOptionLabel(params.dividers)}
              auto={{
                active: !changed,
                onAuto: () => setParams({ dividers: DEFAULT_PARAMS.dividers }),
              }}
              stack
            >
              <IconChoice<string>
                label={t('recipe.spritesheet.dividers')}
                value={params.dividers}
                choices={CONTROL_OPTIONS.dividers.map((id) => ({
                  id,
                  label: recipeOptionLabel(id),
                  icon: <DividerGlyph color={DIVIDER_COLORS[id] ?? null} />,
                }))}
                onChange={(dividers) => setParams({ dividers })}
              />
            </AdvancedRow>
            <AdvancedRow
              label={t('sheet.shape')}
              hint={t('sheet.shape.hint')}
              value={config.aspectRatio}
            />
            <AdvancedRow
              label={t('sheet.transparent')}
              hint={t('sheet.transparent.hint')}
              value={t(transparent ? 'sheet.transparent.on' : 'sheet.transparent.off')}
            />
          </AdvancedGroup>
        </AdvancedPanel>
      }
      advancedOpen={advancedOpen}
    />
  );
};
