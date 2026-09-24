import {
  IconBolt as Bolt,
  IconBook as BookOpen,
  IconBox as Box,
  IconBuilding as Building,
  IconCamera as Camera,
  IconMovie as Clapperboard,
  IconDeviceGamepad2 as Gamepad2,
  IconHeart as Heart,
  IconStack as Layers,
  IconMoonStars as MoonStars,
  IconPalette as Palette,
  IconPencil as PenTool,
  IconPlayerPlay as Play,
  IconSearch as Search,
  IconShirt as Shirt,
  IconAdjustmentsHorizontal as SlidersHorizontal,
  IconMoodPlus as SmilePlus,
  IconSparkles as Sparkles,
  IconStar as Star,
  IconSword as Sword,
  IconDeviceTv as Tv,
  IconWand as Wand2,
} from '@tabler/icons-react';
import type React from 'react';
import type { StyleCollection } from './styles/collections';
import type { StyleTheme } from './StyleRecipeNavigationPanel';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';

const FAVORITES_PACK_ID = 'favorites';

export const PACK_THEMES: Record<string, StyleTheme> = {
  [USER_STYLE_PACK_ID]: {
    color: 'sky',
    bg: 'bg-sky-500',
    border: 'border-sky-500/2',
    text: 'text-[color:var(--wb-info)]',
  },
  [FAVORITES_PACK_ID]: {
    color: 'rose',
    bg: 'bg-rose-600',
    border: 'border-rose-600/2',
    text: 'text-rose-500',
  },
  fixture_pack: {
    color: 'cyan',
    bg: 'bg-cyan-500',
    border: 'border-cyan-500/2',
    text: 'text-cyan-400',
  }, // Sample Pack A
  fixture_pack: {
    color: 'indigo',
    bg: 'bg-indigo-500',
    border: 'border-indigo-500/2',
    text: 'text-indigo-400',
  }, // Sample Pack B
  fixture_pack: {
    color: 'rose',
    bg: 'bg-rose-500',
    border: 'border-rose-500/2',
    text: 'text-[color:var(--wb-danger)]',
  }, // Sample Pack C
  fixture_pack: {
    color: 'fuchsia',
    bg: 'bg-fuchsia-500',
    border: 'border-fuchsia-500/2',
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
    border: 'border-amber-500/2',
    text: 'text-[color:var(--wb-warning)]',
  }, // Sample Pack E
  fixture_pack: {
    color: 'emerald',
    bg: 'bg-emerald-500',
    border: 'border-emerald-500/2',
    text: 'text-[color:var(--wb-success)]',
  }, // Architecture & Interior
  fixture_pack: {
    color: 'violet',
    bg: 'bg-violet-500',
    border: 'border-violet-500/2',
    text: 'text-violet-400',
  }, // Sample Pack F
  fixture_pack: {
    color: 'lime',
    bg: 'bg-lime-500',
    border: 'border-lime-500/2',
    text: 'text-lime-400',
  }, // Sample Pack G
  fixture_pack: {
    color: 'blue',
    bg: 'bg-blue-500',
    border: 'border-blue-500/2',
    text: 'text-blue-400',
  }, // Sample Pack H
  fixture_pack: {
    color: 'orange',
    bg: 'bg-orange-500',
    border: 'border-orange-500/2',
    text: 'text-orange-400',
  }, // Miscellaneous & Fun
  fixture_pack: {
    color: 'emerald',
    bg: 'bg-emerald-500',
    border: 'border-emerald-500/2',
    text: 'text-[color:var(--wb-success)]',
  }, // Sample Pack I
  fixture_pack: {
    color: 'pink',
    bg: 'bg-pink-500',
    border: 'border-pink-500/2',
    text: 'text-pink-400',
  }, // Anime Character & Lifestyle
  fixture_pack: {
    color: 'violet',
    bg: 'bg-violet-500',
    border: 'border-violet-500/2',
    text: 'text-violet-400',
  }, // Catalog Pack
  fixture_pack: {
    color: 'teal',
    bg: 'bg-teal-500',
    border: 'border-teal-500/2',
    text: 'text-teal-400',
  }, // Sample Pack J
  fixture_pack: {
    color: 'rose',
    bg: 'bg-rose-500',
    border: 'border-rose-500/2',
    text: 'text-[color:var(--wb-danger)]',
  }, // Anime Classics & Prestige
  fixture_pack: {
    color: 'green',
    bg: 'bg-green-500',
    border: 'border-green-500/2',
    text: 'text-green-400',
  }, // Sample Pack K
};

export const COLLECTION_FAMILY_THEMES: Record<string, StyleTheme> = {
  personal: PACK_THEMES[USER_STYLE_PACK_ID],
  capture_reality: PACK_THEMES.fixture_pack,
  screen_motion: PACK_THEMES.fixture_pack,
  illustration_art_media: PACK_THEMES.fixture_pack,
  design_assets_materials: PACK_THEMES.fixture_pack,
  worlds_genres: PACK_THEMES.fixture_pack,
  experimental_play: PACK_THEMES.fixture_pack,
};

export function getPackIcon(id: string): React.ReactNode {
  const size = 18;
  switch (id) {
    case USER_STYLE_PACK_ID:
      return <Sparkles size={size} />;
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

export function getStyleCollectionIcon(icon: string, size = 18): React.ReactNode {
  switch (icon) {
    case 'sparkles':
      return <Sparkles size={size} />;
    case 'heart':
      return <Heart size={size} fill="currentColor" />;
    case 'clock':
      return <Star size={size} />;
    case 'camera':
      return <Camera size={size} />;
    case 'film':
    case 'clapperboard':
      return <Clapperboard size={size} />;
    case 'bolt':
    case 'zap':
      return <Bolt size={size} />;
    case 'scan':
      return <Search size={size} />;
    case 'tv':
      return <Tv size={size} />;
    case 'play':
      return <Play size={size} />;
    case 'book':
      return <BookOpen size={size} />;
    case 'palette':
    case 'brush':
      return <Palette size={size} />;
    case 'pen':
      return <PenTool size={size} />;
    case 'wand':
      return <Wand2 size={size} />;
    case 'box':
      return <Box size={size} />;
    case 'layers':
    case 'grid':
      return <Layers size={size} />;
    case 'shirt':
      return <Shirt size={size} />;
    case 'building':
      return <Building size={size} />;
    case 'gamepad':
      return <Gamepad2 size={size} />;
    case 'moon':
    case 'moon-stars':
      return <MoonStars size={size} />;
    case 'sword':
      return <Sword size={size} />;
    case 'sliders':
      return <SlidersHorizontal size={size} />;
    case 'smile':
      return <SmilePlus size={size} />;
    default:
      return <Layers size={size} />;
  }
}

export function getStyleCollectionTheme(collection: StyleCollection): StyleTheme {
  return COLLECTION_FAMILY_THEMES[collection.familyId] ?? PACK_THEMES.fixture_pack;
}
