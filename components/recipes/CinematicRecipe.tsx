import { Button } from '@/components/ui/button';
import React, { useState, useRef, useMemo, useCallback } from 'react';
import {
  IconMovieFilled as Clapperboard,
  IconVideoFilled as Video,
  IconAperture as Aperture,
  IconMovieFilled as Film,
  IconSunFilled as Sun,
  IconClockFilled as Clock,
  IconCloudRain as CloudRain,
  IconUpload as Upload,
} from '@tabler/icons-react';
import type { Attachment, ImageGenerationConfig } from '../../types';
import { RATIO_MAP } from '../../constants';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { RecipeLayout } from './RecipeLayout';
import { RecipeReferencePreview } from './RecipeReferencePreview';
import { ControlDropdown } from './RecipeUI';
import { QuickStartText } from './QuickStartText';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import {
  getRecipeModuleUiModel,
  getRecipeNumberDefault,
  getRecipeNumberOptions,
  getRecipeStringDefault,
} from './recipeModuleUi';

interface CinematicRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  onFileSelect: (files: File[]) => void;
  onGenerate: (prompt?: string) => void;
  isGenerating: boolean;
}

const { module: CINEMATIC_MODULE, defaults: CINEMATIC_DEFAULTS } =
  getRecipeModuleUiModel('cinematic');

const CONTROL_OPTIONS = {
  genre: getRecipeParameterOptions(CINEMATIC_MODULE, 'genre'),
  tone: getRecipeParameterOptions(CINEMATIC_MODULE, 'tone'),
  lighting: getRecipeParameterOptions(CINEMATIC_MODULE, 'lighting'),
  time: getRecipeParameterOptions(CINEMATIC_MODULE, 'time'),
  weather: getRecipeParameterOptions(CINEMATIC_MODULE, 'weather'),
  movement: getRecipeParameterOptions(CINEMATIC_MODULE, 'movement'),
  lens: getRecipeParameterOptions(CINEMATIC_MODULE, 'lens'),
};

const FRAME_COUNTS = getRecipeNumberOptions(CINEMATIC_MODULE, 'frames');
const SHOT_TYPES = getRecipeParameterOptions(CINEMATIC_MODULE, 'frameShots');

const DEFAULT_PARAMS = {
  frames: getRecipeNumberDefault(CINEMATIC_DEFAULTS, 'frames', 9),
  genre: getRecipeStringDefault(CINEMATIC_DEFAULTS, 'genre', 'Auto-Detect'),
  tone: getRecipeStringDefault(CINEMATIC_DEFAULTS, 'tone', 'Auto-Detect'),
  lighting: getRecipeStringDefault(CINEMATIC_DEFAULTS, 'lighting', 'Auto-Detect'),
  time: getRecipeStringDefault(CINEMATIC_DEFAULTS, 'time', 'Auto-Detect'),
  weather: getRecipeStringDefault(CINEMATIC_DEFAULTS, 'weather', 'Auto-Detect'),
  movement: getRecipeStringDefault(CINEMATIC_DEFAULTS, 'movement', 'Auto-Detect'),
  lens: getRecipeStringDefault(CINEMATIC_DEFAULTS, 'lens', 'Auto-Detect'),
};

// Storyboard panels read best as landscape film frames.
const CINEMATIC_PANEL_ASPECT = 16 / 9;

/** Pick the rows x columns split whose panels come closest to a 16:9 film frame. */
function getCinematicGrid(frames: number, sheetAspect: number) {
  let best = { rows: 1, cols: frames };
  let bestScore = Infinity;
  for (let rows = 1; rows <= frames; rows += 1) {
    if (frames % rows !== 0) continue;
    const cols = frames / rows;
    const score = Math.abs(Math.log((sheetAspect * rows) / cols / CINEMATIC_PANEL_ASPECT));
    // On a tie, the later split has wider panels; keep it.
    if (score <= bestScore + 1e-9) {
      best = { rows, cols };
      bestScore = score;
    }
  }
  return best;
}

function readCinematicParams(config: ImageGenerationConfig) {
  const stored = config.recipeId === 'cinematic' ? (config.recipeParams ?? {}) : {};
  // Params live in the draft, not in mount-only state: a recipe loaded onto the open editor
  // replaces them instead of being overwritten back by the registration effect.
  const merged = { ...DEFAULT_PARAMS, ...stored } as typeof DEFAULT_PARAMS & {
    frameShots?: Record<string, string>;
  };
  return { ...merged, frameShots: merged.frameShots ?? {} };
}

