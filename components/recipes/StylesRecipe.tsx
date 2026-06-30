import {
  IconArchive as Archive,
  IconArrowsSort as ArrowUpDown,
  IconBolt as Bolt,
  IconBook as BookOpen,
  IconBox as Box,
  IconBriefcase as Briefcase,
  IconBuilding as Building,
  IconCamera as Camera,
  IconCheck as Check,
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconMovie as Clapperboard,
  IconCopy as Copy,
  IconFilter as Filter,
  IconDeviceGamepad2 as Gamepad2,
  IconHeart as Heart,
  IconPhoto as ImageIcon,
  IconMoonStars as MoonStars,
  IconStack as Layers,
  IconPalette as Palette,
  IconPencil as PenTool,
  IconPlayerPlay as Play,
  IconPlus as Plus,
  IconPrinter as Printer,
  IconSearch as Search,
  IconShirt as Shirt,
  IconAdjustmentsHorizontal as SlidersHorizontal,
  IconMoodPlus as SmilePlus,
  IconSparkles as Sparkles,
  IconStar as Star,
  IconSword as Sword,
  IconDeviceTv as Tv,
  IconUpload as Upload,
  IconWand as Wand2,
  IconX as X,
} from '@tabler/icons-react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import gsap from '../../lib/motionRuntime';
import {
  STYLE_CARD_THUMBNAILS,
  STYLE_CATEGORY_IMAGES,
  STYLE_CATEGORY_PREVIEWS,
  resolveStyleDefaultImageThumbnail,
  resolveStyleDefaultImageVariantThumbnails,
} from '../../lib/styleThumbnailCatalog';
import { styleCategoryImageKey } from '../../lib/recipeAssetKeys';
import { hasStylePresetIdentity } from '../../lib/recipeIdentity';
import { isStyleDefaultImageStale } from '../../lib/staleStyleDefaultImages.generated';
import {
  resolveStylePresetCardImages,
  type StylePresetCardImage,
} from '../../lib/stylePresetVisuals';
import type { Attachment, GeneratedImageWithConfig, ImageGenerationConfig } from '../../types';
import Tooltip from '../Tooltip';
import { FloatingTooltip } from '../ui/FloatingTooltip';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import { RecipeLayout } from './RecipeLayout';
import {
  collectStylePresetPreviewSources,
  createStyleBrowserProcessedData,
  createStyleBrowserRenderPlan,
} from './styleBrowserRenderPlan';
import {
  estimateStyleGroupPlaceholderHeight,
  getVisibleStylePresets,
  STYLE_GROUP_INITIAL_RENDER_LIMIT,
} from './styleGridVirtualization';
import type { StylePresetCatalogSearchResult } from './stylePresetManifests';
import {
  loadStyleRuntimePack,
  loadStyleRuntimePacks,
  STYLE_RUNTIME_PACK_SUMMARIES,
  type StyleRuntimePack,
  type StyleRuntimePreset,
} from './stylesData';

interface StylesRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  onFileSelect: (files: File[]) => void;
  onGenerate: (
    prompt?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: { force?: boolean; preventModal?: boolean },
  ) => void;
  isGenerating: boolean;
  images?: GeneratedImageWithConfig[];
}

const FAVORITES_PACK_ID = 'favorites';
const EMPTY_IMAGES: GeneratedImageWithConfig[] = [];
const DEFAULT_STYLE_PACK_ID = STYLE_RUNTIME_PACK_SUMMARIES[0]?.id ?? 'fixture_pack';
const STYLE_RUNTIME_PACK_IDS = STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => pack.id);
const STYLE_GROUP_VIEWPORT_ROOT_MARGIN = '220px 0px';
const STYLE_HOVER_PREVIEW_EXIT_DELAY_MS = 280;
const MAX_STYLE_REFERENCE_IMAGES = 5;
const MAX_SELECTED_STYLE_SLOTS = 5;
const DEFAULT_SELECTED_STYLE_STRENGTH = 0.75;
const STYLE_PACKS_TAB_ID = 'packs';
const STYLE_RECIPE_HASH_PREFIX = 'recipe-styles';
const STYLE_PACK_FOLDER_FILE_LIMIT = 5;
const STYLE_PACK_FOLDER_EASE = 'power3.out';
const STYLE_PACK_FOLDER_EXIT_EASE = 'power2.inOut';
const STYLE_PACK_FOLDER_SCATTER_X = [-34, 32, -12, 25, -24] as const;
const STYLE_PACK_FOLDER_SCATTER_Y = [-52, -66, -78, -59, -72] as const;
const STYLE_PACK_FOLDER_SCATTER_ROTATE = [-7, 8, -4, 5, -6] as const;

type StyleTabId = string;

const StylePresetCatalogSearchSurface = React.lazy(() =>
  import('./StylePresetCatalogSearchSurface').then((module) => ({
    default: module.StylePresetCatalogSearchSurface,
  })),
);

// Color mapping for each pack to give them distinct identities
const PACK_THEMES: Record<string, { color: string; bg: string; border: string; text: string }> = {
  [FAVORITES_PACK_ID]: {
    color: 'rose',
    bg: 'bg-rose-600',
    border: 'border-rose-600',
    text: 'text-rose-500',
  },
  fixture_pack: {
    color: 'cyan',
    bg: 'bg-cyan-500',
    border: 'border-cyan-500',
    text: 'text-cyan-400',
  }, // Sample Pack A
  fixture_pack: {
    color: 'indigo',
    bg: 'bg-indigo-500',
    border: 'border-indigo-500',
    text: 'text-indigo-400',
  }, // Sample Pack B
  fixture_pack: {
    color: 'rose',
    bg: 'bg-rose-500',
    border: 'border-rose-500',
    text: 'text-rose-400',
  }, // Sample Pack C
  fixture_pack: {
    color: 'fuchsia',
    bg: 'bg-fuchsia-500',
    border: 'border-fuchsia-500',
    text: 'text-fuchsia-400',
  }, // Sample Pack D
  fixture_pack: {
    color: 'red',
    bg: 'bg-red-600',
    border: 'border-red-600',
    text: 'text-red-500',
  }, // Anime & Manga Universes
  fixture_pack: {
    color: 'amber',
    bg: 'bg-amber-500',
    border: 'border-amber-500',
    text: 'text-amber-400',
  }, // Sample Pack E
  fixture_pack: {
    color: 'emerald',
    bg: 'bg-emerald-500',
    border: 'border-emerald-500',
    text: 'text-emerald-400',
  }, // Architecture & Interior
  fixture_pack: {
    color: 'violet',
    bg: 'bg-violet-500',
    border: 'border-violet-500',
    text: 'text-violet-400',
  }, // Sample Pack F
  fixture_pack: {
    color: 'lime',
    bg: 'bg-lime-500',
    border: 'border-lime-500',
    text: 'text-lime-400',
  }, // Sample Pack G
  fixture_pack: {
    color: 'blue',
    bg: 'bg-blue-500',
    border: 'border-blue-500',
    text: 'text-blue-400',
  }, // Sample Pack H
  fixture_pack: {
    color: 'orange',
    bg: 'bg-orange-500',
    border: 'border-orange-500',
    text: 'text-orange-400',
  }, // Miscellaneous & Fun
  fixture_pack: {
    color: 'emerald',
    bg: 'bg-emerald-500',
    border: 'border-emerald-500',
    text: 'text-emerald-400',
  }, // Sample Pack I
  fixture_pack: {
    color: 'pink',
    bg: 'bg-pink-500',
    border: 'border-pink-500',
    text: 'text-pink-400',
  }, // Anime Character & Lifestyle
  fixture_pack: {
    color: 'violet',
    bg: 'bg-violet-500',
    border: 'border-violet-500',
    text: 'text-violet-400',
  }, // Catalog Pack
  fixture_pack: {
    color: 'teal',
    bg: 'bg-teal-500',
    border: 'border-teal-500',
    text: 'text-teal-400',
  }, // Sample Pack J
  fixture_pack: {
    color: 'rose',
    bg: 'bg-rose-500',
    border: 'border-rose-500',
    text: 'text-rose-400',
  }, // Anime Classics & Prestige
  fixture_pack: {
    color: 'green',
    bg: 'bg-green-500',
    border: 'border-green-500',
    text: 'text-green-400',
  }, // Sample Pack K
};

const PACK_CARD_TITLES: Record<string, string> = {
  fixture_pack: 'Photo Realism',
  fixture_pack: 'Cinematic Media',
  fixture_pack: '3D CGI',
  fixture_pack: 'Graphic Novel',
  fixture_pack: 'Anime Battle',
  fixture_pack: 'Essential Art',
  fixture_pack: 'Architecture',
  fixture_pack: 'Fashion Costume',
  fixture_pack: 'Texture Material',
  fixture_pack: 'Abstract Lab',
  fixture_pack: 'Fun Oddities',
  fixture_pack: 'Game Originals',
  fixture_pack: 'Anime Lifestyle',
  fixture_pack: 'Catalog Pack',
  fixture_pack: 'Punk Spectrum',
  fixture_pack: 'Anime Prestige',
  fixture_pack: 'Dungeon Zine',
};

const PACK_CARD_DESCRIPTIONS: Record<string, string> = {
  fixture_pack: 'Photography, film stock, lens, portrait, lighting.',
  fixture_pack: 'Film, broadcast, animation, media-grade looks.',
  fixture_pack: 'CGI, render engines, materials, stylized 3D.',
  fixture_pack: 'Comics, illustration, ink, posters, editorial art.',
  fixture_pack: 'Action anime, battles, mecha, fantasy worlds.',
  fixture_pack: 'Painting, print, drawing, mixed media, digital art.',
  fixture_pack: 'Architecture, interiors, landscapes, spatial design.',
  fixture_pack: 'Fashion, costume, fabric, subculture silhouettes.',
  fixture_pack: 'Materials, surfaces, texture, wear, procedural FX.',
  fixture_pack: 'Glitch, geometry, surreal systems, visual experiments.',
  fixture_pack: 'Playful objects, food, toys, science curiosities.',
  fixture_pack: 'Game-native worlds, arenas, quests, encounter moods.',
  fixture_pack: 'Character anime, slice-of-life, shojo, magical moods.',
  fixture_pack: 'Dark myth, elegant symbols, noir authorial looks.',
  fixture_pack: 'Punk languages, DIY rebellion, biotech, media ghosts.',
  fixture_pack: 'Classic anime craft, prestige drama, retro eras.',
  fixture_pack: 'Fantasy zines, dungeons, bestiary, grim kingdoms.',
};

const PACK_CARD_PRESET_PREFIXES: Record<string, string[]> = {
  fixture_pack: ['SPXE-', 'SPXM-'],
};

interface CategoryVisualIdentity {
  icon: React.ReactNode;
  accentClassName: string;
  titleClassName: string;
}

