import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { getRecipeStringParam } from '../../lib/recipeIdentity';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  IconLayoutGridFilled as Grid3X3,
  IconPaletteFilled as Palette,
  IconBucketDroplet as PaintBucket,
  IconEyeFilled as Eye,
  IconArrowsVertical as SeparatorHorizontal,
  IconHash as Hash,
  IconScan as ScanLine,
  IconPencilFilled as Edit3,
  IconX as X,
  IconChevronLeft as ChevronLeft,
} from '@tabler/icons-react';
import type { ImageGenerationConfig, AspectRatio } from '../../types';
import { RATIO_MAP } from '../../constants';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { RecipeLayout } from './RecipeLayout';
import { ControlDropdown, MinimalColorPicker } from './RecipeUI';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import { getRecipeModuleUiModel, getRecipeStringDefault } from './recipeModuleUi';

interface SpritesheetRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onGenerate: (prompt?: string) => void;
  isGenerating?: boolean;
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

function parseGrid(grid: string): [number, number] {
  if (grid.includes('Strip')) return [6, 1];
  const [cols, rows] = grid.split('x').map(Number);
  return [cols, rows];
}

function shouldOpenSpritesheetSidebarByDefault() {
  if (typeof window === 'undefined') return true;
  return window.innerWidth >= 640;
}

function getDividerStyle(dividers: string): string {
  switch (dividers) {
    case 'Red Lines':
      return 'bg-red-500';
    case 'Blue Lines':
      return 'bg-blue-500';
    case 'Black Lines':
      return 'bg-black';
    case 'White Lines':
      return 'bg-white';
    default:
      return 'bg-transparent';
  }
}

function getBackgroundClass(background: string): string {
  if (background.includes('Green')) return 'bg-[#00FF00]';
  if (background === 'White') return 'bg-white';
  if (background === 'Black') return 'bg-black';
  if (background === 'Dark Grey') return 'bg-zinc-800';
  return '';
}

interface SpritesheetSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  onOpen: () => void;
  cellCount: number;
  cellPrompts: Record<number, string>;
  hoveredCell: number | null;
  editingCell: number | null;
  onSetEditingCell: (i: number | null) => void;
  onSetHoveredCell: (i: number | null) => void;
}

function SpritesheetSidebar({
  isOpen,
  onClose,
  onOpen,
  cellCount,
  cellPrompts,
  hoveredCell,
  editingCell,
  onSetEditingCell,
  onSetHoveredCell,
}: SpritesheetSidebarProps) {
  const { t } = useT();
  return (
    <>
      <div
        inert={!isOpen}
        aria-label={t('recipe.spritesheet.cellEditor')}
        className={`
              fixed inset-x-3 z-50 flex max-h-[42vh] flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]/95 shadow-2xl backdrop-blur-xl transition-[color,background-color,border-color,opacity,box-shadow,transform,filter] duration-500 ease-out-expo sm:relative sm:inset-auto sm:z-auto sm:max-h-none sm:flex-shrink-0 sm:bg-[color:var(--wb-well)] sm:rounded-[var(--wb-radius)]
              ${isOpen ? 'translate-y-0 opacity-100 sm:w-72' : 'pointer-events-none translate-y-4 opacity-0 sm:w-0 sm:border-0'}
           `}
        style={{ bottom: 'calc(var(--studio-mobile-dock-height) + 0.75rem)' }}
      >
        <div className="h-14 border-b border-[color:var(--wb-line)] flex items-center px-5 gap-2 bg-[color:color-mix(in_srgb,var(--wb-ink)_2%,transparent)]">
          <Hash width={14} height={14} className="text-[color:var(--wb-accent-ink)]" />
          <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)] tracking-normal">
            {t('recipe.spritesheet.editCells')}
          </span>
          <Button
            variant="ghost"
            type="button"
            aria-label={t('recipe.spritesheet.closeCellEditor')}
            data-icon-action=""
            onClick={onClose}
            className="ml-auto text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
          >
            <X width={14} height={14} />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-2 custom-scrollbar">
          {Array.from({ length: cellCount }).map((_, i) => (
            <Button
              variant="ghost"
              type="button"
              key={i}
              onClick={() => onSetEditingCell(i)}
              onMouseEnter={() => onSetHoveredCell(i)}
              onMouseLeave={() => onSetHoveredCell(null)}
              className={`group w-full p-2.5 text-left rounded-[var(--wb-radius)] border transition-[color,background-color,border-color,opacity,box-shadow,transform] duration-200 cursor-pointer appearance-none
                              ${hoveredCell === i || editingCell === i ? 'bg-accent-tint border-[color:var(--control-edge)]' : 'bg-[color:var(--wb-well)] border-[color:var(--wb-line)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]'}\n                          `}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span
                  className={`text-[length:var(--wbp-label)] font-semibold tracking-normal ${hoveredCell === i || editingCell === i ? 'text-[color:var(--wb-success)]' : 'text-[color:var(--wb-dim)]'}`}
                >
                  {t('recipe.spritesheet.cell', { number: i + 1 })}
                </span>
              </div>
              <div className="text-[length:var(--wbp-label)] text-[color:var(--wb-muted)] truncate h-4">
                {cellPrompts[i] || t('recipe.spritesheet.noPrompt')}
              </div>
            </Button>
          ))}
        </div>
      </div>

      {!isOpen && (
        <Button
          variant="ghost"
          type="button"
          onClick={onOpen}
          style={{ bottom: 'calc(var(--studio-mobile-dock-height) + 0.75rem)' }}
          aria-label={t('recipe.spritesheet.openCellEditor')}
          className="fixed right-3 z-50 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-3 text-[color:var(--wb-muted)] shadow-lg transition-[color,background-color,border-color,opacity,box-shadow,transform] hover:bg-[color:var(--wb-bar)] hover:text-[color:var(--wb-ink)] sm:absolute sm:right-0 sm:top-1/2 sm:-translate-y-1/2 sm:rounded-l-xl sm:p-2"
        >
          <ChevronLeft width={16} height={16} />
        </Button>
      )}
    </>
  );
}

