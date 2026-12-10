import { FileUploadInput } from '@/components/ui/file-upload';
import { Button } from '@/components/ui/button';
import { getRecipeStringParam } from '../../lib/recipeIdentity';
import React, { useState, useEffect, useRef, useMemo, useCallback, useContext } from 'react';
import {
  IconClockFilled as Clock,
  IconPlayerSkipBack as StepBack,
  IconPlayerSkipBackFilled as StepBackFilled,
  IconPlayerSkipForward as StepForward,
  IconPlayerSkipForwardFilled as StepForwardFilled,
  IconLockFilled as Lock,
  IconVideoFilled as Video,
  IconPlayerSkipForwardFilled as FastForward,
  IconPlayerSkipBackFilled as Rewind,
  IconHourglassFilled as Hourglass,
  IconMovieFilled as Film,
  IconUpload as Upload,
  IconStack2Filled as Layers,
  IconActivity as Activity,
  IconSunFilled as Sun,
} from '@tabler/icons-react';
import { AnimatePresence } from '../../lib/gsapMotion';
import type { Attachment, ImageGenerationConfig, GeneratedImageWithConfig } from '../../types';
import type { CatalogImage } from '../../packages/shared/src';
import { RATIO_MAP } from '../../constants';
import { RecipeLayout } from './RecipeLayout';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { ControlDropdown } from './RecipeUI';
import { QuickStartText } from './QuickStartText';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { buildGeneratedImageContextAttachment } from '../../hooks/useGenerationConfig';
import { useLazyRef } from '../../hooks/useLazyRef';
import { useLatestRef } from '../../hooks/useLatestRef';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { createTimelineRecipeParams } from '../../lib/recipeModules/timeline';
import { getRecipeNumberParam, hasRecipeIdentity } from '../../lib/recipeIdentity';
import { materializeCatalogEntryImageWithConfig } from '../../lib/studioCatalogImageAdapter';
import { getRecipeParameterOptions } from '../../lib/recipeModules';
import { getRecipeModuleUiModel, getRecipeStringDefault } from './recipeModuleUi';
import { useT } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';

interface TimelineRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  onFileSelect: (files: File[], replaceId?: string, options?: Pick<Attachment, 'strength'>) => void;
  onGenerate: (prompt?: string) => void;
  isGenerating: boolean;
  onSelectImage?: (image: GeneratedImageWithConfig) => void;
}

const { module: TIMELINE_MODULE, defaults: TIMELINE_DEFAULTS } = getRecipeModuleUiModel('timeline');

const DEFAULT_DIRECTION = getRecipeStringDefault(TIMELINE_DEFAULTS, 'direction', 'forward');
const DEFAULT_TIME_DELTA_LABEL = getRecipeStringDefault(
  TIMELINE_DEFAULTS,
  'timeDeltaLabel',
  'Seconds',
);
const DEFAULT_CAMERA_MODE = getRecipeStringDefault(TIMELINE_DEFAULTS, 'cameraMode', 'locked');
const DEFAULT_MOTION_AMOUNT = getRecipeStringDefault(TIMELINE_DEFAULTS, 'motionAmount', 'Subtle');
const DEFAULT_LIGHTING_MODE = getRecipeStringDefault(TIMELINE_DEFAULTS, 'lightingMode', 'Locked');

const TIME_DELTA_LABEL_OPTIONS = getRecipeParameterOptions(TIMELINE_MODULE, 'timeDeltaLabel');
const TIME_OPTIONS = (
  TIME_DELTA_LABEL_OPTIONS.length > 0 ? TIME_DELTA_LABEL_OPTIONS : [DEFAULT_TIME_DELTA_LABEL]
).map((label) => ({
  label,
}));

const MOTION_OPTIONS = getRecipeParameterOptions(TIMELINE_MODULE, 'motionAmount');
const LIGHTING_OPTIONS = getRecipeParameterOptions(TIMELINE_MODULE, 'lightingMode');
const EVOLVING_LIGHTING_MODE = 'Evolving';
const LIGHTING_SHIFT_INTERVALS = new Set(['Hours', 'Years']);