function normalizeCategoryIdFromTitle(title: string) {
  return title
    .toLowerCase()
    .replace(/^\d+\.\s*/, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function getCategoryVisualIdentity(
  packId: string,
  categoryTitle: string,
): CategoryVisualIdentity | null {
  const size = 12;
  const categoryId = normalizeCategoryIdFromTitle(categoryTitle);

  if (packId === 'fixture_pack') {
    switch (categoryId) {
      case 'neon-urban-and-night-ops':
        return {
          icon: <Tv size={size} />,
          accentClassName: 'bg-cyan-500',
          titleClassName: 'text-cyan-300',
        };
      case 'arcane-temples-and-mythic-realms':
        return {
          icon: <Wand2 size={size} />,
          accentClassName: 'bg-violet-500',
          titleClassName: 'text-violet-300',
        };
      case 'sci-fi-frontiers-and-mech-zones':
        return {
          icon: <Box size={size} />,
          accentClassName: 'bg-blue-500',
          titleClassName: 'text-blue-300',
        };
      case 'sieges-warfronts-and-last-stands':
        return {
          icon: <Building size={size} />,
          accentClassName: 'bg-red-500',
          titleClassName: 'text-red-300',
        };
      case 'speed-sport-and-competitive-arenas':
        return {
          icon: <SlidersHorizontal size={size} />,
          accentClassName: 'bg-amber-500',
          titleClassName: 'text-amber-300',
        };
      case 'wilderness-hunts-and-harsh-frontiers':
        return {
          icon: <Archive size={size} />,
          accentClassName: 'bg-lime-500',
          titleClassName: 'text-lime-300',
        };
      case 'heists-horror-and-underworld-runs':
        return {
          icon: <Briefcase size={size} />,
          accentClassName: 'bg-rose-500',
          titleClassName: 'text-rose-300',
        };
      case 'puzzle-chambers-and-adventure-setpieces':
        return {
          icon: <Layers size={size} />,
          accentClassName: 'bg-indigo-500',
          titleClassName: 'text-indigo-300',
        };
      default:
        return null;
    }
  }

  return null;
}

import { useLocalStorage } from '../../hooks/useLocalStorage';
import { startViewTransition } from '../../utils/transitionUtils';

interface StyleCardHoverPreview {
  id: string;
  name: string;
  category: string;
  packName: string;
  aesthetic: string;
  imageSrc: string | null;
}

interface StylePresetVisualState {
  presetPackName: string;
  resultImages: GeneratedImageWithConfig[];
  defaultImage: string | undefined;
  defaultImageVariants: string[];
  defaultImageStale: boolean;
  previewImage: string | undefined;
  exampleImageSrc: string | null;
}

interface SelectedStyleSlot {
  preset: StyleRuntimePreset;
  packId: string;
  packName: string;
  strength: number;
}

interface StylePresetCardProps {
  preset: StyleRuntimePreset;
  packId: string;
  visualState: StylePresetVisualState | undefined;
  active: boolean;
  copied: boolean;
  favorite: boolean;
  theme: { color: string; bg: string; border: string; text: string };
  onApply: (preset: StyleRuntimePreset) => void;
  onCopy: (e: React.MouseEvent, preset: StyleRuntimePreset) => void;
  onToggleFavorite: (presetId: string) => void;
  onHoverPreviewChange: (preview: StyleCardHoverPreview | null) => void;
}

function normalizeStyleTabId(tabId: string | null | undefined): StyleTabId {
  const cleanTabId = (tabId ?? '').trim();
  if (!cleanTabId || cleanTabId === 'landing' || cleanTabId === STYLE_PACKS_TAB_ID) {
    return STYLE_PACKS_TAB_ID;
  }

  if (cleanTabId === FAVORITES_PACK_ID) return FAVORITES_PACK_ID;

  return STYLE_RUNTIME_PACK_SUMMARIES.some((pack) => pack.id === cleanTabId)
    ? cleanTabId
    : STYLE_PACKS_TAB_ID;
}

function readStyleTabIdFromHash(rawHash: string) {
  const hash = rawHash.replace(/^#/, '');
  if (!hash.startsWith(STYLE_RECIPE_HASH_PREFIX)) return null;

  const segment = hash.slice(STYLE_RECIPE_HASH_PREFIX.length).replace(/^\//, '').split(/[/?#]/)[0];

  return normalizeStyleTabId(segment);
}

function getStyleTabHash(tabId: StyleTabId) {
  return `${STYLE_RECIPE_HASH_PREFIX}/${normalizeStyleTabId(tabId)}`;
}

function writeStyleTabHash(tabId: StyleTabId, mode: 'push' | 'replace' = 'push') {
  const nextHash = `#${getStyleTabHash(tabId)}`;
  if (window.location.hash === nextHash) return;

  const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
  if (mode === 'replace') {
    window.history.replaceState(null, '', nextUrl);
    return;
  }

  window.location.hash = nextHash.slice(1);
}

function createStylePresetVisualState({
  preset,
  presetPackId,
  presetPackName,
  images,
}: {
  preset: StyleRuntimePreset;
  presetPackId: string;
  presetPackName: string;
  images: GeneratedImageWithConfig[];
}): StylePresetVisualState {
  const resultImages = images
    .filter((img) => hasStylePresetIdentity(img.config, preset.id))
    .sort((a, b) => b.createdAt - a.createdAt);
  const defaultImageStale = isStyleDefaultImageStale(preset.id);
  const defaultImage = resolveStyleDefaultImageThumbnail(preset.id);
  const defaultImageVariants = resolveStyleDefaultImageVariantThumbnails(preset.id);
  const categoryImage = preset.category
    ? (STYLE_CARD_THUMBNAILS[styleCategoryImageKey(presetPackId, preset.category)] ??
      STYLE_CATEGORY_IMAGES[styleCategoryImageKey(presetPackId, preset.category)])
    : undefined;
  const previewImage =
    categoryImage || (preset.category ? STYLE_CATEGORY_PREVIEWS[preset.category] : undefined);

  return {
    presetPackName,
    resultImages,
    defaultImage,
    defaultImageVariants,
    defaultImageStale,
    previewImage,
    exampleImageSrc:
      resultImages[0]?.thumbnail ||
      resultImages[0]?.preview ||
      resultImages[0]?.src ||
      defaultImage ||
      defaultImageVariants[0] ||
      previewImage ||
      null,
  };
}

function resolveStylePresetPrimaryCardImage(visualState: StylePresetVisualState | undefined) {
  if (!visualState) return null;

  return (
    resolveStylePresetCardImages({
      resultImages: visualState.resultImages,
      defaultImage: visualState.defaultImage,
      defaultImageVariants: visualState.defaultImageVariants,
      defaultImageStale: visualState.defaultImageStale,
      previewImage: visualState.previewImage,
    })[0] ?? null
  );
}

function resolveStyleCardImageDiagnostics({
  activeCardImage,
}: {
  activeCardImage: StylePresetCardImage | null;
}) {
  return activeCardImage ?? ({ kind: 'empty', src: null } as const);
}

interface StylePresetGroupSectionProps {
  groupKey: string;
  title: string;
  icon?: React.ReactNode;
  presets: StyleRuntimePreset[];
  expanded: boolean;
  gridColumns: number;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  scrollContainerWidth: number;
  initiallyVisible: boolean;
  headerClassName: string;
  accentClassName: string;
  titleClassName: string;
  dividerClassName: string;
  showMoreClassName: string;
  renderPresetCard: (preset: StyleRuntimePreset) => React.ReactNode;
  onShowAll: (groupKey: string) => void;
}

interface StylePresetResultButtonProps {
  activeCardImage: StylePresetCardImage | null;
  preset: StyleRuntimePreset;
  active: boolean;
  onCycle: (dir: number) => void;
  hasMultipleImages: boolean;
  theme: { color: string; bg: string; border: string; text: string };
  onApply: (preset: StyleRuntimePreset) => void;
}

const StylePresetResultButton: React.FC<StylePresetResultButtonProps> = ({
  activeCardImage,
  preset,
  active,
  onCycle,
  hasMultipleImages,
  theme,
  onApply,
}) => {
  const handleApplyFromKeyboard = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    onApply(preset);
  };

  const handleCycleFromKeyboard = (e: React.KeyboardEvent, direction: number) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    onCycle(direction);
  };

  if (activeCardImage) {
    const staleBadge =
      activeCardImage.kind === 'stale-default' ? (
        <div className="absolute left-2 top-2 z-20 rounded-[6px] border border-amber-400/30 bg-amber-500/15 px-2 py-1 text-[8px] font-black uppercase tracking-[0.22em] text-amber-200 shadow-lg backdrop-blur-md">
          Stale
        </div>
      ) : activeCardImage.kind === 'preview' ? (
        <div className="absolute left-2 top-2 z-20 rounded-[6px] border border-sky-400/30 bg-sky-500/15 px-2 py-1 text-[8px] font-black uppercase tracking-[0.22em] text-sky-100 shadow-lg backdrop-blur-md">
          Preview
        </div>
      ) : null;

    return (
      <div className="absolute inset-0 group/image">
        <button
          type="button"
          aria-label={`${active ? 'Remove' : 'Select'} ${preset.name}`}
          onClick={() => onApply(preset)}
          className="absolute inset-0 z-10 cursor-pointer"
        >
          <img
            src={activeCardImage.src}
            width={300}
            height={400}
            loading="lazy"
            decoding="async"
            className={`style-preset-thumbnail size-full object-cover transition-[opacity,filter] duration-300 ease-out group-hover/image:opacity-100 group-hover/image:brightness-[1.02] group-hover/image:saturate-[1.02] ${
              activeCardImage.kind === 'stale-default'
                ? 'opacity-[0.82] saturate-[0.86] brightness-[0.92]'
                : activeCardImage.kind === 'preview'
                  ? 'opacity-75 saturate-[0.9]'
                  : 'opacity-[0.96]'
            }`}
            alt={preset.name}
          />
          {activeCardImage.kind === 'stale-default' ? (
            <div className="absolute inset-0 bg-zinc-950/18 transition-colors group-hover/image:bg-zinc-950/10" />
          ) : null}
          <div className="absolute inset-0 bg-zinc-950/35 opacity-0 transition-opacity group-hover/image:opacity-100" />
          <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover/image:opacity-100">
            <div className="flex size-10 items-center justify-center rounded-full border border-white/15 bg-zinc-950/55 text-white backdrop-blur-md">
              {active ? <Check size={18} /> : <Plus size={18} />}
            </div>
          </div>
        </button>

        {staleBadge}

        {hasMultipleImages && (
          <div className="pointer-events-none absolute inset-y-0 left-2 right-2 z-30 flex items-center justify-between opacity-0 transition-opacity group-hover/image:opacity-100 group-focus-within/image:opacity-100">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCycle(-1);
              }}
              onKeyDown={(e) => handleCycleFromKeyboard(e, -1)}
              className="pointer-events-auto flex size-8 items-center justify-center rounded-[6px] border border-white/15 bg-zinc-950/70 text-white/90 shadow-lg backdrop-blur-md transition-colors hover:bg-zinc-950/85"
              aria-label={`Previous image for ${preset.name}`}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCycle(1);
              }}
              onKeyDown={(e) => handleCycleFromKeyboard(e, 1)}
              className="pointer-events-auto flex size-8 items-center justify-center rounded-[6px] border border-white/15 bg-zinc-950/70 text-white/90 shadow-lg backdrop-blur-md transition-colors hover:bg-zinc-950/85"
              aria-label={`Next image for ${preset.name}`}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}

        <div className="absolute left-2 top-2 z-20 flex gap-1 opacity-0 transition-opacity group-hover/image:opacity-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onApply(preset);
            }}
            onKeyDown={handleApplyFromKeyboard}
            className="rounded-[6px] border border-white/10 bg-zinc-950/60 p-1.5 text-white shadow-lg backdrop-blur-md transition-colors hover:bg-accent-600"
            title={active ? 'Remove style' : 'Select style'}
          >
            {active ? <Check size={14} /> : <Plus size={14} />}
          </button>
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onApply(preset)}
      className="absolute inset-0 flex size-full cursor-pointer flex-col items-center justify-center gap-3 bg-zinc-900/50 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed"
      aria-pressed={active}
    >
      <div
        className={`flex size-14 items-center justify-center rounded-[6px] border border-white/10 bg-white/5 transition-colors duration-300 group-hover:bg-white/8 ${theme.text}`}
      >
        <Palette size={24} />
      </div>
      <span className="text-[9px] font-black uppercase tracking-widest text-zinc-600 opacity-0 transition-all group-hover:translate-y-0 group-hover:opacity-100 translate-y-2">
        {active ? 'Selected' : 'Select'}
      </span>
    </button>
  );
};

const StylePresetCard = React.memo(
  ({
    preset,
    packId,
    visualState,
    active,
    copied,
    favorite,
    theme,
    onApply,
    onCopy,
    onToggleFavorite,
    onHoverPreviewChange,
  }: StylePresetCardProps) => {
    const [imageIndex, setImageIndex] = useState(0);
    const isHoveredRef = useRef(false);

    const resultImages = visualState?.resultImages ?? EMPTY_IMAGES;
    const cardImages = useMemo(
      () =>
        resolveStylePresetCardImages({
          resultImages,
          defaultImage: visualState?.defaultImage,
          defaultImageVariants: visualState?.defaultImageVariants,
          defaultImageStale: visualState?.defaultImageStale ?? false,
          previewImage: visualState?.previewImage,
        }),
      [
        resultImages,
        visualState?.defaultImage,
        visualState?.defaultImageVariants,
        visualState?.defaultImageStale,
        visualState?.previewImage,
      ],
    );
    const hasMultipleImages = cardImages.length > 1;
    const activeCardImage = cardImages[imageIndex] ?? cardImages[0] ?? null;
    const imageDiagnostics = resolveStyleCardImageDiagnostics({
      activeCardImage,
    });

    const prevImageCountRef = useRef(cardImages.length);
    if (prevImageCountRef.current !== cardImages.length) {
      prevImageCountRef.current = cardImages.length;
      setImageIndex(0);
    }

    const applyHoverPreview = useCallback(
      (imageSrc: string | null) => {
        onHoverPreviewChange({
          id: preset.id,
          name: preset.name,
          category: preset.category || 'General',
          packName: visualState?.presetPackName ?? 'Styles',
          aesthetic: preset.style.aesthetic,
          imageSrc,
        });
      },
      [onHoverPreviewChange, preset, visualState?.presetPackName],
    );

    const syncHoverPreview = useCallback(
      (nextIndex: number) => {
        applyHoverPreview(cardImages[nextIndex]?.src || visualState?.exampleImageSrc || null);
      },
      [applyHoverPreview, cardImages, visualState?.exampleImageSrc],
    );

    const handleCycle = useCallback(
      (delta: number) => {
        if (!hasMultipleImages) return;
        setImageIndex((current) => {
          const next = (current + delta + cardImages.length) % cardImages.length;
          if (isHoveredRef.current) {
            queueMicrotask(() => syncHoverPreview(next));
          }
          return next;
        });
      },
      [cardImages.length, hasMultipleImages, syncHoverPreview],
    );

    return (
      <FloatingTooltip
        delay={200}
        content={
          <div className="flex w-64 flex-col gap-2 p-3 text-left">
            <div className="mb-1 text-[10px] font-black uppercase tracking-widest text-zinc-500">
              Prompt Preview
            </div>
            <div className="flex max-h-48 flex-col gap-1 overflow-y-auto font-mono text-[10px] leading-relaxed text-zinc-300 custom-scrollbar">
              {Object.entries(preset.style).map(([key, value]) => {
                const previewValue = describePreviewValue(value);
                if (!previewValue) return null;
                return (
                  <div key={key}>
                    <span className="capitalize text-zinc-500">{key.replace(/_/g, ' ')}:</span>{' '}
                    {previewValue}
                  </div>
                );
              })}
            </div>
          </div>
        }
      >
        <div
          onPointerEnter={() => {
            isHoveredRef.current = true;
            syncHoverPreview(imageIndex);
          }}
          onPointerLeave={() => {
            isHoveredRef.current = false;
            onHoverPreviewChange(null);
          }}
          data-style-preset-card={preset.id}
          data-style-pack-id={packId}
          data-style-category={preset.category || 'General'}
          data-style-image-kind={imageDiagnostics.kind}
          data-style-image-src={imageDiagnostics.src ?? ''}
          data-style-default-stale={visualState?.defaultImageStale ? 'true' : 'false'}
          className={`group relative aspect-[3/4] overflow-hidden rounded-[6px] text-left transition-[border-color,background-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 ${
            active
              ? `ring-2 ring-offset-4 ring-offset-black ${theme.border.replace('border', 'ring')} bg-zinc-950 shadow-[0_18px_40px_rgba(0,0,0,0.34)]`
              : 'border border-white/5 bg-zinc-950 hover:border-white/10 hover:bg-zinc-900/95 hover:shadow-[0_14px_30px_rgba(0,0,0,0.24)]'
          }`}
          style={
            {
              contentVisibility: 'auto',
              containIntrinsicSize: '280px 210px',
            } as React.CSSProperties
          }
        >
          <div className="absolute inset-0 overflow-hidden bg-zinc-950">
            <StylePresetResultButton
              activeCardImage={activeCardImage}
              preset={preset}
              active={active}
              onCycle={handleCycle}
              hasMultipleImages={hasMultipleImages}
              theme={theme}
              onApply={onApply}
            />
          </div>

          <div className="pointer-events-none absolute right-2 top-2 z-30 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(preset.id);
              }}
              className={`rounded-[6px] border border-white/10 p-1.5 backdrop-blur-md transition-all duration-150 ${favorite ? 'bg-zinc-950/60 text-rose-500' : 'bg-zinc-950/35 text-zinc-500 hover:bg-zinc-950/60 hover:text-rose-400'}`}
              title={favorite ? 'Unpin' : 'Pin to top'}
            >
              <Heart
                size={14}
                fill={favorite ? 'currentColor' : 'none'}
                strokeWidth={favorite ? 0 : 2}
              />
            </button>
          </div>

          <div className="absolute inset-x-0 bottom-0 z-20">
            <div className="relative w-full rounded-t-[6px] rounded-b-none border-t border-white/10 bg-zinc-950/58 px-3 py-2 text-left shadow-[0_-12px_28px_rgba(0,0,0,0.32)] backdrop-blur-md transition-transform duration-200 ease-out group-hover:-translate-y-1 group-focus-within:-translate-y-1">
              <button
                type="button"
                onClick={() => onApply(preset)}
                aria-pressed={active}
                className="flex cursor-pointer flex-col justify-center appearance-none border-none p-0 m-0 bg-transparent text-left w-full"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className={`truncate pr-8 text-[9px] font-black uppercase tracking-tight transition-colors ${active ? 'text-white' : 'text-zinc-200 group-hover:text-white'}`}
                  >
                    {preset.name}
                  </span>
                  {activeCardImage?.kind === 'result' && (
                    <div className="size-1.5 shrink-0 rounded-full bg-accent-500 shadow-[0_0_5px_rgba(var(--accent-500),0.8)]" />
                  )}
                </div>
                <span className="mt-1 block max-h-0 overflow-hidden pr-7 text-[8px] leading-relaxed text-zinc-300/80 opacity-0 transition-[max-height,opacity,transform,color] duration-200 ease-out group-hover:max-h-10 group-hover:translate-y-0 group-hover:opacity-100 group-hover:text-zinc-200/90 group-focus-within:max-h-10 group-focus-within:translate-y-0 group-focus-within:opacity-100">
                  {preset.style.aesthetic}
                </span>
              </button>

              <div className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
                <button
                  type="button"
                  onClick={(e) => onCopy(e, preset)}
                  className="rounded-[6px] p-1 text-zinc-400 transition-all hover:bg-white/8 hover:text-white"
                  title="Copy Style Prompt"
                >
                  {copied ? <Check size={12} className="text-green-500" /> : <Copy size={12} />}
                </button>
              </div>

              {active && (
                <div
                  className={`absolute top-0 right-0 h-0.5 w-full ${theme.bg} shadow-[0_0_10px_currentColor]`}
                />
              )}
            </div>
          </div>
        </div>
      </FloatingTooltip>
    );
  },
);