export const CinematicRecipe: React.FC<CinematicRecipeProps> = ({
  config,
  updateConfig,
  updateAttachment,
  onFileSelect,
  onGenerate,
  isGenerating,
}) => {
  const { t, language } = useT();
  const storedKey = JSON.stringify(readCinematicParams(config));
  const stored = useMemo(
    () => JSON.parse(storedKey) as ReturnType<typeof readCinematicParams>,
    [storedKey],
  );
  const { frameShots, ...params } = stored;
  // Picks of panels that a smaller layout took away. They come back with the larger layout.
  const parked = useRef<{ frames: number; shots: Record<string, string> }>({
    frames: 0,
    shots: {},
  });

  const [selectedFrame, setSelectedFrame] = useState(0);
  const activeFrame = Math.min(selectedFrame, params.frames - 1);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const ratioValue = useMemo(() => RATIO_MAP[config.aspectRatio] || 1.777, [config.aspectRatio]);

  const gridLayout = useMemo(
    () => getCinematicGrid(params.frames, ratioValue),
    [params.frames, ratioValue],
  );

  // Hidden panels keep their pick while the editor is open, but only visible panels are sent.
  const visibleFrameShots = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(frameShots).filter(([index]) => Number(index) < params.frames),
      ),
    [frameShots, params.frames],
  );

  const recipeParams = useMemo(
    () => ({
      frames: params.frames,
      rows: gridLayout.rows,
      cols: gridLayout.cols,
      aspectRatio: config.aspectRatio,
      frameShots: visibleFrameShots,
      genre: params.genre,
      tone: params.tone,
      lighting: params.lighting,
      time: params.time,
      weather: params.weather,
      movement: params.movement,
      lens: params.lens,
    }),
    [
      config.aspectRatio,
      gridLayout.cols,
      gridLayout.rows,
      params.frames,
      params.genre,
      params.lens,
      params.lighting,
      params.movement,
      params.time,
      params.tone,
      params.weather,
      visibleFrameShots,
    ],
  );

  useRecipeContextRegistration(updateConfig, 'cinematic', recipeParams);

  const writeParams = useCallback(
    (patch: Record<string, unknown>) => updateConfig('recipeParams', { ...recipeParams, ...patch }),
    [recipeParams, updateConfig],
  );

  const shotsWhere = (shots: Record<string, string>, keep: (index: number) => boolean) =>
    Object.fromEntries(Object.entries(shots).filter(([index]) => keep(Number(index))));
  const handleFrameChange = useCallback(
    (count: number) => {
      const away = parked.current.frames === params.frames ? parked.current.shots : {};
      const all = { ...away, ...frameShots };
      parked.current = { frames: count, shots: shotsWhere(all, (index) => index >= count) };
      writeParams({ frames: count, frameShots: shotsWhere(all, (index) => index < count) });
    },
    [frameShots, params.frames, writeParams],
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter((f: File) => f.type.startsWith('image/'));
    if (files.length > 0) onFileSelect(files);
  };

  const BottomDock = useMemo(
    () => (
      <>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] tracking-normal pl-1">
            {t('recipe.cinematic.layout')}
          </span>
          <div className="grid min-w-0 grid-cols-3 gap-1 p-1 bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] rounded-[var(--wb-radius)] border border-[color:var(--wb-line)]">
            {FRAME_COUNTS.map((count) => (
              <Button
                variant="ghost"
                type="button"
                key={count}
                aria-pressed={params.frames === count}
                onClick={() => handleFrameChange(count)}
                className={`min-h-9 min-w-0 justify-center whitespace-normal px-1 rounded-[var(--wb-radius)] flex items-center gap-1.5 transition-[background-color,color,box-shadow,transform] ${
                  params.frames === count
                    ? 'bg-[color:var(--wb-segment-selected)] text-[color:var(--wb-accent-ink)] ring-1 ring-[color:var(--control-edge)]'
                    : 'text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]'
                }`}
              >
                <span className="text-[length:var(--wbp-label)] font-semibold">
                  {t('recipe.cinematic.sceneCount', { count })}
                </span>
              </Button>
            ))}
          </div>
        </div>

        <div className="h-10 w-px bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] mx-2 hidden xl:block" />

        <div className="grid min-w-0 grid-cols-1 gap-3">
          <ControlDropdown
            title={t('recipe.cinematic.time')}
            icon={<Clock width={14} height={14} />}
            label={params.time}
            options={CONTROL_OPTIONS.time}
            onSelect={(v) => writeParams({ time: v })}
          />
          <ControlDropdown
            title={t('recipe.cinematic.weather')}
            icon={<CloudRain width={14} height={14} />}
            label={params.weather}
            options={CONTROL_OPTIONS.weather}
            onSelect={(v) => writeParams({ weather: v })}
          />
          <ControlDropdown
            title={t('recipe.cinematic.lighting')}
            icon={<Sun width={14} height={14} />}
            label={params.lighting}
            options={CONTROL_OPTIONS.lighting}
            onSelect={(v) => writeParams({ lighting: v })}
          />
        </div>

        <div className="h-10 w-px bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] mx-2 hidden xl:block" />

        <ControlDropdown
          title={t('recipe.cinematic.sceneShot', { index: activeFrame + 1 })}
          icon={<Clapperboard width={14} height={14} />}
          label={frameShots[activeFrame] || t('recipe.option.auto')}
          options={SHOT_TYPES}
          onSelect={(value) => writeParams({ frameShots: { ...frameShots, [activeFrame]: value } })}
        />
        <details className="recipe-advanced">
          <summary>{t('recipe.cinematic.advanced')}</summary>
          <div className="recipe-advanced-grid">
            <ControlDropdown
              title={t('recipe.cinematic.genre')}
              icon={<Film width={14} height={14} />}
              label={params.genre}
              options={CONTROL_OPTIONS.genre}
              onSelect={(v) => writeParams({ genre: v })}
            />
            <ControlDropdown
              title={t('recipe.cinematic.tone')}
              icon={<Aperture width={14} height={14} />}
              label={params.tone}
              options={CONTROL_OPTIONS.tone}
              onSelect={(v) => writeParams({ tone: v })}
            />
            <ControlDropdown
              title={t('recipe.cinematic.camera')}
              icon={<Video width={14} height={14} />}
              label={params.movement}
              options={CONTROL_OPTIONS.movement}
              onSelect={(v) => writeParams({ movement: v })}
            />
            <ControlDropdown
              title={t('recipe.cinematic.lens')}
              icon={<Clapperboard width={14} height={14} />}
              label={params.lens}
              options={CONTROL_OPTIONS.lens}
              onSelect={(v) => writeParams({ lens: v })}
            />
          </div>
        </details>
      </>
    ),
    [params, handleFrameChange, activeFrame, frameShots, t, language],
  );

  return (
    <RecipeLayout
      editorLabel={t('recipe.cinematic.editor')}
      isGenerating={isGenerating}
      bottomDock={BottomDock}
      className="flex min-h-0 flex-col"
    >
      <div
        className="grid h-full min-h-0 place-items-center"
        style={{
          containerType: 'size',
          paddingTop: config.attachments.length ? 'calc(var(--control-height-sm) + 8px)' : 0,
        }}
      >
        <div
          className="relative rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] shadow-2xl transition-[background-color,border-color,box-shadow,transform] duration-500 ease-out-expo group"
          style={{
            aspectRatio: ratioValue,
            width: `min(100cqw, 74vh, ${ratioValue * 100}cqh)`,
          }}
        >
          <RecipeReferencePreview
            attachments={config.attachments}
            updateConfig={updateConfig}
            removeLabel={t('recipe.cinematic.removeReference')}
          />

          <div
            className="pointer-events-none absolute inset-0 grid gap-px overflow-hidden rounded-[var(--wb-radius)] transition-colors duration-500"
            style={{
              gridTemplateColumns: `repeat(${gridLayout.cols}, 1fr)`,
              gridTemplateRows: `repeat(${gridLayout.rows}, 1fr)`,
            }}
          >
            {Array.from({ length: params.frames }).map((_, i) => (
              <Button
                variant="ghost"
                type="button"
                aria-label={t('recipe.cinematic.selectScene', { index: i + 1 })}
                aria-pressed={activeFrame === i}
                onClick={() => setSelectedFrame(i)}
                key={i}
                className="relative min-w-0 bg-[color:color-mix(in_srgb,var(--wb-ink)_3%,transparent)] backdrop-blur-[1px] flex flex-col items-center justify-center border border-[color:var(--wb-line)] group/cell pointer-events-auto aria-pressed:bg-[color:var(--wb-segment-selected)] aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-[color:var(--control-edge)] focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--wb-accent-ink)]"
              >
                <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] group-hover/cell:text-[color:var(--wb-ink)] tracking-normal transition-colors group-aria-pressed/cell:text-[color:var(--wb-accent-ink)] mb-1">
                  {i === 0
                    ? t('recipe.cinematic.start')
                    : i === params.frames - 1
                      ? t('recipe.cinematic.end')
                      : t('recipe.cinematic.scene', { index: i + 1 })}
                </span>
                <span className="text-xs text-[color:var(--wb-muted)]">
                  {recipeOptionLabel(frameShots[i] || 'Auto')}
                </span>
              </Button>
            ))}
          </div>
        </div>
      </div>
    </RecipeLayout>
  );
};