function useSpritesheetRecipeController({
  config,
  updateConfig,
  onGenerate,
  isGenerating = false,
}: SpritesheetRecipeProps) {
  const { t, language } = useT();
  const [params, setParams] = useState(
    () =>
      ({
        ...DEFAULT_PARAMS,
        ...(config.recipeId === 'spritesheet' ? config.recipeParams : {}),
      }) as typeof DEFAULT_PARAMS,
  );

  const [customColor, setCustomColor] = useState(() =>
    getRecipeStringParam(config, 'customColor', '#3f3f46'),
  );
  const [showGuides, setShowGuides] = useState(true);
  const [cellPrompts, setCellPrompts] = useState<Record<number, string>>(
    () => (config.recipeParams?.cellPrompts as Record<number, string>) ?? {},
  );
  const [gridInteraction, setGridInteraction] = useState({
    hoveredCell: null as number | null,
    editingCell: null as number | null,
    isSidebarOpen: shouldOpenSpritesheetSidebarByDefault(),
  });
  const { hoveredCell, editingCell, isSidebarOpen } = gridInteraction;
  const setEditingCell = (val: number | null) =>
    setGridInteraction((prev) => ({ ...prev, editingCell: val }));
  const setHoveredCell = (val: number | null) =>
    setGridInteraction((prev) => ({ ...prev, hoveredCell: val }));
  const setIsSidebarOpen = (val: boolean) =>
    setGridInteraction((prev) => ({ ...prev, isSidebarOpen: val }));
  const cellInputRef = useRef<HTMLTextAreaElement>(null);
  const restoreCellFocus = useRef<number | null>(null);
  const ratioValue = RATIO_MAP[config.aspectRatio] || 1;

  useEffect(() => {
    if (editingCell !== null && cellInputRef.current) cellInputRef.current.focus();
  }, [editingCell]);

  const [gridCols, gridRows] = useMemo(() => parseGrid(params.grid), [params.grid]);

  const recipeParams = useMemo(
    () => ({
      view: params.view,
      style: params.style,
      grid: params.grid,
      background: params.background,
      dividers: params.dividers,
      customColor,
      cellPrompts,
    }),
    [
      cellPrompts,
      customColor,
      params.background,
      params.dividers,
      params.grid,
      params.style,
      params.view,
    ],
  );

  useRecipeContextRegistration(updateConfig, 'spritesheet', recipeParams);

  const availHeightCSS = 'calc(100dvh - var(--studio-chrome-block))';

  const BottomDock = useMemo(
    () => (
      <>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="grid min-w-0 grid-cols-2 gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={() =>
                setParams((p) => ({ ...p, view: 'Front View', style: 'Pixel Art (16-bit)' }))
              }
              className="min-w-0 px-2 py-2"
            >
              {t('recipe.spritesheet.fromPrompt')}
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={() =>
                setParams((p) => ({ ...p, view: 'Match Source', style: 'Preserve Style' }))
              }
              className="min-w-0 px-2 py-2"
            >
              {t('recipe.spritesheet.useSource')}
            </Button>
          </div>
          <label className="flex min-w-0 items-center gap-2 text-xs text-[color:var(--wb-muted)]">
            <Checkbox
              checked={showGuides}
              onCheckedChange={(nextChecked) => setShowGuides(nextChecked)}
            />
            <span className="min-w-0 leading-snug">{t('recipe.spritesheet.showGuides')}</span>
          </label>
        </div>
        <ControlDropdown
          title={t('recipe.spritesheet.view')}
          icon={<Eye width={14} height={14} />}
          label={params.view}
          options={CONTROL_OPTIONS.view}
          onSelect={(v) => setParams((p) => ({ ...p, view: v }))}
        />
        <ControlDropdown
          title={t('recipe.spritesheet.style')}
          icon={<Palette width={14} height={14} />}
          label={params.style}
          options={CONTROL_OPTIONS.style}
          onSelect={(v) => setParams((p) => ({ ...p, style: v }))}
        />
        <ControlDropdown
          title={t('recipe.spritesheet.layout')}
          icon={<Grid3X3 width={14} height={14} />}
          label={params.grid}
          options={CONTROL_OPTIONS.grid}
          onSelect={(v) => {
            const [cols, rows] = parseGrid(v);
            setParams((p) => ({ ...p, grid: v }));
            setCellPrompts((prev) =>
              Object.fromEntries(
                Object.entries(prev).filter(([index]) => Number(index) < cols * rows),
              ),
            );
          }}
        />
        <details className="recipe-advanced">
          <summary>{t('recipe.spritesheet.advanced')}</summary>
          <div className="recipe-advanced-grid">
            <fieldset
              aria-label={t('recipe.spritesheet.background')}
              disabled={config.outputBackground === 'transparent'}
              className="contents disabled:opacity-50"
            >
              <ControlDropdown
                title={t('recipe.spritesheet.background')}
                icon={<PaintBucket width={14} height={14} />}
                label={params.background}
                options={CONTROL_OPTIONS.background}
                onSelect={(v) => setParams((p) => ({ ...p, background: v }))}
              />
              {params.background.includes('Green') ? (
                <p className="px-1 text-xs text-[color:var(--wb-muted)]">
                  {t('recipe.spritesheet.chromaHint')}
                </p>
              ) : null}
              {params.background === 'Custom' && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] tracking-normal pl-1">
                    {t('recipe.spritesheet.hex')}
                  </span>
                  <MinimalColorPicker color={customColor} onChange={setCustomColor} />
                </div>
              )}
            </fieldset>
            <ControlDropdown
              title={t('recipe.spritesheet.dividers')}
              icon={<SeparatorHorizontal width={14} height={14} />}
              label={params.dividers}
              options={CONTROL_OPTIONS.dividers}
              onSelect={(v) => setParams((p) => ({ ...p, dividers: v }))}
            />
          </div>
        </details>
      </>
    ),
    [params, customColor, showGuides, config.outputBackground, t, language],
  );

  const hasDividers = params.dividers !== 'No Dividers';
  const gridContainerStyle = useMemo<React.CSSProperties>(
    () => ({
      aspectRatio: ratioValue,
      width: `min(100%, ${availHeightCSS}, calc(${availHeightCSS} * ${ratioValue}))`,
      maxHeight: availHeightCSS,
      display: 'grid',
      gridTemplateColumns: `repeat(${gridCols}, 1fr)`,
      gridTemplateRows: `repeat(${gridRows}, 1fr)`,
      gap: hasDividers ? '1px' : '0px',
      padding: hasDividers ? '1px' : '0px',
    }),
    [ratioValue, availHeightCSS, gridCols, gridRows, hasDividers],
  );

  return {
    isGenerating,
    BottomDock,
    hasDividers,
    params,
    gridContainerStyle,
    gridCols,
    gridRows,
    setHoveredCell,
    customColor,
    showGuides,
    hoveredCell,
    editingCell,
    cellInputRef,
    restoreCellFocus,
    cellPrompts,
    setCellPrompts,
    setEditingCell,
    config,
  };
}