const StylePresetGroupSection = React.memo(
  ({
    groupKey,
    title,
    icon,
    presets,
    expanded,
    gridColumns,
    scrollRootRef,
    scrollContainerWidth,
    initiallyVisible,
    headerClassName,
    accentClassName,
    titleClassName,
    dividerClassName,
    showMoreClassName,
    renderPresetCard,
    onShowAll,
  }: StylePresetGroupSectionProps) => {
    const sectionRef = useRef<HTMLDivElement>(null);
    const [isNearViewport, setIsNearViewport] = useState(() => initiallyVisible);
    const visiblePresets = useMemo(
      () => getVisibleStylePresets(presets, expanded, STYLE_GROUP_INITIAL_RENDER_LIMIT),
      [expanded, presets],
    );
    const hiddenPresetCount = expanded ? 0 : presets.length - visiblePresets.length;
    const placeholderHeight = estimateStyleGroupPlaceholderHeight({
      renderedPresetCount: visiblePresets.length,
      gridColumns,
      containerWidth: scrollContainerWidth,
      hasShowMore: hiddenPresetCount > 0,
    });

    useEffect(() => {
      const node = sectionRef.current;
      const root = scrollRootRef.current;
      if (!node || typeof IntersectionObserver === 'undefined') {
        setIsNearViewport(true);
        return;
      }

      const observer = new IntersectionObserver(
        ([entry]) => {
          setIsNearViewport(Boolean(entry?.isIntersecting));
        },
        {
          root,
          rootMargin: STYLE_GROUP_VIEWPORT_ROOT_MARGIN,
        },
      );

      observer.observe(node);
      return () => observer.disconnect();
    }, [scrollRootRef]);

    return (
      <div
        ref={sectionRef}
        data-style-group={groupKey}
        data-style-group-state={isNearViewport ? 'eager' : 'placeholder'}
        data-style-group-planned-cards={visiblePresets.length}
        data-style-group-hidden-cards={hiddenPresetCount}
        className="relative"
        style={isNearViewport ? undefined : { minHeight: placeholderHeight }}
      >
        <div
          className={`sticky top-0 z-30 mb-2 flex items-center gap-2 border-y border-white/5 bg-zinc-950/78 px-2 py-2 shadow-[0_10px_18px_rgba(0,0,0,0.28)] backdrop-blur-xl ${headerClassName}`}
        >
          <div className={`h-4 w-1 rounded-[2px] ${accentClassName}`} />
          {icon ? <span className="text-zinc-400">{icon}</span> : null}
          <h3 className={`text-[10px] font-black uppercase tracking-[0.2em] ${titleClassName}`}>
            {title}
          </h3>
          <div className={`h-px flex-1 ${dividerClassName}`} />
        </div>

        {isNearViewport ? (
          <>
            <div
              data-style-group-grid={groupKey}
              className="grid gap-2.5"
              style={{
                gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
              }}
            >
              {visiblePresets.map(renderPresetCard)}
            </div>
            {hiddenPresetCount > 0 && (
              <button
                type="button"
                onClick={() => onShowAll(groupKey)}
                className={showMoreClassName}
              >
                <ChevronRight size={14} />
                Show {hiddenPresetCount} more
              </button>
            )}
          </>
        ) : (
          <div
            aria-hidden="true"
            className="rounded-[6px] border border-white/5 bg-zinc-950/20"
            style={{ height: Math.max(120, placeholderHeight - 40) }}
          />
        )}
      </div>
    );
  },
);

function describeStyleValue(value: unknown, fallback = 'Standard'): string {
  if (typeof value === 'string') {
    return value.trim() || fallback;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return `${value}`;
  }

  if (Array.isArray(value)) {
    const flattened = value
      .flatMap((entry) => {
        const described = describeStyleValue(entry, '');
        return described ? [described] : [];
      })
      .join(', ');

    return flattened || fallback;
  }

  if (value && typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return fallback;
    }
  }

  return fallback;
}

function describePreviewValue(value: unknown): string | null {
  if (typeof value === 'string') {
    return value.trim() || null;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return `${value}`;
  }

  return null;
}

function clampStyleStrength(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_SELECTED_STYLE_STRENGTH;
  return Math.max(0.1, Math.min(1, Number(value.toFixed(2))));
}

function formatStyleStrength(value: number) {
  return clampStyleStrength(value).toFixed(2);
}

function getStyleNegativePrompt(preset: StyleRuntimePreset, packId: string) {
  const isPhotoPackFallback = ['fixture_pack', 'fixture_pack', 'fixture_pack'].includes(packId);
  return (
    preset.negativePrompt ||
    (isPhotoPackFallback
      ? 'illustration, drawing, painting, sketch, cartoon, anime, 2d, graphic, flat, vector, ink'
      : '')
  );
}

function getStylePackSummary(packId: string) {
  return STYLE_RUNTIME_PACK_SUMMARIES.find((pack) => pack.id === packId) ?? null;
}

function createSelectedStyleLayer(slot: SelectedStyleSlot, index: number) {
  const { preset } = slot;
  const subjectTreatment = describeStyleValue(
    preset.style.subject_treatment ?? preset.style.form_and_line,
  );
  const colorTone = describeStyleValue(preset.style.color_and_tone ?? preset.style.color_palette);
  const lightingShadow = describeStyleValue(
    preset.style.lighting_and_shadow ?? preset.style.lighting_setup,
  );
  const textureMaterial = describeStyleValue(
    preset.style.texture_and_material ?? preset.style.material_texture,
  );
  const cameraComposition = describeStyleValue(
    preset.style.camera_and_composition ?? preset.style.spatial_distortion,
  );
  const atmosphereMood = describeStyleValue(
    preset.style.atmosphere_and_mood ?? preset.style.atmosphere,
  );
  const renderingQuality = describeStyleValue(
    preset.style.rendering_and_quality ?? preset.style.render_quality,
  );

  return {
    slot: index + 1,
    presetId: preset.id,
    presetName: preset.name,
    packId: slot.packId,
    packName: slot.packName,
    category: preset.category || 'General',
    strength: clampStyleStrength(slot.strength),
    aesthetic: preset.style.aesthetic,
    subjectTreatment,
    colorTone,
    lightingShadow,
    textureMaterial,
    cameraComposition,
    atmosphereMood,
    renderingQuality,
    creativeBrief: preset.style.creative_brief ?? '',
  };
}

type SelectedStyleLayer = ReturnType<typeof createSelectedStyleLayer>;

function joinSelectedStyleLayerValue(
  slots: SelectedStyleSlot[],
  resolveValue: (layer: SelectedStyleLayer) => string,
) {
  return slots
    .flatMap((slot, index) => {
      const layer = createSelectedStyleLayer(slot, index);
      const value = resolveValue(layer).trim();
      return value
        ? [`${layer.presetName} (${formatStyleStrength(layer.strength)}): ${value}`]
        : [];
    })
    .join(' | ');
}

function createSelectedStylesPrompt(slots: SelectedStyleSlot[]) {
  const names = slots.map((slot) => slot.preset.name).join(' + ');
  return `Apply selected style layers: ${names}`;
}

function getPackIcon(id: string): React.ReactNode {
  const size = 18;
  switch (id) {
    case FAVORITES_PACK_ID:
      return <Heart size={size} fill="currentColor" />;
    case 'fixture_pack':
      return <Camera size={size} />;
    case 'fixture_pack':
      return <Clapperboard size={size} />;
    case 'fixture_pack':
      return <Box size={size} />;
    case 'fixture_pack':
      return <PenTool size={size} />;
    case 'fixture_pack':
      return <Sword size={size} />;
    case 'fixture_pack':
      return <Palette size={size} />;
    case 'fixture_pack':
      return <Building size={size} />;
    case 'fixture_pack':
      return <Shirt size={size} />;
    case 'fixture_pack':
      return <Layers size={size} />;
    case 'fixture_pack':
      return <Wand2 size={size} />;
    case 'fixture_pack':
      return <SmilePlus size={size} />;
    case 'fixture_pack':
      return <Gamepad2 size={size} />;
    case 'fixture_pack':
      return <Heart size={size} />;
    case 'fixture_pack':
      return <MoonStars size={size} />;
    case 'fixture_pack':
      return <Bolt size={size} />;
    case 'fixture_pack':
      return <Star size={size} />;
    case 'fixture_pack':
      return <BookOpen size={size} />;
    default:
      return <Layers size={size} />;
  }
}

type StylePackTheme = (typeof PACK_THEMES)[keyof typeof PACK_THEMES];
type StylePackSummary = (typeof STYLE_RUNTIME_PACK_SUMMARIES)[number];

interface StylePackFolderFile {
  id: string;
  src: string | null;
  label: string;
}

interface StylePackFolderImages {
  cover: StylePackFolderFile;
  files: StylePackFolderFile[];
}

interface StylePackFolderCardProps {
  pack: StylePackSummary;
  index: number;
  theme: StylePackTheme;
  onOpen: () => void;
}

function formatStylePackFolderFileLabel(packId: string, key: string, index: number) {
  const rawName = key.startsWith(`${packId}__`) ? key.slice(`${packId}__`.length) : key;
  const label = rawName
    .replace(/_/g, ' ')
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
    .trim();

  return label || `Style ${index + 1}`;
}

function createFallbackStylePackFolderFile(packId: string) {
  return {
    id: `${packId}-fallback`,
    src: null,
    label: 'Style sample',
  };
}

function shuffleStylePackFolderFiles(files: StylePackFolderFile[]) {
  const shuffled = [...files];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }

  return shuffled;
}

function getStylePackPresetThumbnailPrefixes(packId: string) {
  const explicitPrefixes = PACK_CARD_PRESET_PREFIXES[packId];
  if (explicitPrefixes) return explicitPrefixes;

  const match = packId.match(/^pack_(\d+)$/);
  return match ? [`SP${match[1].padStart(2, '0')}-`] : [];
}

function getStylePackFolderImages(packId: string): StylePackFolderImages {
  const presetPrefixes = getStylePackPresetThumbnailPrefixes(packId);
  const thumbnailFiles = Object.entries(STYLE_CARD_THUMBNAILS)
    .filter(([key]) => {
      if (key.startsWith(`${packId}__`)) return true;
      return presetPrefixes.some((prefix) => key.startsWith(prefix));
    })
    .map(([key, src], index) => ({
      id: key,
      src,
      label: formatStylePackFolderFileLabel(packId, key, index),
    }));

  const fallbackFile = createFallbackStylePackFolderFile(packId);
  const selectedFiles = shuffleStylePackFolderFiles(
    thumbnailFiles.length > 0 ? thumbnailFiles : [fallbackFile],
  ).slice(0, STYLE_PACK_FOLDER_FILE_LIMIT + 1);

  while (selectedFiles.length < STYLE_PACK_FOLDER_FILE_LIMIT + 1) {
    selectedFiles.push({
      id: `${packId}-fallback-${selectedFiles.length}`,
      src: null,
      label: `Style sample ${selectedFiles.length + 1}`,
    });
  }

  return {
    cover: selectedFiles[0] ?? fallbackFile,
    files: selectedFiles.slice(1, STYLE_PACK_FOLDER_FILE_LIMIT + 1),
  };
}

