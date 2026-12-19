import {
  IconBoltFilled as Bolt,
  IconBookFilled as BookOpen,
  IconCube as Box,
  IconBuilding as Building,
  IconCameraFilled as Camera,
  IconMovieFilled as Clapperboard,
  IconDeviceGamepad2Filled as Gamepad2,
  IconHeartFilled as HeartSolid,
  IconStack2Filled as Layers,
  IconMoonStars as MoonStars,
  IconPaletteFilled as Palette,
  IconPencilFilled as PenTool,
  IconPlayerPlayFilled as Play,
  IconSearchFilled as Search,
  IconShirtFilled as Shirt,
  IconAdjustmentsHorizontalFilled as SlidersHorizontal,
  IconMoodSmileFilled as SmilePlus,
  IconSparklesFilled as Sparkles,
  IconClockFilled as Clock,
  IconShieldFilled as Sword,
  IconDeviceTvFilled as Tv,
  IconWandFilled as Wand2,
} from '@tabler/icons-react';
import type React from 'react';
import { getInstalledStylePackSummary } from '../../lib/installedStylePacks';
import { STYLE_PACK_ACCENTS, type StylePackAccent } from '../../packages/shared/src/extensions';
import type { StyleCollection } from './styles/collections';
import type { StyleTheme } from './StyleRecipeNavigationPanel';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';

const FAVORITES_PACK_ID = 'favorites';

/** Generic accent palette for style packs and collections (ADR 0011). */
export const STYLE_ACCENT_THEMES: Readonly<Record<StylePackAccent, StyleTheme>> = {
  sky: {
    color: 'sky',
    bg: 'bg-sky-500',
  },
  rose: {
    color: 'rose',
    bg: 'bg-rose-500',
  },
  cyan: {
    color: 'cyan',
    bg: 'bg-cyan-500',
  },
  indigo: {
    color: 'indigo',
    bg: 'bg-indigo-500',
  },
  fuchsia: {
    color: 'fuchsia',
    bg: 'bg-fuchsia-500',
  },
  red: {
    color: 'red',
    bg: 'bg-red-600',
  },
  amber: {
    color: 'amber',
    bg: 'bg-amber-500',
  },
  emerald: {
    color: 'emerald',
    bg: 'bg-emerald-500',
  },
  violet: {
    color: 'violet',
    bg: 'bg-violet-500',
  },
  lime: {
    color: 'lime',
    bg: 'bg-lime-500',
  },
  blue: {
    color: 'blue',
    bg: 'bg-blue-500',
  },
  orange: {
    color: 'orange',
    bg: 'bg-orange-500',
  },
  pink: {
    color: 'pink',
    bg: 'bg-pink-500',
  },
  teal: {
    color: 'teal',
    bg: 'bg-teal-500',
  },
  green: {
    color: 'green',
    bg: 'bg-green-500',
  },
};

export const PERSONAL_PACK_THEMES: Readonly<Record<string, StyleTheme>> = {
  [USER_STYLE_PACK_ID]: STYLE_ACCENT_THEMES.sky,
  [FAVORITES_PACK_ID]: {
    color: 'rose',
    bg: 'bg-rose-600',
  },
};

const FALLBACK_ACCENTS: readonly StylePackAccent[] = STYLE_PACK_ACCENTS.filter(
  (accent) => accent !== 'sky',
);

export function resolveStylePackAccent(packId: string): StylePackAccent {
  if (packId === USER_STYLE_PACK_ID) return 'sky';
  if (packId === FAVORITES_PACK_ID) return 'rose';
  const declared = getInstalledStylePackSummary(packId)?.accent;
  if (declared) return declared;
  let hash = 2166136261;
  for (let index = 0; index < packId.length; index += 1) {
    hash ^= packId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return FALLBACK_ACCENTS[(hash >>> 0) % FALLBACK_ACCENTS.length] ?? 'cyan';
}

export function getStylePackTheme(packId: string): StyleTheme {
  return PERSONAL_PACK_THEMES[packId] ?? STYLE_ACCENT_THEMES[resolveStylePackAccent(packId)];
}

export const COLLECTION_FAMILY_THEMES: Record<string, StyleTheme> = {
  personal: STYLE_ACCENT_THEMES.sky,
  capture_reality: STYLE_ACCENT_THEMES.cyan,
  screen_motion: STYLE_ACCENT_THEMES.indigo,
  illustration_art_media: STYLE_ACCENT_THEMES.fuchsia,
  design_assets_materials: STYLE_ACCENT_THEMES.lime,
  worlds_genres: STYLE_ACCENT_THEMES.teal,
  experimental_play: STYLE_ACCENT_THEMES.blue,
};

export function getStyleCollectionIcon(icon: string, size = 18): React.ReactNode {
  switch (icon) {
    case 'sparkles':
      return <Sparkles width={size} height={size} />;
    case 'heart':
      return <HeartSolid width={size} height={size} />;
    case 'clock':
      return <Clock width={size} height={size} />;
    case 'camera':
      return <Camera width={size} height={size} />;
    case 'film':
    case 'clapperboard':
      return <Clapperboard width={size} height={size} />;
    case 'bolt':
    case 'zap':
      return <Bolt width={size} height={size} />;
    case 'scan':
      return <Search width={size} height={size} />;
    case 'tv':
      return <Tv width={size} height={size} />;
    case 'play':
      return <Play width={size} height={size} />;
    case 'book':
      return <BookOpen width={size} height={size} />;
    case 'palette':
    case 'brush':
      return <Palette width={size} height={size} />;
    case 'pen':
      return <PenTool width={size} height={size} />;
    case 'wand':
      return <Wand2 width={size} height={size} />;
    case 'box':
      return <Box width={size} height={size} />;
    case 'layers':
    case 'grid':
      return <Layers width={size} height={size} />;
    case 'shirt':
      return <Shirt width={size} height={size} />;
    case 'building':
      return <Building width={size} height={size} />;
    case 'gamepad':
      return <Gamepad2 width={size} height={size} />;
    case 'moon':
    case 'moon-stars':
      return <MoonStars width={size} height={size} />;
    case 'sword':
      return <Sword width={size} height={size} />;
    case 'sliders':
      return <SlidersHorizontal width={size} height={size} />;
    case 'smile':
      return <SmilePlus width={size} height={size} />;
    default:
      return <Layers width={size} height={size} />;
  }
}

export function getStyleCollectionTheme(collection: StyleCollection): StyleTheme {
  return COLLECTION_FAMILY_THEMES[collection.familyId] ?? STYLE_ACCENT_THEMES.cyan;
}