type SpritesheetRecipeViewModel = ReturnType<typeof useSpritesheetRecipeController>;

function SpritesheetRecipeView({ model }: { model: SpritesheetRecipeViewModel }) {
  const {
    isGenerating,
    BottomDock,
    hasDividers,
    params,
    gridContainerStyle,
    gridCols,
    gridRows,
    setHoveredCell,
    customColor,
    showGuides,
    hoveredCell,
    editingCell,
    cellInputRef,
    restoreCellFocus,
    cellPrompts,
    setCellPrompts,
    setEditingCell,
    config,
  } = model;
  const { t } = useT();

  return (
    <RecipeLayout
      editorLabel={t('recipe.spritesheet.sheetDesign')}
      isGenerating={!!isGenerating}
      bottomDock={BottomDock}
      className="flex min-h-0 flex-col"
    >
      <div className="flex size-full min-h-0 min-w-0 gap-3 sm:gap-6 items-center justify-center relative">
        {/* CANVAS AREA */}
        <div className="flex-1 flex flex-col items-center justify-center relative min-w-0 h-full">
          {/* Auto-Scaling Container */}
          <div
            className={`relative border-2 border-dashed transition-[background-color,border-color,opacity,box-shadow,transform] duration-500 ease-out-expo overflow-hidden shadow-2xl bg-[color:var(--wb-panel)]/30
                        ${hasDividers ? getDividerStyle(params.dividers) : 'border-[color:var(--wb-line)]'}
                    `}
            style={gridContainerStyle}
          >
            {Array.from({ length: gridCols * gridRows }).map((_, i) => (
              <div
                key={i}
                onMouseEnter={() => setHoveredCell(i)}
                onMouseLeave={() => setHoveredCell(null)}
                style={{
                  backgroundColor: params.background === 'Custom' ? customColor : undefined,
                  outline: showGuides ? '1px solid var(--wb-muted)' : undefined,
                  outlineOffset: '-1px',
                }}
                className={`relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden transition-[box-shadow] duration-200 group
                                ${getBackgroundClass(params.background)}
                                ${hoveredCell === i || editingCell === i ? 'ring-2 ring-[color:var(--control-edge)] bg-accent-tint z-10' : 'hover:ring-1 hover:ring-[color:var(--wb-accent)]'}
                            `}
              >
                {editingCell === i ? (
                  <div className="absolute inset-0 z-20 bg-[color:var(--wb-panel)]/95 flex flex-col p-1">
                    <Textarea
                      ref={cellInputRef}
                      value={cellPrompts[i] || ''}
                      onChange={(e) => setCellPrompts((prev) => ({ ...prev, [i]: e.target.value }))}
                      onBlur={() => setEditingCell(null)}
                      aria-label={t('recipe.spritesheet.cellPrompt', { number: i + 1 })}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Escape' ||
                          (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing)
                        ) {
                          e.preventDefault();
                          restoreCellFocus.current = i;
                          setEditingCell(null);
                        }
                      }}
                      placeholder={t('recipe.spritesheet.cell', { number: i + 1 })}
                      className="size-full bg-transparent text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-ink)] resize-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--wb-accent-ink)] placeholder:text-[color:var(--wb-dim)] leading-tight"
                    />
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    type="button"
                    ref={(node) => {
                      if (node && restoreCellFocus.current === i) {
                        restoreCellFocus.current = null;
                        node.focus({ preventScroll: true });
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingCell(i);
                    }}
                    aria-label={t('recipe.spritesheet.editCellPrompt', { number: i + 1 })}
                    className="absolute inset-0 flex cursor-text appearance-none flex-col items-center justify-center border-none bg-transparent p-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--wb-accent-ink)]"
                  >
                    <span
                      className={`text-[length:var(--wbp-label)] font-semibold mb-0.5 rounded bg-[color:var(--wb-panel)] px-1 text-[color:var(--wb-ink)] ${showGuides ? '' : 'sr-only'}`}
                    >
                      {i + 1}
                    </span>
                    {cellPrompts[i] && (
                      <span className="line-clamp-3 max-w-full rounded bg-[color:var(--wb-panel)] px-1 text-xs leading-relaxed text-[color:var(--wb-ink)]">
                        {cellPrompts[i]}
                      </span>
                    )}
                    {hoveredCell === i && !cellPrompts[i] && (
                      <Edit3
                        width={12}
                        height={12}
                        className="rounded bg-[color:var(--wb-panel)] text-[color:var(--wb-ink)]"
                      />
                    )}
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="absolute bottom-2 left-2 right-2 justify-center bg-[color:var(--wb-popover)] border border-[color:var(--wb-line)] px-3 py-2 rounded-[var(--wb-radius)] flex items-center gap-3 shadow-lg pointer-events-none sm:left-auto sm:right-auto sm:justify-start sm:px-4">
            <ScanLine width={16} height={16} className="text-[color:var(--wb-success)]" />
            <div className="flex flex-col">
              <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)] tracking-normal">
                {t('recipe.spritesheet.canvas', { ratio: config.aspectRatio })}
              </span>
              <span className="text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-muted)]">
                {t('recipe.spritesheet.gridSummary', {
                  cols: gridCols,
                  rows: gridRows,
                  dividers: recipeOptionLabel(params.dividers),
                })}
              </span>
            </div>
          </div>
        </div>
      </div>
    </RecipeLayout>
  );
}

export const SpritesheetRecipe: React.FC<SpritesheetRecipeProps> = (props) => {
  const view = useSpritesheetRecipeController(props);
  return <SpritesheetRecipeView model={view} />;
};
