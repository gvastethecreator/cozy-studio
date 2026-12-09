import { getInstalledStylePackSummary } from '../../lib/installedStylePacks';
import type { StylePackAccent } from '../../packages/shared/src/extensions';

export type StyleCategoryIconId =
  | 'archive'
  | 'bolt'
  | 'box'
  | 'briefcase'
  | 'building'
  | 'camera'
  | 'cpu'
  | 'folder'
  | 'gamepad'
  | 'layers'
  | 'leaf'
  | 'moon'
  | 'pen'
  | 'play'
  | 'shirt'
  | 'sliders'
  | 'sparkles'
  | 'sun'
  | 'tv'
  | 'user'
  | 'wand';

const KNOWN_CATEGORY_ICONS = new Set<string>([
  'archive',
  'bolt',
  'box',
  'briefcase',
  'building',
  'camera',
  'cpu',
  'folder',
  'gamepad',
  'layers',
  'leaf',
  'moon',
  'pen',
  'play',
  'shirt',
  'sliders',
  'sparkles',
  'sun',
  'tv',
  'user',
  'wand',
]);

export interface StyleCategoryIdentity {
  iconId: StyleCategoryIconId;
  accentClassName: string;
  titleClassName: string;
  categoryId: string;
}

const ACCENT_CATEGORY_STYLES: Readonly<
  Record<StylePackAccent, { accentClassName: string; titleClassName: string }>
> = {
  sky: { accentClassName: 'bg-sky-500', titleClassName: 'text-sky-300' },
  rose: { accentClassName: 'bg-rose-500', titleClassName: 'text-rose-300' },
  cyan: { accentClassName: 'bg-cyan-500', titleClassName: 'text-cyan-300' },
  indigo: { accentClassName: 'bg-indigo-500', titleClassName: 'text-indigo-300' },
  fuchsia: { accentClassName: 'bg-fuchsia-500', titleClassName: 'text-fuchsia-300' },
  red: { accentClassName: 'bg-red-500', titleClassName: 'text-red-300' },
  amber: { accentClassName: 'bg-amber-500', titleClassName: 'text-amber-300' },
  emerald: { accentClassName: 'bg-emerald-500', titleClassName: 'text-emerald-300' },
  violet: { accentClassName: 'bg-violet-500', titleClassName: 'text-violet-300' },
  lime: { accentClassName: 'bg-lime-500', titleClassName: 'text-lime-300' },
  blue: { accentClassName: 'bg-blue-500', titleClassName: 'text-blue-300' },
  orange: { accentClassName: 'bg-orange-500', titleClassName: 'text-orange-300' },
  pink: { accentClassName: 'bg-pink-500', titleClassName: 'text-pink-300' },
  teal: { accentClassName: 'bg-teal-500', titleClassName: 'text-teal-300' },
  green: { accentClassName: 'bg-green-500', titleClassName: 'text-green-300' },
};

const PERSONAL_CATEGORY_THEMES: Readonly<
  Record<string, { accentClassName: string; titleClassName: string }>
> = {
  user_styles: ACCENT_CATEGORY_STYLES.sky,
  favorites: ACCENT_CATEGORY_STYLES.rose,
};

const FALLBACK_THEME = {
  accentClassName: 'bg-[color:var(--wb-muted)]',
  titleClassName: 'text-[color:var(--wb-ink)]',
};

export function normalizeStyleCategoryId(title: string) {
  return title
    .toLowerCase()
    .replace(/^\d+\.\s*/, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function iconFromCategoryId(categoryId: string): StyleCategoryIconId {
  if (/(portrait|studio|face|character)/.test(categoryId)) return 'user';
  if (/(lighting|light|atmosphere|sun)/.test(categoryId)) return 'sun';
  if (/(film|analog|camera|photo|documentary|street)/.test(categoryId)) return 'camera';
  if (/(commercial|product|heist|horror|underworld)/.test(categoryId)) return 'briefcase';
  if (/(nature|wildlife|wilderness|garden|landscape|leaf)/.test(categoryId)) return 'leaf';
  if (/(technical|specialist|sensor|diagram|mecha|cyber|sci-fi|mech)/.test(categoryId)) {
    return 'cpu';
  }
  if (/(animation|anime|cartoon|manga|shojo|shonen)/.test(categoryId)) return 'play';
  if (/(cgi|render|mesh|3d)/.test(categoryId)) return 'box';
  if (/(comic|illustration|ink|print|drawing|sketch)/.test(categoryId)) return 'pen';
  if (/(architecture|interior|civic|building|siege)/.test(categoryId)) return 'building';
  if (/(fashion|costume|fabric|shirt)/.test(categoryId)) return 'shirt';
  if (/(texture|material|surface|weathering|puzzle|adventure)/.test(categoryId)) return 'layers';
  if (/(abstract|geometric|glitch|surreal)/.test(categoryId)) return 'sparkles';
  if (/(game|dungeon|arena|warfront)/.test(categoryId)) return 'gamepad';
  if (/(mythic|pantheon|ritual|norse|greek|arcane)/.test(categoryId)) return 'moon';
  if (/(punk|neon|cyber)/.test(categoryId)) return 'bolt';
  if (/(sport|speed)/.test(categoryId)) return 'sliders';
  if (/(tv|broadcast|urban|night)/.test(categoryId)) return 'tv';
  return 'folder';
}

export function resolveStyleCategoryIdentity(
  packId: string,
  categoryTitleOrId: string,
): StyleCategoryIdentity {
  const categoryId = normalizeStyleCategoryId(categoryTitleOrId);
  const summary = getInstalledStylePackSummary(packId);
  const theme =
    PERSONAL_CATEGORY_THEMES[packId] ??
    (summary?.accent ? ACCENT_CATEGORY_STYLES[summary.accent] : undefined) ??
    FALLBACK_THEME;
  const declaredIcon = summary?.categoryIcons?.[categoryId];
  const iconId: StyleCategoryIconId =
    declaredIcon && KNOWN_CATEGORY_ICONS.has(declaredIcon)
      ? (declaredIcon as StyleCategoryIconId)
      : iconFromCategoryId(categoryId);
  return {
    iconId,
    accentClassName: theme.accentClassName,
    titleClassName: theme.titleClassName,
    categoryId,
  };
}