function useTimelineCatalogFrames() {
  const { history } = useContext(RecipeWorkbenchContext);
  const entries = history?.entries;
  const scopeKey = history?.scopeKey;
  const hydrateDetail = history?.hydrateDetail;
  const [failedDetail, setFailedDetail] = useState<{ id: string; scopeKey?: string } | null>(null);
  // A catalog refresh resets entries to summaries. Frame details do not change, so keep them
  // and the frame indices stay known across refreshes.
  const detailCache = useLazyRef(() => new Map<string, CatalogImage>());
  const timelineEntries = useMemo(
    () =>
      (entries ?? []).flatMap((entry) => {
        if (entry.recipeId !== 'timeline') return [];
        if (entry.detailLevel === 'detail') {
          detailCache.current.set(entry.id, entry);
          return [entry];
        }
        return [detailCache.current.get(entry.id) ?? entry];
      }),
    [detailCache, entries],
  );
  const pendingId = timelineEntries.find((entry) => entry.detailLevel !== 'detail')?.id;
  const detailFailed =
    !!pendingId && failedDetail?.id === pendingId && failedDetail.scopeKey === scopeKey;

  // Entries are a dependency because a refresh discards an in-flight detail without changing
  // pendingId; running again on the new entries keeps hydration from stalling.
  useEffect(() => {
    if (!pendingId || !hydrateDetail || detailFailed) return;
    let active = true;
    void hydrateDetail(pendingId).catch(() => {
      if (active) setFailedDetail({ id: pendingId, scopeKey });
    });
    return () => {
      active = false;
    };
  }, [detailFailed, entries, hydrateDetail, pendingId, scopeKey]);

  const images = useMemo(
    () =>
      timelineEntries
        .filter((entry) => entry.detailLevel === 'detail')
        .map(materializeCatalogEntryImageWithConfig),
    [timelineEntries],
  );

  return {
    images,
    isLoading: Boolean(history?.isLoading || pendingId),
    hasError: Boolean(history?.error || detailFailed),
    hasMore: history?.hasMore ?? false,
    loadMore: () => void history?.loadMore().catch(() => undefined),
    retry: () => {
      setFailedDetail(null);
      if (history?.error) void history.refresh().catch(() => undefined);
    },
  };
}

type TimelineItem = {
  id: string;
  src: string;
  thumbnail: string;
  index: number;
  isOrigin: boolean;
  isGenerated: boolean;
  originalObj: GeneratedImageWithConfig | null;
};

function useTimelineKeyboard(
  timelineItems: TimelineItem[],
  activeImage: Attachment | undefined,
  handleItemClick: (item: TimelineItem) => void,
) {
  const timelineItemsRef = useLatestRef(timelineItems);
  const activeImageRef = useLatestRef(activeImage);
  const handleItemClickRef = useLatestRef(handleItemClick);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        document.querySelector('[aria-modal="true"], dialog[open]:not([aria-modal="false"])')
      )
        return;
      // Only page-level focus or focus on the Timeline stage/strip steers the sequence, so
      // arrows keep working in tablists, menus, and other widgets.
      const target = e.target;
      if (target instanceof Element && target !== document.body) {
        if (!target.closest('[data-timeline-surface]')) return;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      }
      const items = timelineItemsRef.current;
      const active = activeImageRef.current;
      if (items.length === 0 || !active) return;
      const currentIndex = items.findIndex((item) => item.src === active.dataUrl);
      if (currentIndex === -1) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentIndex > 0) handleItemClickRef.current(items[currentIndex - 1]);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (currentIndex < items.length - 1) handleItemClickRef.current(items[currentIndex + 1]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeImageRef, handleItemClickRef, timelineItemsRef]);
}

interface TimelineBottomDockProps {
  hasFrames: boolean;
  direction: 'forward' | 'backward';
  timeDelta: { label: string };
  motionAmount: string;
  lightingMode: string;
  cameraMode: 'locked' | 'dynamic';
  isOnionSkinEnabled: boolean;
  onSetDirection: (d: 'forward' | 'backward') => void;
  onSetTimeDelta: (opt: { label: string }) => void;
  onSetMotionAmount: (v: string) => void;
  onSetLightingMode: (v: string) => void;
  onSetCameraMode: (mode: 'locked' | 'dynamic') => void;
  onToggleOnionSkin: () => void;
}