function getStylePackCardTitle(pack: StylePackSummary) {
  return PACK_CARD_TITLES[pack.id] ?? pack.name;
}

function getStylePackCardDescription(pack: StylePackSummary) {
  return PACK_CARD_DESCRIPTIONS[pack.id] ?? pack.description;
}

function getStylePackTitleClassName(title: string) {
  if (title.length > 21) return 'text-[10px]';
  if (title.length > 17) return 'text-[11px]';
  if (title.length > 13) return 'text-xs';
  return 'text-sm';
}

function StylePackFolderCard({ pack, index, theme, onOpen }: StylePackFolderCardProps) {
  const rootRef = useRef<HTMLButtonElement | null>(null);
  const coverRef = useRef<HTMLDivElement | null>(null);
  const fileRefs = useRef<Array<HTMLDivElement | null>>([]);
  const timelineRef = useRef<ReturnType<typeof gsap.timeline> | null>(null);
  const entryTimelineRef = useRef<ReturnType<typeof gsap.timeline> | null>(null);
  const isOpenRef = useRef(false);
  const isNavigatingRef = useRef(false);
  const [filesMounted, setFilesMounted] = useState(false);
  const folderImages = useMemo(() => getStylePackFolderImages(pack.id), [pack.id]);
  const { cover, files } = folderImages;
  const coverImage = cover.src ?? null;
  const displayTitle = getStylePackCardTitle(pack);
  const displayDescription = getStylePackCardDescription(pack);
  const titleClassName = getStylePackTitleClassName(displayTitle);
  const getFileNodes = useCallback(
    () => fileRefs.current.slice(0, files.length).filter((node): node is HTMLDivElement => !!node),
    [files.length],
  );

  const stopFolderAnimation = useCallback(() => {
    const root = rootRef.current;
    const cover = coverRef.current;
    const fileNodes = getFileNodes();

    timelineRef.current?.kill();
    timelineRef.current = null;
    gsap.killTweensOf([root, cover, ...fileNodes].filter(Boolean));
    gsap.set([root, cover, ...fileNodes].filter(Boolean), { willChange: 'auto' });
  }, [getFileNodes]);

  const animateFolder = useCallback(
    (nextOpen: boolean) => {
      const root = rootRef.current;
      const cover = coverRef.current;
      const fileNodes = getFileNodes();
      if (!root || !cover || fileNodes.length === 0 || isNavigatingRef.current) return;
      if (isOpenRef.current === nextOpen) return;

      isOpenRef.current = nextOpen;
      root.dataset.stylePackFolderOpen = nextOpen ? 'true' : 'false';
      stopFolderAnimation();

      const animatedNodes = [root, cover, ...fileNodes];
      const timeline = gsap.timeline({
        defaults: { overwrite: 'auto' },
        onStart: () => gsap.set(animatedNodes, { willChange: 'transform, opacity' }),
        onComplete: () => gsap.set(animatedNodes, { willChange: 'auto' }),
      });
      timeline.to(
        root,
        {
          y: nextOpen ? -3 : 0,
          duration: nextOpen ? 0.34 : 0.28,
          ease: STYLE_PACK_FOLDER_EASE,
        },
        0,
      );
      timeline.to(
        cover,
        {
          y: nextOpen ? 5 : 0,
          rotation: nextOpen ? -0.8 : 0,
          scale: nextOpen ? 0.985 : 1,
          duration: nextOpen ? 0.42 : 0.3,
          ease: STYLE_PACK_FOLDER_EASE,
        },
        0,
      );

      fileNodes.forEach((node, idx) => {
        timeline.to(
          node,
          {
            x: nextOpen ? STYLE_PACK_FOLDER_SCATTER_X[idx % STYLE_PACK_FOLDER_SCATTER_X.length] : 0,
            y: nextOpen
              ? STYLE_PACK_FOLDER_SCATTER_Y[idx % STYLE_PACK_FOLDER_SCATTER_Y.length]
              : idx * -4,
            rotation: nextOpen
              ? STYLE_PACK_FOLDER_SCATTER_ROTATE[idx % STYLE_PACK_FOLDER_SCATTER_ROTATE.length]
              : 0,
            scale: nextOpen ? 1 : 0.94 + idx * 0.012,
            zIndex: nextOpen ? 14 + idx : 8 + idx,
            duration: nextOpen ? 0.46 : 0.32,
            ease: STYLE_PACK_FOLDER_EASE,
          },
          nextOpen ? idx * 0.035 : (STYLE_PACK_FOLDER_FILE_LIMIT - idx - 1) * 0.016,
        );
      });

      timelineRef.current = timeline;
    },
    [getFileNodes, stopFolderAnimation],
  );

  const runExitAnimation = useCallback(() => {
    const root = rootRef.current;
    const cover = coverRef.current;
    const fileNodes = getFileNodes();
    if (!root || !cover || fileNodes.length === 0 || isNavigatingRef.current) return;

    isNavigatingRef.current = true;
    root.dataset.stylePackFolderOpen = 'exit';
    stopFolderAnimation();
    entryTimelineRef.current?.kill();

    const animatedNodes = [root, cover, ...fileNodes];
    const timeline = gsap.timeline({
      defaults: { overwrite: 'auto' },
      onStart: () => gsap.set(animatedNodes, { willChange: 'transform, opacity' }),
      onComplete: onOpen,
    });

    fileNodes.forEach((node, idx) => {
      timeline.to(
        node,
        {
          x: STYLE_PACK_FOLDER_SCATTER_X[idx % STYLE_PACK_FOLDER_SCATTER_X.length] * 0.8,
          y: STYLE_PACK_FOLDER_SCATTER_Y[idx % STYLE_PACK_FOLDER_SCATTER_Y.length] - 20,
          rotation:
            STYLE_PACK_FOLDER_SCATTER_ROTATE[idx % STYLE_PACK_FOLDER_SCATTER_ROTATE.length] * 1.2,
          scale: 0.98,
          opacity: 0,
          duration: 0.24,
          ease: STYLE_PACK_FOLDER_EXIT_EASE,
        },
        idx * 0.018,
      );
    });

    timeline.to(
      cover,
      {
        y: 10,
        scale: 0.96,
        opacity: 0,
        duration: 0.22,
        ease: STYLE_PACK_FOLDER_EXIT_EASE,
      },
      0.04,
    );
    timeline.to(
      root,
      {
        y: -10,
        scale: 0.985,
        opacity: 0,
        duration: 0.24,
        ease: STYLE_PACK_FOLDER_EXIT_EASE,
      },
      0.08,
    );

    timelineRef.current = timeline;
  }, [getFileNodes, onOpen, stopFolderAnimation]);

  const handleOpen = useCallback(() => {
    if (!filesMounted) {
      setFilesMounted(true);
      window.requestAnimationFrame(runExitAnimation);
      return;
    }

    runExitAnimation();
  }, [filesMounted, runExitAnimation]);

  const handleFolderEnter = useCallback(() => {
    if (!filesMounted) setFilesMounted(true);
    animateFolder(true);
  }, [animateFolder, filesMounted]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const cover = coverRef.current;
    const fileNodes = getFileNodes();
    if (!root || !cover || fileNodes.length === 0) return undefined;

    root.dataset.stylePackFolderOpen = 'false';
    isOpenRef.current = false;
    isNavigatingRef.current = false;

    gsap.set(root, {
      opacity: 0,
      y: 14,
      scale: 0.985,
      transformOrigin: 'center bottom',
    });
    gsap.set(cover, {
      y: 0,
      rotation: 0,
      scale: 1,
      opacity: 1,
      zIndex: 40,
      transformOrigin: 'center bottom',
    });
    fileNodes.forEach((node, idx) => {
      gsap.set(node, {
        x: 0,
        y: idx * -4,
        rotation: 0,
        scale: 0.94 + idx * 0.012,
        opacity: 1,
        zIndex: 8 + idx,
        transformOrigin: 'center center',
      });
    });

    entryTimelineRef.current?.kill();
    entryTimelineRef.current = gsap
      .timeline({
        defaults: { overwrite: 'auto' },
        onStart: () => gsap.set(root, { willChange: 'transform, opacity' }),
        onComplete: () => gsap.set(root, { willChange: 'auto' }),
      })
      .to(root, {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 0.36,
        delay: Math.min(0.42, index * 0.026),
        ease: STYLE_PACK_FOLDER_EASE,
      });

    return () => {
      timelineRef.current?.kill();
      entryTimelineRef.current?.kill();
      gsap.killTweensOf([root, cover, ...fileNodes]);
    };
  }, [files.length, getFileNodes, index]);

  return (
    <button
      type="button"
      ref={rootRef}
      data-style-pack-card={pack.id}
      data-style-pack-folder-open="false"
      data-style-tab-url={`#${getStyleTabHash(pack.id)}`}
      aria-label={`Open ${pack.name}`}
      onClick={handleOpen}
      onPointerEnter={handleFolderEnter}
      onPointerLeave={() => animateFolder(false)}
      onFocus={handleFolderEnter}
      onBlur={() => animateFolder(false)}
      className="group relative z-0 block aspect-[3/4] min-h-[252px] w-full cursor-pointer overflow-visible rounded-[6px] text-left outline-none hover:z-20 focus-visible:z-20 focus-visible:ring-2 focus-visible:ring-white/35 sm:min-h-[286px]"
      style={{ perspective: '1200px' }}
    >
      <div className="absolute inset-0 rounded-[6px] border border-white/8 bg-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]" />
      <div
        className={`absolute -top-2 left-0 h-4 w-[46%] rounded-t-[6px] border-x border-t border-white/10 ${theme.bg} opacity-60 shadow-[0_8px_22px_rgba(0,0,0,0.28)]`}
      />

      {files.map((file, idx) => {
        return (
          <div
            key={file.id}
            ref={(node) => {
              fileRefs.current[idx] = node;
            }}
            data-style-pack-folder-file={file.id}
            aria-hidden="true"
            className="absolute inset-x-4 bottom-11 top-8 overflow-hidden rounded-[6px] border border-white/10 bg-zinc-900 shadow-[0_18px_34px_rgba(0,0,0,0.38)]"
          >
            {filesMounted && file.src ? (
              <img
                src={file.src}
                alt=""
                width={320}
                height={420}
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            ) : filesMounted ? (
              <div
                className={`flex size-full items-center justify-center bg-zinc-900 ${theme.text}`}
              >
                {getPackIcon(pack.id)}
              </div>
            ) : (
              <div className="size-full bg-zinc-900" />
            )}
            <div className="absolute inset-0 bg-linear-to-t from-black/50 via-transparent to-white/10" />
            <div
              className={`absolute left-2 top-2 flex size-6 items-center justify-center rounded-[6px] border border-white/10 bg-black/42 ${theme.text} backdrop-blur`}
            >
              {getPackIcon(pack.id)}
            </div>
          </div>
        );
      })}

      <div
        ref={coverRef}
        data-style-pack-folder-cover={pack.id}
        className="absolute inset-0 overflow-visible rounded-[6px] border border-white/10 bg-zinc-900 shadow-[0_18px_42px_rgba(0,0,0,0.38)]"
        style={{ transformOrigin: 'center bottom' }}
      >
        <div
          className={`absolute -top-3 left-0 h-5 w-[54%] rounded-t-[6px] border-x border-t border-white/10 ${theme.bg} opacity-75 shadow-[0_8px_22px_rgba(0,0,0,0.32)]`}
        />
        <div className="absolute inset-0 overflow-hidden rounded-[6px]">
          <div className="absolute inset-0 bg-zinc-950">
            {coverImage ? (
              <img
                src={coverImage}
                alt=""
                width={420}
                height={560}
                loading="lazy"
                decoding="async"
                className="size-full object-cover opacity-[0.72] transition-[opacity,transform,filter] duration-300 group-hover:scale-[1.025] group-hover:opacity-[0.88] group-hover:saturate-[1.05]"
              />
            ) : (
              <div className={`flex size-full items-center justify-center ${theme.text}`}>
                {getPackIcon(pack.id)}
              </div>
            )}
            <div className="absolute inset-0 bg-linear-to-t from-black via-black/46 to-black/8" />
            <div className={`absolute inset-x-0 top-0 h-1 ${theme.bg}`} />
          </div>

          <div className="relative z-10 flex h-full flex-col justify-end p-3.5 sm:p-4">
            <div className="absolute right-3 top-3 sm:right-4 sm:top-4">
              <span
                data-style-pack-count={pack.id}
                className={`flex min-w-9 items-center justify-center rounded-[6px] border border-white/10 ${theme.bg} px-2 py-1 text-[10px] font-black tabular-nums text-white/95 shadow-[0_8px_18px_rgba(0,0,0,0.28)] backdrop-blur-md`}
                style={
                  {
                    '--tw-bg-opacity': '0.76',
                    textShadow: '0 1px 5px rgba(0,0,0,0.78)',
                  } as React.CSSProperties
                }
              >
                {pack.presetCount}
              </span>
            </div>

            <div className="min-w-0">
              <h3
                data-style-pack-card-title={pack.id}
                className={`flex min-w-0 items-center gap-1.5 whitespace-nowrap font-black leading-tight tracking-normal text-white ${titleClassName}`}
              >
                <span className={`flex size-6 shrink-0 items-center justify-center ${theme.text}`}>
                  {getPackIcon(pack.id)}
                </span>
                <span className="min-w-0">{displayTitle}</span>
              </h3>
              <p className="mt-1.5 line-clamp-2 text-[10px] font-medium leading-snug text-zinc-300/86">
                {displayDescription}
              </p>
            </div>
          </div>
        </div>
      </div>
    </button>
  );
}