function TimelineBottomDock({
  hasFrames,
  direction,
  timeDelta,
  motionAmount,
  lightingMode,
  cameraMode,
  isOnionSkinEnabled,
  onSetDirection,
  onSetTimeDelta,
  onSetMotionAmount,
  onSetLightingMode,
  onSetCameraMode,
  onToggleOnionSkin,
}: TimelineBottomDockProps) {
  const { t } = useT();
  return (
    <>
      {/* GROUP 1: SEQUENCE */}
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] tracking-normal pl-1">
          {t('recipe.timeline.sequence')}
        </span>
        <div className="flex min-w-0 items-center p-1 bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] relative">
          <div
            className={`absolute inset-y-1 w-1/2 bg-[color:var(--wb-segment-selected)] border border-[color:var(--border)] rounded-[var(--wb-radius)] motion-safe:transition-transform motion-safe:duration-300 ${direction === 'forward' ? 'translate-x-full' : 'translate-x-0'}`}
          />
          <Button
            variant="ghost"
            type="button"
            disabled={!hasFrames}
            onClick={() => onSetDirection('backward')}
            aria-pressed={direction === 'backward'}
            className={`relative min-w-0 flex-1 justify-center px-2 py-2 flex items-center gap-1.5 rounded-[var(--wb-radius)] transition-colors ${direction === 'backward' ? 'text-[color:var(--wb-accent-ink)]' : 'text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]'}`}
          >
            {direction === 'backward' ? (
              <StepBackFilled width={14} height={14} className="shrink-0" />
            ) : (
              <StepBack width={14} height={14} className="shrink-0" />
            )}
            <span className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal">
              {t('recipe.timeline.previous')}
            </span>
          </Button>
          <Button
            variant="ghost"
            type="button"
            disabled={!hasFrames}
            onClick={() => onSetDirection('forward')}
            aria-pressed={direction === 'forward'}
            className={`relative min-w-0 flex-1 justify-center px-2 py-2 flex items-center gap-1.5 rounded-[var(--wb-radius)] transition-colors ${direction === 'forward' ? 'text-[color:var(--wb-accent-ink)]' : 'text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]'}`}
          >
            <span className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal">
              {t('recipe.timeline.next')}
            </span>
            {direction === 'forward' ? (
              <StepForwardFilled width={14} height={14} className="shrink-0" />
            ) : (
              <StepForward width={14} height={14} className="shrink-0" />
            )}
          </Button>
        </div>
      </div>

      <div className="h-8 w-px bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] mx-2 hidden sm:block" />

      {/* GROUP 2: TIME */}
      <ControlDropdown
        title={t('recipe.timeline.interval')}
        icon={<Hourglass width={14} height={14} />}
        label={timeDelta.label}
        options={TIME_OPTIONS.map((o) => o.label)}
        onSelect={(l) => {
          const opt = TIME_OPTIONS.find((o) => o.label === l);
          if (opt) onSetTimeDelta(opt);
        }}
      />

      <div className="h-8 w-px bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] mx-2 hidden sm:block" />

      {/* GROUP 3: PHYSICS (Motion & Light) */}
      <details className="recipe-advanced">
        <summary>{t('recipe.timeline.continuityDetails')}</summary>
        <div className="recipe-advanced-grid">
          <ControlDropdown
            title={t('recipe.timeline.motion')}
            icon={<Activity width={14} height={14} />}
            label={motionAmount}
            options={MOTION_OPTIONS}
            onSelect={onSetMotionAmount}
          />
          <ControlDropdown
            title={t('recipe.timeline.lighting')}
            icon={<Sun width={14} height={14} />}
            label={lightingMode}
            options={LIGHTING_OPTIONS}
            onSelect={onSetLightingMode}
          />
        </div>
      </details>

      <div className="h-8 w-px bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] mx-2 hidden sm:block" />

      {/* GROUP 4: CAMERA & VIEW */}
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] tracking-normal pl-1">
            {t('recipe.timeline.camera')}
          </span>
          <Button
            variant="ghost"
            type="button"
            aria-pressed={cameraMode === 'dynamic'}
            onClick={() => onSetCameraMode(cameraMode === 'locked' ? 'dynamic' : 'locked')}
            className={`flex h-(--control-height) w-full min-w-0 items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-3 transition-colors ${cameraMode === 'dynamic' ? 'bg-[var(--accent-tint)] text-[color:var(--wb-ink)]' : 'bg-transparent text-[color:var(--wb-muted)]'}`}
          >
            {cameraMode === 'locked' ? (
              <Lock width={14} height={14} className="shrink-0" />
            ) : (
              <Video width={14} height={14} className="shrink-0" />
            )}
            <span className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal">
              {recipeOptionLabel(cameraMode)}
            </span>
          </Button>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] tracking-normal pl-1">
            {t('recipe.timeline.view')}
          </span>
          <Button
            variant="ghost"
            type="button"
            onClick={onToggleOnionSkin}
            aria-pressed={isOnionSkinEnabled}
            data-tooltip={t('recipe.timeline.onionSkinTooltip')}
            className={`flex h-(--control-height) w-full min-w-0 items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-3 transition-colors ${isOnionSkinEnabled ? 'bg-[var(--accent-tint)] text-[color:var(--wb-ink)]' : 'bg-transparent text-[color:var(--wb-muted)]'}`}
          >
            <Layers width={14} height={14} className="shrink-0" />
            <span className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal">
              {t('recipe.timeline.onionSkin')}
            </span>
          </Button>
        </div>
      </div>
    </>
  );
}

interface TimelineCanvasProps {
  activeImage: Attachment | undefined;
  onionSkinSrc: string | null;
  direction: 'forward' | 'backward';
  currentRefIndex: number | null;
  ratioValue: number;
  timelineItems: TimelineItem[];
  sessionOrigin: Attachment | null;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  itemRefs: React.MutableRefObject<Map<string, HTMLButtonElement>>;
  onLocalUpload: (files: File[]) => void;
  onItemClick: (item: TimelineItem) => void;
  frameStatus: React.ReactNode;
}

function TimelineCanvas({
  activeImage,
  onionSkinSrc,
  direction,
  currentRefIndex,
  ratioValue,
  timelineItems,
  sessionOrigin,
  scrollContainerRef,
  itemRefs,
  onLocalUpload,
  onItemClick,
  frameStatus,
}: TimelineCanvasProps) {
  const { t } = useT();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter((f: File) => f.type.startsWith('image/'));
    if (files.length > 0) onLocalUpload(files as File[]);
  };

  return (
    <>
      {/* Main Viewport */}
      <div
        data-timeline-surface
        className="flex-1 w-full flex items-center justify-center min-h-0 relative"
      >
        <div
          className="relative rounded-[var(--wb-radius)] overflow-hidden border border-[color:var(--wb-line)] shadow-2xl bg-[color:var(--wb-panel)]"
          style={{
            aspectRatio: ratioValue,
            width: `min(86vw, 72vh, calc((100dvh - var(--studio-chrome-block)) * ${ratioValue}))`,
            maxWidth: '100%',
            maxHeight: '100%',
          }}
        >
          {activeImage ? (
            <>
              <img
                src={activeImage.dataUrl}
                alt={t('recipe.timeline.currentFrame')}
                className="size-full object-contain opacity-100 relative z-10"
              />
              {onionSkinSrc && (
                <img
                  src={onionSkinSrc}
                  className="absolute inset-0 size-full object-contain z-20 pointer-events-none mix-blend-screen opacity-40"
                  style={{ filter: 'grayscale(100%) brightness(1.2)' }}
                  alt={t('recipe.timeline.onionSkin')}
                />
              )}
              <div className="absolute inset-0 z-30 flex items-center justify-between px-8 pointer-events-none">
                <div
                  className={`p-4 rounded-full bg-[color:var(--wb-panel)]/60 border border-[color:var(--wb-line)] transition-[opacity,transform] duration-500 ${direction === 'backward' ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-10'}`}
                >
                  <Rewind width={32} height={32} className="text-[color:var(--wb-accent-ink)]" />
                </div>
                <div
                  className={`p-4 rounded-full bg-[color:var(--wb-panel)]/60 border border-[color:var(--wb-line)] transition-[opacity,transform] duration-500 ${direction === 'forward' ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-10'}`}
                >
                  <FastForward
                    width={32}
                    height={32}
                    className="text-[color:var(--wb-accent-ink)]"
                  />
                </div>
              </div>
              <div className="absolute top-4 left-1/2 -translate-x-1/2 max-w-[calc(100%-2rem)] px-3 py-1.5 bg-[color:var(--wb-panel)]/60 rounded-2xl border border-[color:var(--wb-line)] flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 whitespace-nowrap backdrop-blur-md z-30">
                <span className="text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-muted)]">
                  {t('recipe.timeline.frameNumber', { index: currentRefIndex ?? '?' })}
                </span>
                <div className="size-1 bg-[color:var(--wb-line)] rounded-full" />
                <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-accent-ink)] tracking-normal">
                  {direction === 'forward'
                    ? t('recipe.timeline.nextFrame')
                    : t('recipe.timeline.previousFrame')}
                </span>
              </div>
              <Button
                variant="ghost"
                type="button"
                aria-label={t('recipe.timeline.replaceKeyframe')}
                onClick={() => fileInputRef.current?.click()}
                className="absolute bottom-4 right-4 z-30 p-2 rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)]/60 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] transition-colors pointer-events-auto border border-[color:var(--wb-line)] flex items-center gap-2"
              >
                <span className="text-[length:var(--wbp-label)] font-bold hidden sm:block">
                  {t('recipe.timeline.replace')}
                </span>
                <Upload width={14} height={14} />
              </Button>
              <FileUploadInput
                ref={fileInputRef}
                onChange={(e) =>
                  e.target.files && onLocalUpload(Array.from(e.target.files) as File[])
                }
                aria-label={t('recipe.timeline.uploadFile')}
                className="hidden"
                accept="image/*"
              />
            </>
          ) : (
            <div className="flex size-full min-h-0 flex-col items-center justify-center gap-3 overflow-y-auto p-4">
              <Button
                variant="ghost"
                type="button"
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className="group flex h-auto w-full shrink-0 cursor-pointer flex-col items-center justify-center gap-3 bg-[color:color-mix(in_srgb,var(--wb-ink)_2%,transparent)] transition-colors hover:bg-[color:color-mix(in_srgb,var(--wb-ink)_6%,transparent)] appearance-none border-none p-0 m-0"
              >
                <div className="size-20 rounded-full bg-[color:var(--wb-panel)] border border-[color:var(--wb-line)] flex items-center justify-center group-hover:scale-110 transition-transform shadow-2xl">
                  <Clock
                    width={32}
                    height={32}
                    className="text-[color:var(--wb-dim)] group-hover:text-[color:var(--wb-accent-ink)]"
                  />
                </div>
                <QuickStartText
                  title={t('recipe.timeline.addFirstKeyframe')}
                  subtitle={t('recipe.timeline.addFirstKeyframeHint')}
                  maxTitleFontSize={20}
                />
              </Button>
              <FileUploadInput
                ref={fileInputRef}
                onChange={(e) =>
                  e.target.files && onLocalUpload(Array.from(e.target.files) as File[])
                }
                aria-label={t('recipe.timeline.uploadFile')}
                className="hidden"
                accept="image/*"
              />
              <Button
                variant="secondary"
                type="button"
                onClick={() => {
                  document
                    .querySelector<HTMLButtonElement>('[role="tab"][data-configure-tab]')
                    ?.click();
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLTextAreaElement>('[aria-label="Prompt input"]')
                      ?.focus(),
                  );
                }}
                className="shrink-0 px-4 py-2"
              >
                {t('recipe.timeline.createFromPrompt')}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Timeline Strip (Carousel) */}
      <div
        data-timeline-surface
        className="relative z-20 flex h-auto w-full shrink-0 flex-col gap-2 border-t border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] pb-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 pt-2">
          <div className="flex items-center gap-2 text-[color:var(--wb-muted)]">
            <Film width={12} height={12} />
            <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal">
              {t('recipe.timeline.filmStrip')}
            </span>
          </div>
          {frameStatus}
          <div className="flex items-center gap-4">
            <div className="flex gap-1 opacity-20">
              {[...Array(20)].map((_, i) => (
                <div
                  key={i}
                  className={`w-px h-2 ${i % 5 === 0 ? 'bg-zinc-200 h-3' : 'bg-zinc-600'}`}
                />
              ))}
            </div>
            <span className="text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-dim)]">
              {t('recipe.timeline.frameCount', { count: timelineItems.length })}
            </span>
          </div>
        </div>

        <div className={`w-full relative group ${timelineItems.length ? 'h-28' : 'h-12'}`}>
          {/* Playhead Indicator (Absolute Center) */}
          <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-0.5 bg-teal-500 z-30 pointer-events-none shadow-[0_0_15px_rgba(20,184,166,1)]">
            <div className="absolute top-0 left-1/2 size-0 -translate-x-1/2 border-r-[6px] border-r-transparent border-l-[6px] border-l-transparent border-t-8 border-t-teal-500" />
            <div className="absolute bottom-0 left-1/2 size-0 -translate-x-1/2 border-r-[6px] border-r-transparent border-b-8 border-b-teal-500 border-l-[6px] border-l-transparent" />
          </div>

          {/* SCROLL CONTAINER */}
          <div
            ref={scrollContainerRef}
            className="size-full bg-[color:var(--wb-panel)]/40 flex items-center overflow-x-auto custom-scrollbar relative snap-x snap-mandatory"
            // Center padding calculation: 50% screen - half item width (assuming w-48/192px approx)
            style={{ paddingLeft: 'calc(50% - 96px)', paddingRight: 'calc(50% - 96px)' }}
          >
            {/* Background Pattern */}
            <div className="absolute inset-0 bg-[linear-gradient(90deg,var(--wb-line)_1px,transparent_1px)] bg-size-[20px_100%] pointer-events-none opacity-50" />

            <div className="flex items-center gap-4 px-4">
              {timelineItems.length === 0 && (
                <div className="h-9 w-48 flex items-center justify-center text-[length:var(--wbp-label)] text-[color:var(--wb-dim)] font-bold tracking-normal border border-[color:var(--wb-line)] rounded-[var(--wb-radius)] snap-center mx-auto border-dashed">
                  {t('recipe.timeline.sequenceEmpty')}
                </div>
              )}

              <AnimatePresence mode="popLayout">
                {timelineItems.map((item) => {
                  const isActive = activeImage?.dataUrl === item.src;
                  const isAnchor = sessionOrigin?.dataUrl === item.src;

                  return (
                    <Button
                      variant="ghost"
                      key={item.id}
                      type="button"
                      ref={(el) => {
                        if (el) itemRefs.current.set(item.id, el);
                        else itemRefs.current.delete(item.id);
                      }}
                      aria-pressed={isActive}
                      onClick={() => onItemClick(item)}
                      className={`group relative h-24 shrink-0 snap-center aspect-video overflow-hidden rounded-[var(--wb-radius)] border-2 bg-[color:var(--wb-panel)] transition-[color,background-color,border-color,opacity,box-shadow,transform] duration-500 ease-out-expo
                                            ${
                                              isActive
                                                ? 'border-[color:var(--border)] z-20 ring-1 ring-[color:var(--control-edge)] bg-accent-tint'
                                                : 'border-[color:var(--wb-line)] opacity-80 hover:opacity-100 focus-visible:opacity-100'
                                            }
                                        `}
                    >
                      <img
                        src={item.thumbnail}
                        className="size-full object-cover"
                        loading="lazy"
                        alt=""
                      />

                      {/* Frame Number Tag */}
                      <div
                        className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[7px] font-semibold font-mono border backdrop-blur-md tracking-normal ${isActive ? 'bg-[color:var(--wb-accent-fill)] text-[color:var(--wb-on-fill)] border-[color:var(--border)]' : 'bg-[color:var(--wb-panel)] text-[color:var(--wb-ink)] border-[color:var(--wb-line)]'}`}
                      >
                        {item.isOrigin
                          ? t('recipe.timeline.startTag')
                          : t('recipe.timeline.frameTag', { index: item.index })}
                      </div>

                      {isAnchor && !isActive && (
                        <div className="absolute inset-0 border-2 border-dashed border-[color:var(--wb-accent)] rounded-[var(--wb-radius)] pointer-events-none" />
                      )}
                    </Button>
                  );
                })}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// File-scope utility: extracts temporal sequence index from image config
function getSequenceIndex(imageConfig?: ImageGenerationConfig): number {
  return imageConfig ? getRecipeNumberParam(imageConfig, 'nextIndex', 0) : 0;
}

function useTimelineRecipeController({
  config,
  updateConfig,
  updateAttachment,
  onFileSelect,
  images,
}: {
  config: ImageGenerationConfig;
  updateConfig: TimelineRecipeProps['updateConfig'];
  updateAttachment: TimelineRecipeProps['updateAttachment'];
  onFileSelect: TimelineRecipeProps['onFileSelect'];
  images: GeneratedImageWithConfig[];
}) {
  // --- Persistent UI State ---
  const [direction, setDirection] = useState<'forward' | 'backward'>(() =>
    config.recipeParams?.direction === 'backward' ? 'backward' : 'forward',
  );

  const [timeDeltaLabel, setTimeDeltaLabel] = useState(() =>
    getRecipeStringParam(config, 'timeDeltaLabel', DEFAULT_TIME_DELTA_LABEL),
  );
  const timeDelta = useMemo(
    () =>
      TIME_OPTIONS.find((option) => option.label === timeDeltaLabel) ??
      TIME_OPTIONS.find((option) => option.label === DEFAULT_TIME_DELTA_LABEL) ??
      TIME_OPTIONS[0],
    [timeDeltaLabel],
  );

  const [cameraMode, setCameraMode] = useState<'locked' | 'dynamic'>(() =>
    config.recipeParams?.cameraMode === 'dynamic' ? 'dynamic' : 'locked',
  );

  const [motionAmount, setMotionAmount] = useState(() =>
    getRecipeStringParam(config, 'motionAmount', DEFAULT_MOTION_AMOUNT),
  );
  const [lightingMode, setLightingMode] = useState(() =>
    getRecipeStringParam(config, 'lightingMode', DEFAULT_LIGHTING_MODE),
  );
  const [isLightingChosen, setIsLightingChosen] = useState(false);
  const chooseLightingMode = useCallback((mode: string) => {
    setIsLightingChosen(true);
    setLightingMode(mode);
  }, []);
  const setTimeDelta = useCallback(
    (opt: (typeof TIME_OPTIONS)[0]) => {
      setTimeDeltaLabel(opt.label);
      // Hours and Years move the light, so lighting left on its default follows the interval.
      if (!isLightingChosen && LIGHTING_SHIFT_INTERVALS.has(opt.label)) {
        setLightingMode((mode) => (mode === DEFAULT_LIGHTING_MODE ? EVOLVING_LIGHTING_MODE : mode));
      }
    },
    [isLightingChosen],
  );

  const [isOnionSkinEnabled, setIsOnionSkinEnabled] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useLazyRef(() => new Map<string, HTMLButtonElement>());
  // react-doctor-disable-next-line react-doctor/no-event-handler
  const activeImage = useMemo(() => config.attachments[0], [config.attachments]);

  // react-doctor-disable-next-line react-doctor/no-event-handler
  const ratioValue = useMemo(() => RATIO_MAP[config.aspectRatio] || 1.777, [config.aspectRatio]);

  const [originId, setOriginId] = useState<string | null>(null);
  const sessionOrigin = useMemo(() => {
    return (
      config.attachments.find((attachment) => attachment.id === originId) ??
      config.attachments.find((attachment) => attachment.name.includes('(Anchor)')) ??
      config.attachments[0] ??
      null
    );
  }, [originId, config.attachments]);

  // The origin attachment names the sequence; only frames generated from it belong to the strip.
  const sequenceId = sessionOrigin?.id ?? null;
  const sequenceFrames = useMemo(
    () =>
      sequenceId
        ? images.filter(
            (img) =>
              hasRecipeIdentity(img.config, 'timeline') &&
              getRecipeStringParam(img.config, 'sequenceId') === sequenceId,
          )
        : [],
    [images, sequenceId],
  );

  // 1. Calculate Logical Index of Active Frame (null while its frame is not loaded yet)
  const activeFrame = useMemo(() => {
    if (!activeImage) return { index: 0, sourceFrameId: null };
    if (activeImage.id === sessionOrigin?.id) return { index: 0, sourceFrameId: sessionOrigin.id };
    const matchedGen = sequenceFrames.find((img) => img.src === activeImage.dataUrl);
    return matchedGen
      ? { index: getSequenceIndex(matchedGen.config), sourceFrameId: matchedGen.id }
      : { index: null, sourceFrameId: null };
  }, [activeImage, sequenceFrames, sessionOrigin]);
  const currentRefIndex = activeFrame.index;

  // 2. Build the Unified Timeline Strip
  const timelineItems = useMemo(() => {
    const itemsMap = new Map();

    sequenceFrames.forEach((img) => {
      itemsMap.set(img.src, {
        id: img.id,
        src: img.src,
        thumbnail: img.thumbnail || img.src,
        index: getSequenceIndex(img.config),
        isOrigin: false,
        isGenerated: true,
        originalObj: img,
      });
    });

    if (sessionOrigin) {
      if (!itemsMap.has(sessionOrigin.dataUrl)) {
        itemsMap.set(sessionOrigin.dataUrl, {
          id: sessionOrigin.id,
          src: sessionOrigin.dataUrl,
          thumbnail: sessionOrigin.dataUrl,
          index: 0,
          isOrigin: true,
          isGenerated: false,
          originalObj: null,
        });
      }
    }
    return Array.from(itemsMap.values()).sort((a, b) => a.index - b.index);
  }, [sequenceFrames, sessionOrigin]);

  // 3. Local File Upload Handler: the shared attachment pipeline converts and persists the file.
  // The name of the file the shared pipeline could not read.
  const [uploadError, setUploadError] = useState<string | null>(null);
  const pendingUploadRef = useRef<{ name: string; id: string | null } | null>(null);
  const handleLocalUpload = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (!file) return;
      setUploadError(null);
      setOriginId(null);
      pendingUploadRef.current = { name: file.name, id: null };
      if (!activeImage) {
        onFileSelect([file], undefined, { strength: 1 });
        return;
      }
      // A new keyframe starts a new sequence: drop the Ref/Anchor pair, then replace in place.
      if (config.attachments.length > 1) updateConfig('attachments', [activeImage]);
      onFileSelect([file], activeImage.id, { strength: 1 });
    },
    [activeImage, config.attachments.length, onFileSelect, updateConfig],
  );

  useEffect(() => {
    const pending = pendingUploadRef.current;
    if (!pending) return;
    if (pending.id === null) {
      if (!activeImage?.isProcessing) return;
      pending.id = activeImage.id;
      return;
    }
    const attachment = config.attachments.find((item) => item.id === pending.id);
    if (attachment?.isProcessing) return;
    pendingUploadRef.current = null;
    // The shared pipeline drops an attachment it could not read.
    if (!attachment) setUploadError(pending.name);
  }, [activeImage, config.attachments]);

  // 4. Robust Center Scroll Logic
  const scrollToItem = useCallback(
    (itemId: string) => {
      const element = itemRefs.current.get(itemId);
      const container = scrollContainerRef.current;
      if (element && container) {
        const containerRect = container.getBoundingClientRect();
        const elementRect = element.getBoundingClientRect();

        // Calculate the exact scroll position to center the element
        const scrollLeft = element.offsetLeft - containerRect.width / 2 + elementRect.width / 2;

        container.scrollTo({
          left: scrollLeft,
          behavior: 'smooth',
        });
      }
    },
    [itemRefs],
  );

  const handleItemClick = useCallback(
    (item: (typeof timelineItems)[0]) => {
      // Immediate feedback scroll
      scrollToItem(item.id);

      const isSelectingOrigin = sessionOrigin && item.src === sessionOrigin.dataUrl;
      const reference = isSelectingOrigin
        ? sessionOrigin
        : item.originalObj && buildGeneratedImageContextAttachment(item.originalObj);
      if (!reference) return;

      const newAttachments: Attachment[] = [
        { ...reference, name: `Frame ${item.index} (Ref)`, strength: 1 },
      ];

      if (sessionOrigin && !isSelectingOrigin) {
        newAttachments.push({
          ...sessionOrigin,
          name: `Frame 0 (Anchor)`,
          strength: 0.3,
        });
      }

      setOriginId(sessionOrigin?.id ?? null);
      updateConfig('attachments', newAttachments);

      // Update direction based on navigation
      if (activeImage) {
        const currentIndex = timelineItems.findIndex((i) => i.src === activeImage.dataUrl);
        const targetIndex = timelineItems.findIndex((i) => i.src === item.src);
        if (currentIndex !== -1 && targetIndex !== -1) {
          setDirection(targetIndex > currentIndex ? 'forward' : 'backward');
        }
      }
    },
    [updateConfig, sessionOrigin, scrollToItem, activeImage, timelineItems, setDirection],
  );

  const scrollToItemRef = useLatestRef(scrollToItem);

  // Sync Scroll on Active Image Change
  useEffect(() => {
    if (activeImage && timelineItems.length > 0) {
      const matchedItem = timelineItems.find((item) => item.src === activeImage.dataUrl);
      if (matchedItem) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            scrollToItemRef.current(matchedItem.id);
          });
        });
      }
    }
  }, [activeImage, scrollToItemRef, timelineItems]);

  useTimelineKeyboard(timelineItems, activeImage, handleItemClick);

  const recipeParams = useMemo(
    () =>
      createTimelineRecipeParams({
        currentRefIndex,
        sequenceIndices: timelineItems.map((item) => item.index),
        sequenceId,
        sourceFrameId: activeFrame.sourceFrameId,
        direction,
        timeDeltaLabel: timeDelta.label,
        cameraMode,
        motionAmount,
        lightingMode,
        isAnchored: config.attachments.length > 1,
      }),
    [
      activeFrame.sourceFrameId,
      cameraMode,
      config.attachments.length,
      currentRefIndex,
      direction,
      lightingMode,
      motionAmount,
      sequenceId,
      timeDelta.label,
      timelineItems,
    ],
  );

  useRecipeContextRegistration(updateConfig, 'timeline', recipeParams);

  const onionSkinSrc = useMemo(() => {
    if (!isOnionSkinEnabled || !activeImage || currentRefIndex === null) return null;
    const targetIndex = currentRefIndex + (direction === 'forward' ? -1 : 1);
    const skinItem = timelineItems.find((i) => i.index === targetIndex);
    return skinItem?.src || null;
  }, [isOnionSkinEnabled, currentRefIndex, direction, timelineItems, activeImage]);

  const bottomDock = useMemo(
    () => (
      <TimelineBottomDock
        hasFrames={timelineItems.length > 0}
        direction={direction}
        timeDelta={timeDelta}
        motionAmount={motionAmount}
        lightingMode={lightingMode}
        cameraMode={cameraMode}
        isOnionSkinEnabled={isOnionSkinEnabled}
        onSetDirection={setDirection}
        onSetTimeDelta={setTimeDelta}
        onSetMotionAmount={setMotionAmount}
        onSetLightingMode={chooseLightingMode}
        onSetCameraMode={setCameraMode}
        onToggleOnionSkin={() => setIsOnionSkinEnabled((p) => !p)}
      />
    ),
    [
      timelineItems.length,
      direction,
      timeDelta,
      motionAmount,
      lightingMode,
      cameraMode,
      isOnionSkinEnabled,
      setDirection,
      setTimeDelta,
      setMotionAmount,
      chooseLightingMode,
      setCameraMode,
    ],
  );

  return {
    activeImage,
    bottomDock,
    currentRefIndex,
    direction,
    handleItemClick,
    handleLocalUpload,
    itemRefs,
    onionSkinSrc,
    ratioValue,
    scrollContainerRef,
    sessionOrigin,
    timelineItems,
    uploadError,
  };
}

export const TimelineRecipe: React.FC<TimelineRecipeProps> = ({
  config,
  updateConfig,
  updateAttachment,
  onFileSelect,
  isGenerating,
}) => {
  const { t } = useT();
  const frames = useTimelineCatalogFrames();
  const timelineController = useTimelineRecipeController({
    config,
    updateConfig,
    updateAttachment,
    onFileSelect,
    images: frames.images,
  });

  return (
    <RecipeLayout
      isGenerating={isGenerating}
      bottomDock={timelineController.bottomDock}
      className="p-0 flex min-h-0 flex-col items-center justify-center relative h-full"
    >
      <TimelineCanvas
        activeImage={timelineController.activeImage}
        onionSkinSrc={timelineController.onionSkinSrc}
        direction={timelineController.direction}
        currentRefIndex={timelineController.currentRefIndex}
        ratioValue={timelineController.ratioValue}
        timelineItems={timelineController.timelineItems}
        sessionOrigin={timelineController.sessionOrigin}
        scrollContainerRef={timelineController.scrollContainerRef}
        itemRefs={timelineController.itemRefs}
        onLocalUpload={timelineController.handleLocalUpload}
        onItemClick={timelineController.handleItemClick}
        frameStatus={
          <div className="flex items-center gap-3 text-xs text-[color:var(--wb-muted)]">
            {timelineController.uploadError ? (
              <span role="alert">
                {t('recipe.timeline.uploadError', { name: timelineController.uploadError })}
              </span>
            ) : null}
            {frames.hasError ? (
              <div role="alert" className="flex items-center gap-2">
                <span>{t('recipe.timeline.loadError')}</span>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={frames.retry}
                  className=" px-2 py-1"
                >
                  {t('recipe.timeline.retry')}
                </Button>
              </div>
            ) : frames.isLoading ? (
              <span role="status">{t('recipe.timeline.loadingFrames')}</span>
            ) : timelineController.currentRefIndex === null ? (
              <span role="status">{t('recipe.timeline.cannotPlaceFrame')}</span>
            ) : null}
            {frames.hasMore && (
              <Button
                variant="secondary"
                type="button"
                disabled={frames.isLoading}
                onClick={frames.loadMore}
                className=" px-2 py-1"
              >
                {t('recipe.timeline.loadMoreFrames')}
              </Button>
            )}
          </div>
        }
      />
    </RecipeLayout>
  );
};