// react-doctor-disable-next-line react-doctor/no-giant-component
export const StylesRecipe: React.FC<StylesRecipeProps> = ({
  config,
  updateConfig,
  onFileSelect,
  onGenerate,
  isGenerating,
  images = EMPTY_IMAGES,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const referenceImages = config.attachments.slice(0, MAX_STYLE_REFERENCE_IMAGES);
  const referenceSlotsRemaining = Math.max(0, MAX_STYLE_REFERENCE_IMAGES - referenceImages.length);

  const [currentPackId, setCurrentPackId] = useState(DEFAULT_STYLE_PACK_ID);
  const [isPackLandingOpen, setIsPackLandingOpen] = useState(true);
  const currentStyleTabRef = useRef<StyleTabId>(STYLE_PACKS_TAB_ID);
  const [loadedStylePacksById, setLoadedStylePacksById] = useState<
    Record<string, StyleRuntimePack>
  >({});
  const [selectedStyles, setSelectedStyles] = useState<SelectedStyleSlot[]>([]);
  const [interactionState, setInteractionState] = useState({
    activePresetId: null as string | null,
    copiedStyleId: null as string | null,
    hoveredPresetPreview: null as StyleCardHoverPreview | null,
  });
  const { copiedStyleId, hoveredPresetPreview } = interactionState;
  const selectedStyleIds = useMemo(
    () => new Set(selectedStyles.map((slot) => slot.preset.id)),
    [selectedStyles],
  );
  const timeoutRef = useRef<number | null>(null);
  const hoverPreviewClearTimeoutRef = useRef<number | null>(null);

  const clearPendingHoverPreview = useCallback(() => {
    if (hoverPreviewClearTimeoutRef.current === null) return;
    window.clearTimeout(hoverPreviewClearTimeoutRef.current);
    hoverPreviewClearTimeoutRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
      if (hoverPreviewClearTimeoutRef.current !== null) {
        window.clearTimeout(hoverPreviewClearTimeoutRef.current);
      }
    };
  }, []);

  // -- FILTERS & STATE --
  const [browserState, setBrowserState] = useState({
    searchQuery: '',
    sortOrder: 'az' as 'az' | 'za',
    showFavoritesOnly: false,
    isCatalogSearchOpen: false,
    expandedStyleGroups: new Set<string>(),
    showAllStyleCategories: false,
    styleScrollWidth: 0,
  });
  const {
    searchQuery,
    sortOrder,
    showFavoritesOnly,
    isCatalogSearchOpen,
    expandedStyleGroups,
    showAllStyleCategories,
    styleScrollWidth,
  } = browserState;
  const normalizedStyleSearchQuery = searchQuery.trim();
  const isGlobalStyleSearchActive = normalizedStyleSearchQuery.length > 0;
  const [favorites, setFavorites] = useLocalStorage<string[]>('style-favorites', []);
  const [gridColumns, setGridColumns] = useLocalStorage<number>('styles-grid-columns', 4);
  const styleScrollRootRef = useRef<HTMLDivElement>(null);

  const applyStyleTab = useCallback(
    (
      tabId: StyleTabId,
      options: {
        resetSearch?: boolean;
        browserStatePatch?: Partial<typeof browserState>;
      } = {},
    ) => {
      const normalizedTabId = normalizeStyleTabId(tabId);
      currentStyleTabRef.current = normalizedTabId;

      startViewTransition(
        () => {
          if (normalizedTabId === STYLE_PACKS_TAB_ID) {
            setIsPackLandingOpen(true);
          } else {
            setIsPackLandingOpen(false);
            setCurrentPackId(normalizedTabId);
          }

          if (options.resetSearch || options.browserStatePatch) {
            setBrowserState((prev) => ({
              ...prev,
              ...(options.resetSearch ? { searchQuery: '' } : {}),
              ...options.browserStatePatch,
            }));
          }
        },
        { useNative: true },
      );
    },
    [],
  );

  const navigateToStyleTab = useCallback(
    (tabId: StyleTabId) => {
      const normalizedTabId = normalizeStyleTabId(tabId);
      applyStyleTab(normalizedTabId, { resetSearch: true });
      writeStyleTabHash(normalizedTabId);
    },
    [applyStyleTab],
  );

  useEffect(() => {
    const syncStyleTabFromHash = () => {
      const hashTabId = readStyleTabIdFromHash(window.location.hash);
      if (!hashTabId) return;

      if (window.location.hash === `#${STYLE_RECIPE_HASH_PREFIX}`) {
        writeStyleTabHash(hashTabId, 'replace');
      }

      if (currentStyleTabRef.current === hashTabId) return;
      applyStyleTab(hashTabId, { resetSearch: true });
    };

    syncStyleTabFromHash();
    window.addEventListener('hashchange', syncStyleTabFromHash);
    return () => window.removeEventListener('hashchange', syncStyleTabFromHash);
  }, [applyStyleTab]);

  const cacheStylePack = useCallback((pack: StyleRuntimePack) => {
    setLoadedStylePacksById((current) =>
      current[pack.id] === pack ? current : { ...current, [pack.id]: pack },
    );
  }, []);

  useEffect(() => {
    if (currentPackId === FAVORITES_PACK_ID || loadedStylePacksById[currentPackId]) return;

    let cancelled = false;
    void loadStyleRuntimePack(currentPackId).then((pack) => {
      if (!cancelled && pack) cacheStylePack(pack);
    });
    return () => {
      cancelled = true;
    };
  }, [cacheStylePack, currentPackId, loadedStylePacksById]);

  useEffect(() => {
    if (currentPackId !== FAVORITES_PACK_ID || favorites.length === 0) return;

    let cancelled = false;
    void loadStyleRuntimePacks().then((packs) => {
      if (cancelled) return;
      setLoadedStylePacksById((current) => {
        const next = { ...current };
        for (const pack of packs) next[pack.id] = pack;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [currentPackId, favorites.length]);

  useEffect(() => {
    if (!isGlobalStyleSearchActive) return;
    if (STYLE_RUNTIME_PACK_IDS.every((packId) => loadedStylePacksById[packId])) return;

    let cancelled = false;
    void loadStyleRuntimePacks().then((packs) => {
      if (cancelled) return;
      setLoadedStylePacksById((current) => {
        const next = { ...current };
        for (const pack of packs) next[pack.id] = pack;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [isGlobalStyleSearchActive, loadedStylePacksById]);

  const toggleFavorite = React.useCallback(
    (presetId: string) => {
      setFavorites((prev) =>
        prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [...prev, presetId],
      );
    },
    [setFavorites],
  );

  const showAllStylesInGroup = useCallback((groupKey: string) => {
    setBrowserState((current) => ({
      ...current,
      expandedStyleGroups: new Set(current.expandedStyleGroups).add(groupKey),
    }));
  }, []);

  // react-doctor-disable-next-line react-doctor/no-initialize-state
  useEffect(() => {
    const node = styleScrollRootRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;

    const updateWidth = () =>
      setBrowserState((prev) => ({ ...prev, styleScrollWidth: node.clientWidth }));
    // react-doctor-disable-next-line react-doctor/no-initialize-state
    updateWidth();

    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => updateConfig('recipeContext', '');
  }, [updateConfig]);

  useEffect(() => {
    return () => {
      updateConfig('recipeId', null);
      updateConfig('recipeParams', null);
      updateConfig('recipeContext', '');
    };
  }, [updateConfig]);

  const recipePresetId =
    config.recipeId === 'styles' &&
    config.recipeParams &&
    typeof config.recipeParams.presetId === 'string'
      ? config.recipeParams.presetId
      : null;
  const prevRecipePresetIdRef = useRef(recipePresetId);
  if (recipePresetId && recipePresetId !== prevRecipePresetIdRef.current) {
    prevRecipePresetIdRef.current = recipePresetId;
    setInteractionState((prev) => ({ ...prev, activePresetId: recipePresetId }));
  }

  const activePack = useMemo(() => {
    if (currentPackId === FAVORITES_PACK_ID) {
      return {
        id: FAVORITES_PACK_ID,
        name: 'Your Favorites',
        description: 'A curated collection of your most used styles.',
        presets: [], // Placeholder, populated in processedData
      } satisfies StyleRuntimePack;
    }
    const summary =
      STYLE_RUNTIME_PACK_SUMMARIES.find((pack) => pack.id === currentPackId) ??
      STYLE_RUNTIME_PACK_SUMMARIES[0];
    return (
      loadedStylePacksById[currentPackId] ??
      ({
        id: summary?.id ?? DEFAULT_STYLE_PACK_ID,
        name: summary?.name ?? 'Styles',
        description: summary?.description ?? 'Loading style presets.',
        presets: [],
      } satisfies StyleRuntimePack)
    );
  }, [currentPackId, loadedStylePacksById]);

  const activeTheme = PACK_THEMES[currentPackId] || PACK_THEMES['fixture_pack'];
  const resolvedHoveredPresetPreview = hoveredPresetPreview;
  const orderedLoadedStylePacks = useMemo(
    () =>
      STYLE_RUNTIME_PACK_IDS.flatMap((packId) => {
        const pack = loadedStylePacksById[packId];
        return pack ? [pack] : [];
      }),
    [loadedStylePacksById],
  );
  const searchableStylePresets = useMemo(
    () => orderedLoadedStylePacks.flatMap((pack) => pack.presets),
    [orderedLoadedStylePacks],
  );
  const presetPackIdById = useMemo(() => {
    const packIdByPresetId = new Map<string, string>();
    for (const pack of orderedLoadedStylePacks) {
      for (const preset of pack.presets) packIdByPresetId.set(preset.id, pack.id);
    }
    return packIdByPresetId;
  }, [orderedLoadedStylePacks]);

  const favoritePresets = useMemo(() => {
    const presetById = new Map<string, StyleRuntimePreset>();
    for (const pack of orderedLoadedStylePacks) {
      for (const preset of pack.presets) presetById.set(preset.id, preset);
    }
    return favorites.flatMap((presetId) => {
      const preset = presetById.get(presetId);
      return preset ? [preset] : [];
    });
  }, [favorites, orderedLoadedStylePacks]);

  const getPackIdForPreset = React.useCallback(
    (preset: StyleRuntimePreset) => {
      return (
        presetPackIdById.get(preset.id) ??
        (currentPackId !== FAVORITES_PACK_ID ? currentPackId : activePack.id)
      );
    },
    [activePack.id, currentPackId, presetPackIdById],
  );

  const getPackNameForId = useCallback(
    (packId: string) =>
      loadedStylePacksById[packId]?.name ?? getStylePackSummary(packId)?.name ?? 'Styles',
    [loadedStylePacksById],
  );

  const selectedStyleVisualStateById = useMemo(() => {
    const stateMap = new Map<string, StylePresetVisualState>();

    selectedStyles.forEach((slot) => {
      stateMap.set(
        slot.preset.id,
        createStylePresetVisualState({
          preset: slot.preset,
          presetPackId: slot.packId,
          presetPackName: slot.packName,
          images,
        }),
      );
    });

    return stateMap;
  }, [images, selectedStyles]);

  const filterKey = `${currentPackId}|${searchQuery}|${sortOrder}|${showFavoritesOnly}`;
  const prevFilterKeyRef = useRef(filterKey);
  if (prevFilterKeyRef.current !== filterKey) {
    prevFilterKeyRef.current = filterKey;
    setInteractionState((prev) => ({ ...prev, hoveredPresetPreview: null }));
    setBrowserState((prev) => ({
      ...prev,
      expandedStyleGroups: new Set(),
      showAllStyleCategories: false,
    }));
  }

  const processedData = useMemo(
    () =>
      createStyleBrowserProcessedData({
        activePack,
        currentPackId,
        favoritesPackId: FAVORITES_PACK_ID,
        favoritePresets,
        searchPresets: isGlobalStyleSearchActive ? searchableStylePresets : undefined,
        favoriteIds: favorites,
        searchQuery,
        sortOrder,
        showFavoritesOnly,
      }),
    [
      activePack,
      currentPackId,
      favoritePresets,
      isGlobalStyleSearchActive,
      searchQuery,
      searchableStylePresets,
      sortOrder,
      favorites,
      showFavoritesOnly,
    ],
  );

  const styleRenderPlan = useMemo(
    () =>
      createStyleBrowserRenderPlan({
        processedData,
        showAllStyleCategories,
      }),
    [processedData, showAllStyleCategories],
  );
  const { visibleStyleGroupEntries, hiddenStyleGroupEntries, hiddenStylePresetCount } =
    styleRenderPlan;

  const filteredStylePresets = useMemo(() => {
    const presetById = new Map<string, StyleRuntimePreset>();
    for (const preset of processedData.favorites) presetById.set(preset.id, preset);
    for (const groupPresets of Object.values(processedData.groups)) {
      for (const preset of groupPresets) presetById.set(preset.id, preset);
    }
    return [...presetById.values()];
  }, [processedData]);

  const presetVisualStateById = useMemo(() => {
    const stateMap = new Map<string, StylePresetVisualState>();

    filteredStylePresets.forEach((preset) => {
      const presetPackId = getPackIdForPreset(preset);
      const presetPack = loadedStylePacksById[presetPackId] ?? activePack;
      stateMap.set(
        preset.id,
        createStylePresetVisualState({
          preset,
          presetPackId,
          presetPackName: presetPack.name,
          images,
        }),
      );
    });

    return stateMap;
  }, [activePack, filteredStylePresets, getPackIdForPreset, images, loadedStylePacksById]);

  const stylePreviewPreloadSources = useMemo(
    () =>
      collectStylePresetPreviewSources({
        processedData,
        renderPlan: styleRenderPlan,
        visualStateByPresetId: presetVisualStateById,
      }),
    [processedData, presetVisualStateById, styleRenderPlan],
  );

  useEffect(() => {
    stylePreviewPreloadSources.forEach((src) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  }, [stylePreviewPreloadSources]);

  const handleSelectStyle = useCallback(
    (preset: StyleRuntimePreset, presetPackIdOverride?: string) => {
      const presetPackId = presetPackIdOverride ?? getPackIdForPreset(preset);
      const packName = getPackNameForId(presetPackId);

      setInteractionState((prev) => ({ ...prev, activePresetId: preset.id }));
      setSelectedStyles((current) => {
        if (current.some((slot) => slot.preset.id === preset.id)) {
          return current.filter((slot) => slot.preset.id !== preset.id);
        }
        if (current.length >= MAX_SELECTED_STYLE_SLOTS) {
          return current;
        }
        return [
          ...current,
          {
            preset,
            packId: presetPackId,
            packName,
            strength: DEFAULT_SELECTED_STYLE_STRENGTH,
          },
        ];
      });
    },
    [getPackIdForPreset, getPackNameForId],
  );

  const handleApplyStyleRef = useRef(handleSelectStyle);
  handleApplyStyleRef.current = handleSelectStyle;

  const selectedStyleLayers = useMemo(
    () => selectedStyles.map(createSelectedStyleLayer),
    [selectedStyles],
  );

  const updateSelectedStyleStrength = useCallback((presetId: string, strength: number) => {
    setSelectedStyles((current) =>
      current.map((slot) =>
        slot.preset.id === presetId ? { ...slot, strength: clampStyleStrength(strength) } : slot,
      ),
    );
  }, []);

  const removeSelectedStyle = useCallback((presetId: string) => {
    setSelectedStyles((current) => current.filter((slot) => slot.preset.id !== presetId));
  }, []);

  const handleGenerateSelectedStyles = useCallback(() => {
    if (selectedStyles.length === 0) return;

    const layers = selectedStyles.map(createSelectedStyleLayer);
    const hasReferenceImages = referenceImages.length > 0;
    const diversityPrompts = [
      'Introduce a noticeably different camera distance and framing from previous renders.',
      'Shift scene energy with a different gesture or action beat while preserving the subject intent.',
      'Use a clearly distinct lighting setup and color balance versus prior attempts.',
      'Vary background staging and spatial depth so this render is visibly unique.',
    ] as const;
    const diversityHint = diversityPrompts[Math.floor(Math.random() * diversityPrompts.length)];
    const selectedNames = layers.map((layer) => layer.presetName).join(' + ');
    const roleInstruction = hasReferenceImages
      ? `
        Use the uploaded images as loose semantic references for subject intent.
        DO NOT preserve pose, framing, camera angle, or original composition unless the prompt explicitly asks.
        Re-stage the subject with clearly different gesture, perspective, and environment while applying the selected style layers.
        Make the result feel freshly generated, not a repaint of the input.
      `
      : `
        Synthesize the requested subject from the prompt and selected style layers.
        Make the selected style DNA the primary driver of the visual output.
        Focus on a coherent, high-quality image that exposes the combined aesthetic.
      `;
    const compositionRule = hasReferenceImages
      ? 'Preserve only subject intent from the uploaded references; force substantial variation in pose, camera, composition, lighting, and scene staging.'
      : 'Create a balanced composition from scratch using the selected style layers as the visual system.';
    const styleEmphasis = [
      `Blend ${layers.length} selected style layer${layers.length === 1 ? '' : 's'}; respect each layer strength as its visual influence.`,
      ...layers.map(
        (layer) =>
          `Slot ${layer.slot}: ${layer.presetName} at ${formatStyleStrength(layer.strength)} strength.`,
      ),
      diversityHint,
    ].join('\n');
    const selectedNegativePrompts = selectedStyles
      .map((slot) => getStyleNegativePrompt(slot.preset, slot.packId))
      .filter((value) => value.trim());
    const mergedNegativePrompt = [config.negativePrompt, ...selectedNegativePrompts]
      .flatMap((value) => {
        const trimmed = value?.trim();
        return trimmed ? [trimmed] : [];
      })
      .join(', ');

    onGenerate(
      config.prompt?.trim() || createSelectedStylesPrompt(selectedStyles),
      {
        recipeId: 'styles',
        recipeParams: {
          presetId: layers[0]?.presetId ?? '',
          presetName: selectedNames,
          selectedStyles: layers,
          mode: hasReferenceImages ? 'CREATIVE_REIMAGINING' : 'DIRECT_STYLE_SYNTHESIS',
          roleInstruction: roleInstruction.trim(),
          compositionRule,
          styleEmphasis,
          aesthetic: joinSelectedStyleLayerValue(selectedStyles, (layer) => layer.aesthetic),
          subjectTreatment: joinSelectedStyleLayerValue(
            selectedStyles,
            (layer) => layer.subjectTreatment,
          ),
          colorTone: joinSelectedStyleLayerValue(selectedStyles, (layer) => layer.colorTone),
          lightingShadow: joinSelectedStyleLayerValue(
            selectedStyles,
            (layer) => layer.lightingShadow,
          ),
          textureMaterial: joinSelectedStyleLayerValue(
            selectedStyles,
            (layer) => layer.textureMaterial,
          ),
          cameraComposition: joinSelectedStyleLayerValue(
            selectedStyles,
            (layer) => layer.cameraComposition,
          ),
          atmosphereMood: joinSelectedStyleLayerValue(
            selectedStyles,
            (layer) => layer.atmosphereMood,
          ),
          renderingQuality: joinSelectedStyleLayerValue(
            selectedStyles,
            (layer) => layer.renderingQuality,
          ),
          creativeBrief: joinSelectedStyleLayerValue(
            selectedStyles,
            (layer) => layer.creativeBrief,
          ),
        },
        recipeContext: '',
        attachments: referenceImages.map((attachment) => ({
          ...attachment,
          strength: 0.15,
        })),
        model: config.model,
        imageSize: config.imageSize,
        batchCount: config.batchCount,
        aspectRatio: config.aspectRatio,
        executionModel: config.executionModel,
        executionReasoningEffort: config.executionReasoningEffort,
        executionSpeed: config.executionSpeed,
        negativePrompt: mergedNegativePrompt,
      },
      { preventModal: true },
    );
  }, [
    config.aspectRatio,
    config.batchCount,
    config.executionModel,
    config.executionReasoningEffort,
    config.executionSpeed,
    config.imageSize,
    config.model,
    config.negativePrompt,
    config.prompt,
    onGenerate,
    referenceImages,
    selectedStyles,
  ]);

  const handleCloseCatalogSearch = useCallback(
    () => setBrowserState((prev) => ({ ...prev, isCatalogSearchOpen: false })),
    [],
  );

  const handleSelectCatalogPreset = useCallback(
    (result: StylePresetCatalogSearchResult) => {
      applyStyleTab(result.packId, {
        browserStatePatch: {
          searchQuery: result.name,
          showAllStyleCategories: true,
          expandedStyleGroups: new Set([result.categoryName]),
        },
      });
      writeStyleTabHash(result.packId);
      setInteractionState((prev) => ({ ...prev, activePresetId: result.id }));
      setBrowserState((prev) => ({ ...prev, isCatalogSearchOpen: false }));
    },
    [applyStyleTab],
  );

  const handleApplyCatalogPreset = useCallback(
    async (result: StylePresetCatalogSearchResult) => {
      const loadedPack =
        loadedStylePacksById[result.packId] ?? (await loadStyleRuntimePack(result.packId));
      if (loadedPack) cacheStylePack(loadedPack);
      const preset = loadedPack?.presets.find((candidate) => candidate.id === result.id);
      if (!preset) return;

      applyStyleTab(result.packId, {
        browserStatePatch: {
          isCatalogSearchOpen: false,
        },
      });
      writeStyleTabHash(result.packId);
      setInteractionState((prev) => ({ ...prev, activePresetId: result.id }));
      handleApplyStyleRef.current(preset, result.packId);
    },
    [loadedStylePacksById, cacheStylePack, applyStyleTab],
  );

  const handleCopyStylePrompt = (e: React.MouseEvent, preset: StyleRuntimePreset) => {
    e.stopPropagation();
    const promptText = `
**Style:** ${preset.name}
**Aesthetic:** ${preset.style.aesthetic}
**Subject:** ${describeStyleValue(preset.style.subject_treatment ?? preset.style.form_and_line)}
**Color:** ${describeStyleValue(preset.style.color_and_tone ?? preset.style.color_palette)}
**Lighting:** ${describeStyleValue(preset.style.lighting_and_shadow ?? preset.style.lighting_setup)}
**Texture:** ${describeStyleValue(preset.style.texture_and_material ?? preset.style.material_texture)}
**Camera:** ${describeStyleValue(preset.style.camera_and_composition ?? preset.style.spatial_distortion)}
**Mood:** ${describeStyleValue(preset.style.atmosphere_and_mood ?? preset.style.atmosphere)}
**Quality:** ${describeStyleValue(preset.style.rendering_and_quality ?? preset.style.render_quality)}
`.trim();
    void navigator.clipboard.writeText(promptText);
    setInteractionState((prev) => ({ ...prev, copiedStyleId: preset.id }));
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(
      () => setInteractionState((prev) => ({ ...prev, copiedStyleId: null })),
      2000,
    );
  };

  const handleCopyStylePromptRef = useRef(handleCopyStylePrompt);
  handleCopyStylePromptRef.current = handleCopyStylePrompt;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter((f: File) => f.type.startsWith('image/'));
    if (files.length > 0 && referenceSlotsRemaining > 0) {
      onFileSelect(files.slice(0, referenceSlotsRemaining));
    }
  };

  const handleHoverPreviewChange = useCallback(
    (preview: StyleCardHoverPreview | null) => {
      clearPendingHoverPreview();

      if (preview) {
        setInteractionState((prev) => ({ ...prev, hoveredPresetPreview: preview }));
        return;
      }

      hoverPreviewClearTimeoutRef.current = window.setTimeout(() => {
        hoverPreviewClearTimeoutRef.current = null;
        setInteractionState((prev) =>
          prev.hoveredPresetPreview === null ? prev : { ...prev, hoveredPresetPreview: null },
        );
      }, STYLE_HOVER_PREVIEW_EXIT_DELAY_MS);
    },
    [clearPendingHoverPreview],
  );

  const renderPresetCard = React.useCallback(
    (preset: StyleRuntimePreset) => {
      const presetPackId = getPackIdForPreset(preset);
      const presetTheme = PACK_THEMES[presetPackId] || activeTheme;
      return (
        <StylePresetCard
          key={preset.id}
          preset={preset}
          packId={presetPackId}
          visualState={presetVisualStateById.get(preset.id)}
          active={selectedStyleIds.has(preset.id)}
          copied={copiedStyleId === preset.id}
          favorite={favorites.includes(preset.id)}
          theme={presetTheme}
          onApply={(selectedPreset) => handleApplyStyleRef.current(selectedPreset, presetPackId)}
          onCopy={handleCopyStylePromptRef.current}
          onToggleFavorite={toggleFavorite}
          onHoverPreviewChange={handleHoverPreviewChange}
        />
      );
    },
    [
      selectedStyleIds,
      copiedStyleId,
      favorites,
      activeTheme,
      getPackIdForPreset,
      toggleFavorite,
      presetVisualStateById,
      handleHoverPreviewChange,
    ],
  );

  const styleTabNavigationItems = useMemo(
    () => [
      { id: STYLE_PACKS_TAB_ID, label: 'Packs' },
      { id: FAVORITES_PACK_ID, label: 'Favorites' },
      ...STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => ({ id: pack.id, label: pack.name })),
    ],
    [],
  );
  const currentStyleTabId = isPackLandingOpen ? STYLE_PACKS_TAB_ID : currentPackId;
  const currentStyleTabIndex = Math.max(
    0,
    styleTabNavigationItems.findIndex((item) => item.id === currentStyleTabId),
  );
  const previousStyleTab = styleTabNavigationItems[currentStyleTabIndex - 1] ?? null;
  const nextStyleTab = styleTabNavigationItems[currentStyleTabIndex + 1] ?? null;

  return (
    <RecipeLayout isGenerating={isGenerating} className="flex size-full">
      {/* LEFT: VISUAL CONTEXT PREVIEW */}
      <div className="relative z-10 hidden h-full w-[28%] min-w-[260px] shrink-0 flex-col overflow-y-auto p-4 2xl:w-[24%] xl:flex custom-scrollbar">
        <div className="flex min-h-full w-full flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-black text-white uppercase tracking-tighter">
                References
              </h2>
              <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest mt-1">
                {referenceImages.length}/{MAX_STYLE_REFERENCE_IMAGES} Images
              </p>
            </div>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="rounded-[6px] border border-white/8 bg-white/[0.025] p-1.5"
          >
            <input
              type="file"
              ref={fileInputRef}
              aria-label="Upload reference images"
              onChange={(e) => {
                if (e.target.files) {
                  onFileSelect(Array.from(e.target.files).slice(0, referenceSlotsRemaining));
                  e.target.value = '';
                }
              }}
              className="hidden"
              accept="image/*"
              multiple
            />

            <div className="grid grid-cols-5 gap-1.5">
              {Array.from({ length: MAX_STYLE_REFERENCE_IMAGES }).map((_, index) => {
                const image = referenceImages[index];
                const isAddSlot =
                  !image && index === referenceImages.length && referenceSlotsRemaining > 0;

                if (image) {
                  return (
                    <div
                      key={image.id}
                      data-style-reference-image={image.id}
                      className="group/reference relative h-12 overflow-hidden rounded-md border border-white/10 bg-zinc-950"
                    >
                      <img
                        src={image.dataUrl}
                        alt=""
                        width={80}
                        height={48}
                        className="size-full object-contain p-0.5 opacity-95 transition-opacity group-hover/reference:opacity-100"
                      />
                      <div className="absolute left-1 top-1 rounded-sm border border-black/30 bg-black/55 px-1 py-0.5 text-[7px] font-black tabular-nums text-white/80 backdrop-blur">
                        {index + 1}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateConfig(
                            'attachments',
                            config.attachments.filter((attachment) => attachment.id !== image.id),
                          )
                        }
                        className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-md border border-red-400/20 bg-red-500/15 text-red-200 opacity-0 transition-[opacity,background-color,color] hover:bg-red-500 hover:text-white group-hover/reference:opacity-100"
                        aria-label={`Remove reference image ${index + 1}`}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  );
                }

                if (isAddSlot) {
                  return (
                    <button
                      type="button"
                      key="add-reference"
                      data-style-reference-add
                      onClick={() => fileInputRef.current?.click()}
                      className="group/add flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md border border-dashed border-white/12 bg-zinc-950/70 text-zinc-500 transition-[border-color,background-color,color] hover:border-white/24 hover:bg-white/6 hover:text-white"
                    >
                      <Upload size={14} />
                      <span className="max-w-full truncate px-1 text-[7px] font-black uppercase tracking-widest">
                        Add
                      </span>
                    </button>
                  );
                }

                return (
                  <div
                    key={`empty-reference-${index}`}
                    data-style-reference-empty={index}
                    className="flex h-12 items-center justify-center rounded-md border border-white/6 bg-zinc-950/40 text-zinc-700"
                    aria-hidden="true"
                  >
                    <ImageIcon size={13} />
                  </div>
                );
              })}
            </div>
          </div>

          <div
            data-style-preview-card
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="relative min-h-[480px] flex-1 overflow-hidden rounded-[6px] border border-white/18 bg-zinc-950 shadow-[0_30px_90px_rgba(0,0,0,0.52)] ring-1 ring-white/8"
          >
            {resolvedHoveredPresetPreview?.imageSrc ? (
              <img
                src={resolvedHoveredPresetPreview.imageSrc}
                width={480}
                height={640}
                className="absolute inset-0 size-full object-cover"
                alt={resolvedHoveredPresetPreview.name}
              />
            ) : referenceImages[0] ? (
              <img
                src={referenceImages[0].dataUrl}
                width={480}
                height={480}
                className="absolute inset-0 size-full object-cover opacity-95"
                alt=""
              />
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="absolute inset-3 flex items-center justify-center rounded-[6px] border border-dashed border-white/12 bg-white/[0.025] text-zinc-600 transition-[border-color,background-color,color] hover:border-white/22 hover:bg-white/[0.045] hover:text-zinc-300"
              >
                <div className="flex flex-col items-center gap-3">
                  <div className="flex size-14 items-center justify-center rounded-[6px] border border-white/10 bg-white/5">
                    <Upload size={24} />
                  </div>
                  <span className="text-[9px] font-black uppercase tracking-[0.24em]">
                    Drop reference image
                  </span>
                </div>
              </button>
            )}

            {resolvedHoveredPresetPreview && (
              <>
                <div className="absolute inset-0 bg-linear-to-t from-black/90 via-black/20 to-black/5" />
                <div className="absolute inset-x-0 bottom-0 p-3">
                  <div className="max-w-[94%] rounded-[6px] border border-white/12 bg-zinc-950/62 px-3 py-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.34)] backdrop-blur-2xl">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="rounded-full border border-white/10 bg-white/6 px-2 py-1 text-[7px] font-black uppercase tracking-[0.2em] text-white/65">
                        {resolvedHoveredPresetPreview.packName}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/6 px-2 py-1 text-[7px] font-black uppercase tracking-[0.2em] text-zinc-300/80">
                        {resolvedHoveredPresetPreview.category}
                      </span>
                    </div>
                    <h3 className="mt-2 truncate text-xs font-black uppercase tracking-[0.02em] text-white">
                      {resolvedHoveredPresetPreview.name}
                    </h3>
                    <p className="mt-1.5 line-clamp-2 text-[9px] leading-relaxed text-zinc-200/78">
                      {resolvedHoveredPresetPreview.aesthetic}
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT: STYLE BROWSER */}
      <div
        data-style-browser-root
        className="vt-style-browser-surface relative flex h-full min-w-0 flex-1 flex-col bg-[#060606]"
      >
        <div className="absolute inset-0 opacity-[0.02] pointer-events-none" />

        <div className="xl:hidden border-b border-white/5 bg-zinc-950/72 px-3 py-2 backdrop-blur-md">
          <details className="group rounded-[6px] border border-white/8 bg-white/[0.025]">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-zinc-500">
                  Style Setup
                </div>
                <div className="mt-0.5 truncate text-xs font-black uppercase tracking-tight text-white">
                  {selectedStyles.length} styles / {referenceImages.length} refs
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                    fileInputRef.current?.click();
                  }}
                  disabled={referenceSlotsRemaining <= 0}
                  className="flex size-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
                  aria-label="Add style reference"
                >
                  <Upload size={15} />
                </button>
                <span className="rounded-lg border border-white/8 bg-black/30 px-2 py-1 text-[9px] font-black uppercase tracking-widest text-zinc-400">
                  Edit
                </span>
              </div>
            </summary>

            <div className="grid gap-3 border-t border-white/6 p-3">
              <div className="rounded-[6px] border border-white/6 bg-black/20 p-2">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500">
                    References
                  </span>
                  <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-600">
                    {referenceImages.length}/{MAX_STYLE_REFERENCE_IMAGES}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {Array.from({ length: MAX_STYLE_REFERENCE_IMAGES }).map((_, index) => {
                    const image = referenceImages[index];
                    if (!image) {
                      return (
                        <button
                          type="button"
                          key={`mobile-reference-empty-${index}`}
                          onClick={() => fileInputRef.current?.click()}
                          disabled={
                            index !== referenceImages.length || referenceSlotsRemaining <= 0
                          }
                          className="flex h-12 items-center justify-center rounded-md border border-dashed border-white/10 bg-zinc-950/70 text-zinc-600 disabled:pointer-events-none disabled:opacity-45"
                          aria-label={`Add reference image ${index + 1}`}
                        >
                          {index === referenceImages.length && referenceSlotsRemaining > 0 ? (
                            <Upload size={13} />
                          ) : (
                            <ImageIcon size={13} />
                          )}
                        </button>
                      );
                    }
                    return (
                      <div
                        key={image.id}
                        className="group/reference-mobile relative h-12 overflow-hidden rounded-md border border-white/10 bg-zinc-950"
                      >
                        <img
                          src={image.dataUrl}
                          alt=""
                          className="size-full object-contain p-0.5"
                          loading="lazy"
                          decoding="async"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateConfig(
                              'attachments',
                              config.attachments.filter((attachment) => attachment.id !== image.id),
                            )
                          }
                          className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-md bg-black/65 text-red-200 opacity-100"
                          aria-label={`Remove reference image ${index + 1}`}
                        >
                          <X size={11} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-[6px] border border-white/6 bg-black/20 p-2">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500">
                    Style Slots
                  </span>
                  {selectedStyles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedStyles([])}
                      className="rounded-lg border border-white/8 bg-white/5 px-2 py-1 text-[8px] font-black uppercase tracking-widest text-zinc-400"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="flex max-h-44 flex-col gap-2 overflow-y-auto pr-1 custom-scrollbar">
                  {selectedStyles.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-white/8 bg-white/[0.02] px-3 py-4 text-center text-[9px] font-black uppercase tracking-widest text-zinc-600">
                      Pick styles from the browser
                    </div>
                  ) : (
                    selectedStyles.map((slot, index) => {
                      const slotCardImage = resolveStylePresetPrimaryCardImage(
                        selectedStyleVisualStateById.get(slot.preset.id),
                      );
                      return (
                        <div
                          key={slot.preset.id}
                          className="rounded-[6px] border border-white/8 bg-zinc-950/80 p-2"
                        >
                          <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_2rem] items-start gap-2">
                            <div className="relative aspect-[2/3] w-[2.75rem] overflow-hidden rounded-[6px] border border-white/10 bg-zinc-950">
                              {slotCardImage ? (
                                <img
                                  src={slotCardImage.src}
                                  alt=""
                                  className="size-full object-cover"
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : (
                                <div
                                  className={`flex size-full items-center justify-center ${PACK_THEMES[slot.packId]?.text ?? 'text-zinc-300'}`}
                                >
                                  {getPackIcon(slot.packId)}
                                </div>
                              )}
                              <div className="absolute left-1 top-1 rounded-[4px] bg-black/55 px-1 text-[7px] font-black text-white/80">
                                {index + 1}
                              </div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[8px] font-black uppercase tracking-widest text-zinc-500">
                                {slot.packName}
                              </div>
                              <div className="truncate text-[11px] font-black uppercase tracking-tight text-white">
                                {slot.preset.name}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeSelectedStyle(slot.preset.id)}
                              className="flex size-8 shrink-0 items-center justify-center rounded-[6px] border border-white/10 bg-white/5 text-zinc-400"
                              aria-label={`Remove ${slot.preset.name}`}
                            >
                              <X size={13} />
                            </button>
                          </div>
                          <div className="mt-2 flex items-center gap-2">
                            <Palette className="size-3 shrink-0 text-zinc-500" />
                            <input
                              type="range"
                              min={0.1}
                              max={1}
                              step={0.05}
                              value={slot.strength}
                              onChange={(event) =>
                                updateSelectedStyleStrength(
                                  slot.preset.id,
                                  Number(event.target.value),
                                )
                              }
                              className="h-1 min-w-0 flex-1 accent-white"
                              aria-label={`Style Strength ${slot.preset.name}`}
                            />
                            <span className="w-8 text-right text-[8px] font-black tabular-nums text-zinc-400">
                              {formatStyleStrength(slot.strength)}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleGenerateSelectedStyles}
                  disabled={selectedStyles.length === 0}
                  data-style-generate-button
                  data-generate-active={isGenerating ? 'true' : 'false'}
                  className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-[6px] border border-accent-400/20 bg-accent-500/18 px-4 text-[10px] font-black uppercase tracking-widest text-accent-100 transition-[background-color,border-color,opacity] disabled:cursor-not-allowed disabled:border-white/8 disabled:bg-white/5 disabled:text-zinc-600"
                >
                  <Play size={15} />
                  {isGenerating ? 'Queue' : 'Generate'}
                </button>
              </div>
            </div>
          </details>
        </div>

        {/* Pack Tabs */}
        <div className="vt-recipe-tabs vt-style-tabs z-20 flex h-11 items-center gap-1.5 overflow-x-auto border-b border-white/5 bg-zinc-950/40 py-0 pl-3 pr-1 backdrop-blur-md custom-scrollbar sm:h-12 sm:pl-6 sm:pr-2">
          <div className="mr-1 flex shrink-0 items-center gap-1 rounded-[6px] border border-white/5 bg-zinc-950/55 p-1">
            <button
              type="button"
              onClick={() => previousStyleTab && navigateToStyleTab(previousStyleTab.id)}
              disabled={!previousStyleTab}
              data-style-tab-previous
              aria-label="Previous style tab"
              title={previousStyleTab ? `Previous: ${previousStyleTab.label}` : 'No previous tab'}
              className="flex size-7 items-center justify-center rounded-[6px] text-zinc-400 transition-[background-color,color,opacity] hover:bg-white/6 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              onClick={() => nextStyleTab && navigateToStyleTab(nextStyleTab.id)}
              disabled={!nextStyleTab}
              data-style-tab-next
              aria-label="Next style tab"
              title={nextStyleTab ? `Next: ${nextStyleTab.label}` : 'No next tab'}
              className="flex size-7 items-center justify-center rounded-[6px] text-zinc-400 transition-[background-color,color,opacity] hover:bg-white/6 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigateToStyleTab(STYLE_PACKS_TAB_ID)}
            data-style-tab-url={`#${getStyleTabHash(STYLE_PACKS_TAB_ID)}`}
            className={`
                  group relative h-8 shrink-0 overflow-hidden rounded-[6px] px-2.5 transition-[background-color,border-color,color,box-shadow] duration-200 flex items-center gap-2
                    ${
                      isPackLandingOpen
                        ? 'bg-zinc-800 border border-white/10 text-white shadow-lg'
                        : 'bg-transparent hover:bg-white/5 text-zinc-500 hover:text-zinc-300'
                    }
                `}
          >
            <Layers size={16} />
            {isPackLandingOpen && (
              <span className="whitespace-nowrap text-[9px] font-black uppercase tracking-widest">
                Packs
              </span>
            )}
          </button>

          {/* Standard Packs */}
          {STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => {
            const isActive = !isPackLandingOpen && currentPackId === pack.id;
            const theme = PACK_THEMES[pack.id] || PACK_THEMES['fixture_pack'];

            return (
              <button
                type="button"
                key={pack.id}
                data-style-pack-id={pack.id}
                data-style-pack-active={isActive ? 'true' : 'false'}
                data-style-tab-url={`#${getStyleTabHash(pack.id)}`}
                onClick={() => navigateToStyleTab(pack.id)}
                className={`
                      group relative h-8 shrink-0 overflow-hidden rounded-[6px] px-2.5 transition-[background-color,border-color,color,box-shadow] duration-200 flex items-center gap-2
                            ${
                              isActive
                                ? `bg-zinc-800 border border-white/10 text-white shadow-lg`
                                : 'bg-transparent hover:bg-white/5 text-zinc-500 hover:text-zinc-300'
                            }
                        `}
              >
                <div className={`relative z-10 transition-colors ${isActive ? theme.text : ''}`}>
                  {getPackIcon(pack.id)}
                </div>

                {isActive && (
                  <span className="relative z-10 whitespace-nowrap text-[9px] font-black uppercase tracking-widest">
                    {pack.name}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => navigateToStyleTab(FAVORITES_PACK_ID)}
            data-style-tab-url={`#${getStyleTabHash(FAVORITES_PACK_ID)}`}
            className={`
                  group sticky right-0 z-20 ml-auto h-8 shrink-0 overflow-hidden rounded-[6px] px-2.5 backdrop-blur-md transition-[background-color,border-color,color,box-shadow] duration-200 flex items-center gap-2
                    ${
                      !isPackLandingOpen && currentPackId === FAVORITES_PACK_ID
                        ? `bg-rose-950 border border-rose-500/50 text-rose-400 shadow-lg`
                        : 'bg-zinc-950/45 text-zinc-500 hover:bg-white/5 hover:text-rose-400'
                    }
                `}
            title="Favorite styles"
          >
            <Heart
              size={16}
              fill={
                !isPackLandingOpen && currentPackId === FAVORITES_PACK_ID ? 'currentColor' : 'none'
              }
            />
            <span className="whitespace-nowrap text-[9px] font-black uppercase tracking-widest">
              Favorites
            </span>
          </button>
        </div>

        {isPackLandingOpen ? (
          <div className="flex-1 overflow-y-auto px-4 py-4 custom-scrollbar sm:px-8 sm:py-5">
            <div className="mb-3 flex flex-col gap-1">
              <h2 className="vt-style-pack-title text-2xl font-black uppercase tracking-normal text-white sm:tracking-tight">
                Style Packs
              </h2>
              <p className="max-w-3xl text-[10px] font-medium leading-relaxed text-zinc-500">
                Curated visual systems for controlled style direction.
              </p>
            </div>

            <div className="grid grid-cols-[repeat(auto-fill,minmax(158px,1fr))] gap-2 pb-16 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] xl:grid-cols-[repeat(auto-fill,minmax(204px,1fr))]">
              {STYLE_RUNTIME_PACK_SUMMARIES.map((pack, index) => {
                const theme = PACK_THEMES[pack.id] || PACK_THEMES['fixture_pack'];
                return (
                  <StylePackFolderCard
                    key={pack.id}
                    pack={pack}
                    index={index}
                    theme={theme}
                    onOpen={() => navigateToStyleTab(pack.id)}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div data-style-folder={currentPackId} className="flex min-h-0 flex-1 flex-col">
            {/* Pack Header Info + Search Bar */}
            <div className="flex flex-col gap-2 border-b border-white/5 px-4 py-1.5 sm:flex-row sm:items-start sm:justify-between sm:px-8">
              <div className="min-w-0 pt-1">
                <h2
                  className={`vt-style-pack-title truncate text-lg font-black uppercase tracking-tighter transition-colors duration-300 sm:text-xl ${activeTheme.text}`}
                >
                  {activePack.name}
                </h2>
                <p className="line-clamp-1 text-[10px] font-medium leading-relaxed text-zinc-500">
                  {activePack.description}
                </p>
              </div>

              {/* Search & Filter Toolbar */}
              <div className="vt-style-actionbar flex shrink-0 flex-nowrap items-center gap-1.5 rounded-[6px] border border-white/5 p-1">
                <div className="flex min-w-0 w-40 items-center gap-2 rounded-[6px] border border-white/5 bg-zinc-950/40 px-3 py-1.5 2xl:w-48">
                  <Search size={14} className="text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Search styles..."
                    value={searchQuery}
                    onChange={(e) =>
                      setBrowserState((prev) => ({ ...prev, searchQuery: e.target.value }))
                    }
                    aria-label="Search styles"
                    className="bg-transparent border-none outline-none text-[11px] text-white placeholder-zinc-600 w-full font-medium"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setBrowserState((prev) => ({ ...prev, searchQuery: '' }))}
                    >
                      <X size={12} className="text-zinc-500 hover:text-white" />
                    </button>
                  )}
                </div>

                <div className="h-6 w-px bg-white/5" />

                <button
                  type="button"
                  onClick={() =>
                    setBrowserState((prev) => ({ ...prev, isCatalogSearchOpen: true }))
                  }
                  data-style-open-catalog
                  className="flex h-8 items-center gap-2 rounded-[6px] px-2.5 text-[9px] font-black uppercase tracking-widest text-zinc-500 transition-colors hover:bg-white/5 hover:text-white"
                  title="Open Style Catalog"
                >
                  <BookOpen size={15} />
                  Catalog
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setBrowserState((prev) => ({
                      ...prev,
                      sortOrder: prev.sortOrder === 'az' ? 'za' : 'az',
                    }))
                  }
                  className="rounded-[6px] p-1.5 text-zinc-500 transition-colors hover:bg-white/5 hover:text-white"
                  title={sortOrder === 'az' ? 'Sort A-Z' : 'Sort Z-A'}
                >
                  <ArrowUpDown size={16} />
                </button>

                {currentPackId !== FAVORITES_PACK_ID && (
                  <button
                    type="button"
                    onClick={() =>
                      setBrowserState((prev) => ({
                        ...prev,
                        showFavoritesOnly: !prev.showFavoritesOnly,
                      }))
                    }
                    className={`rounded-[6px] p-1.5 transition-colors ${showFavoritesOnly ? 'text-rose-400 bg-rose-500/10' : 'text-zinc-500 hover:text-white hover:bg-white/5'}`}
                    title="Filter Favorites in this Pack"
                  >
                    <Heart size={16} fill={showFavoritesOnly ? 'currentColor' : 'none'} />
                  </button>
                )}

                <div className="h-6 w-px bg-white/5" />

                <div className="hidden items-center gap-2 rounded-[6px] border border-white/5 bg-zinc-950/40 px-2 py-1 2xl:flex">
                  <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500">
                    Zoom
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={7}
                    step={1}
                    value={gridColumns}
                    onChange={(e) => setGridColumns(Number(e.target.value))}
                    className="h-1.5 w-20 accent-white"
                    aria-label="Style grid zoom"
                    title="Style card columns"
                  />
                  <span className="w-4 text-[9px] font-black text-zinc-300 tabular-nums">
                    {gridColumns}
                  </span>
                </div>
              </div>
            </div>

            {/* The Grid - Grouped by Category */}
            <div
              ref={styleScrollRootRef}
              className="flex-1 overflow-y-auto px-4 pb-12 pt-2 custom-scrollbar sm:px-8"
            >
              <div className="w-full space-y-6 pb-20">
                {/* FAVORITES SECTION (If any exist in current filter and not in favorites tab) */}
                {processedData.favorites.length > 0 && currentPackId !== FAVORITES_PACK_ID && (
                  <StylePresetGroupSection
                    groupKey="favorites"
                    title="Pinned / Favorites"
                    presets={processedData.favorites}
                    expanded={expandedStyleGroups.has('favorites')}
                    gridColumns={gridColumns}
                    scrollRootRef={styleScrollRootRef}
                    scrollContainerWidth={styleScrollWidth}
                    initiallyVisible
                    headerClassName="opacity-100"
                    accentClassName="bg-rose-500"
                    titleClassName="text-rose-400"
                    dividerClassName="bg-linear-to-r from-rose-500/20 to-transparent"
                    showMoreClassName="mt-3 flex h-9 items-center gap-2 rounded-[6px] border border-rose-500/20 bg-rose-500/10 px-3 text-[10px] font-black uppercase tracking-widest text-rose-300 transition-colors hover:bg-rose-500/20"
                    renderPresetCard={renderPresetCard}
                    onShowAll={showAllStylesInGroup}
                  />
                )}

                {/* OTHER CATEGORIES */}
                {visibleStyleGroupEntries.map(([category, presets], index) => {
                  const categoryIdentity = getCategoryVisualIdentity(currentPackId, category);
                  return (
                    <StylePresetGroupSection
                      key={category}
                      groupKey={category}
                      title={category}
                      icon={categoryIdentity?.icon}
                      presets={presets}
                      expanded={expandedStyleGroups.has(category)}
                      gridColumns={gridColumns}
                      scrollRootRef={styleScrollRootRef}
                      scrollContainerWidth={styleScrollWidth}
                      initiallyVisible={index === 0 && processedData.favorites.length === 0}
                      headerClassName=""
                      accentClassName={categoryIdentity?.accentClassName ?? activeTheme.bg}
                      titleClassName={categoryIdentity?.titleClassName ?? 'text-zinc-300'}
                      dividerClassName="bg-white/10"
                      showMoreClassName="mt-3 flex h-9 items-center gap-2 rounded-[6px] border border-white/10 bg-white/5 px-3 text-[10px] font-black uppercase tracking-widest text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
                      renderPresetCard={renderPresetCard}
                      onShowAll={showAllStylesInGroup}
                    />
                  );
                })}

                {hiddenStyleGroupEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setBrowserState((prev) => ({ ...prev, showAllStyleCategories: true }))
                    }
                    data-style-show-all-categories
                    data-style-hidden-groups={hiddenStyleGroupEntries.length}
                    data-style-hidden-presets={hiddenStylePresetCount}
                    className="flex h-10 items-center gap-2 rounded-[6px] border border-white/10 bg-white/5 px-4 text-[10px] font-black uppercase tracking-widest text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <ChevronRight size={14} />
                    Show {hiddenStyleGroupEntries.length} more categories ({hiddenStylePresetCount}{' '}
                    styles)
                  </button>
                )}

                {processedData.favorites.length === 0 &&
                  Object.keys(processedData.groups).length === 0 && (
                    <div className="h-64 flex flex-col items-center justify-center text-zinc-600 gap-4">
                      <Filter size={32} className="opacity-20" />
                      <span className="text-xs font-bold uppercase tracking-widest">
                        No styles found matching criteria
                      </span>
                    </div>
                  )}
              </div>
            </div>
          </div>
        )}

        {isCatalogSearchOpen && (
          <React.Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading catalog"
                className="absolute inset-0 z-40 grid place-items-center bg-zinc-950/86 text-zinc-500 backdrop-blur-xl"
              />
            }
          >
            <StylePresetCatalogSearchSurface
              onClose={handleCloseCatalogSearch}
              onSelectPreset={handleSelectCatalogPreset}
              onApplyPreset={handleApplyCatalogPreset}
            />
          </React.Suspense>
        )}
      </div>

      <aside className="hidden h-full w-[320px] min-w-[300px] shrink-0 flex-col border-l border-white/5 bg-zinc-950/70 px-4 py-4 2xl:w-[360px] xl:flex">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black uppercase tracking-tighter text-white">
              Style Slots
            </h2>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-zinc-600">
              {selectedStyles.length}/{MAX_SELECTED_STYLE_SLOTS} Selected
            </p>
          </div>
          {selectedStyles.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedStyles([])}
              className="flex size-8 items-center justify-center rounded-[6px] border border-white/10 bg-white/5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
              aria-label="Clear selected styles"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div
          className={`grid grid-cols-2 gap-2 overflow-y-auto custom-scrollbar pr-1 ${
            selectedStyles.length > 0 ? 'min-h-0 flex-1 content-start' : 'shrink-0'
          }`}
        >
          {Array.from({ length: MAX_SELECTED_STYLE_SLOTS }).map((_, index) => {
            const slot = selectedStyles[index];
            const layer = selectedStyleLayers[index];
            const slotCardImage = resolveStylePresetPrimaryCardImage(
              slot ? selectedStyleVisualStateById.get(slot.preset.id) : undefined,
            );
            if (!slot || !layer) {
              return (
                <div
                  key={`empty-${index}`}
                  data-selected-style-empty-slot={index + 1}
                  className="flex aspect-[2/3] min-h-0 flex-col items-center justify-center gap-2 rounded-[6px] border border-dashed border-white/8 bg-white/[0.02] p-3 text-center text-zinc-600"
                >
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-[6px] border border-white/8 bg-white/4">
                    <Palette size={13} />
                  </div>
                  <span className="text-[9px] font-black uppercase tracking-widest">
                    Empty Slot {index + 1}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={slot.preset.id}
                data-selected-style-slot={slot.preset.id}
                data-selected-style-card-image={slotCardImage?.kind ?? 'empty'}
                className="group/slot relative aspect-[2/3] overflow-hidden rounded-[6px] border border-white/10 bg-zinc-950 shadow-[0_14px_30px_rgba(0,0,0,0.22)]"
              >
                {slotCardImage ? (
                  <img
                    src={slotCardImage.src}
                    alt=""
                    width={180}
                    height={270}
                    className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover/slot:scale-[1.025]"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div
                    className={`absolute inset-0 flex items-center justify-center ${PACK_THEMES[slot.packId]?.text ?? 'text-zinc-300'}`}
                  >
                    {getPackIcon(slot.packId)}
                  </div>
                )}

                <div className="absolute inset-0 bg-linear-to-t from-black/92 via-black/18 to-black/18" />

                <div className="absolute left-1.5 top-1.5 rounded-[4px] border border-black/30 bg-black/58 px-1 py-0.5 text-[7px] font-black text-white/80 backdrop-blur">
                  {index + 1}
                </div>
                <button
                  type="button"
                  onClick={() => removeSelectedStyle(slot.preset.id)}
                  className="absolute right-1.5 top-1.5 flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-white/10 bg-black/52 text-zinc-300 opacity-0 backdrop-blur transition-[background-color,color,opacity] hover:bg-red-500/20 hover:text-red-100 group-hover/slot:opacity-100 group-focus-within/slot:opacity-100"
                  aria-label={`Remove ${slot.preset.name}`}
                >
                  <X size={13} />
                </button>

                <div className="absolute inset-x-0 bottom-0 p-2">
                  <div className="mb-1 flex items-center gap-1 text-[7px] font-black uppercase tracking-[0.16em] text-zinc-300/75">
                    <span
                      className={`flex size-4 items-center justify-center rounded-[4px] border border-white/10 bg-black/42 ${PACK_THEMES[slot.packId]?.text ?? 'text-zinc-300'} backdrop-blur`}
                    >
                      {getPackIcon(slot.packId)}
                    </span>
                    <span className="truncate">
                      Slot {index + 1} - {slot.packName}
                    </span>
                  </div>
                  <h3 className="truncate text-[10px] font-black uppercase leading-tight tracking-tight text-white">
                    {slot.preset.name}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-[8px] leading-relaxed text-zinc-300/82">
                    {layer.aesthetic}
                  </p>

                  <div className="mt-2 flex items-center gap-1.5">
                    <Palette className="size-3 shrink-0 text-zinc-400" />
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={slot.strength}
                      onChange={(event) =>
                        updateSelectedStyleStrength(slot.preset.id, Number(event.target.value))
                      }
                      className="h-1 min-w-0 flex-1 accent-white"
                      aria-label={`Style Strength ${slot.preset.name}`}
                      data-selected-style-strength={slot.preset.id}
                    />
                    <span className="w-7 text-right text-[8px] font-black tabular-nums text-zinc-300">
                      {formatStyleStrength(slot.strength)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleGenerateSelectedStyles}
          disabled={selectedStyles.length === 0}
          data-style-generate-button
          data-generate-active={isGenerating ? 'true' : 'false'}
          className="mt-3 flex h-11 items-center justify-center gap-2 rounded-[6px] border border-accent-400/20 bg-accent-500/18 px-4 text-[10px] font-black uppercase tracking-widest text-accent-100 transition-[background-color,border-color,opacity] hover:border-accent-300/35 hover:bg-accent-500/25 disabled:cursor-not-allowed disabled:border-white/8 disabled:bg-white/5 disabled:text-zinc-600"
        >
          <Play size={16} />
          {isGenerating ? 'Queue' : 'Generate'}
        </button>
      </aside>
    </RecipeLayout>
  );
};
