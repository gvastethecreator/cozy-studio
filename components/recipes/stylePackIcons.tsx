import {
  Book,
  Bookmark,
  Box3dCenter,
  Building,
  Camera,
  Car,
  Coins,
  ColorFilter,
  Compass,
  CreditCard,
  Crown,
  DesignPencil,
  Droplet,
  EditPencil,
  Emoji,
  EmojiPuzzled,
  FireFlame,
  Fish,
  Flash,
  Frame,
  Gamepad,
  GitBranch,
  GlassFragile,
  Globe,
  Heart,
  HistoricShieldAlt,
  Leaf,
  MagicWand,
  Map as MapIcon,
  MaskSquare,
  Medal,
  MoonSat,
  Movie,
  MultiplePages,
  Page,
  Palette,
  PerspectiveView,
  Printer,
  Puzzle,
  Shield,
  Shirt,
  Sparks,
  Star,
  Strategy,
  SunLight,
  TextBox,
  Threads,
  Tools,
  Tower,
  TriangleFlag,
  Tv,
  UserSquare,
  ViewGrid,
  WarningTriangle,
  Wolf,
} from 'iconoir-react';
import { getInstalledStylePackSummary } from '../../lib/installedStylePacks';
import { FAVORITES_PACK_ID } from './styleTabRouting';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';

/** Generic icon vocabulary selectable by style-pack extensions via `stylePack.icon` (ADR 0011). */
const ICON_BY_NAME = new Map<string, typeof MultiplePages>([
  ['book', Book],
  ['bookmark', Bookmark],
  ['box-3d', Box3dCenter],
  ['building', Building],
  ['camera', Camera],
  ['car', Car],
  ['coins', Coins],
  ['color-filter', ColorFilter],
  ['compass', Compass],
  ['credit-card', CreditCard],
  ['crown', Crown],
  ['design-pencil', DesignPencil],
  ['droplet', Droplet],
  ['edit-pencil', EditPencil],
  ['emoji', Emoji],
  ['emoji-puzzled', EmojiPuzzled],
  ['fire-flame', FireFlame],
  ['fish', Fish],
  ['flash', Flash],
  ['frame', Frame],
  ['gamepad', Gamepad],
  ['git-branch', GitBranch],
  ['glass-fragile', GlassFragile],
  ['globe', Globe],
  ['heart', Heart],
  ['historic-shield', HistoricShieldAlt],
  ['leaf', Leaf],
  ['magic-wand', MagicWand],
  ['map', MapIcon],
  ['mask-square', MaskSquare],
  ['medal', Medal],
  ['moon-sat', MoonSat],
  ['movie', Movie],
  ['multiple-pages', MultiplePages],
  ['page', Page],
  ['palette', Palette],
  ['perspective-view', PerspectiveView],
  ['printer', Printer],
  ['puzzle', Puzzle],
  ['shield', Shield],
  ['shirt', Shirt],
  ['sparks', Sparks],
  ['star', Star],
  ['strategy', Strategy],
  ['sun-light', SunLight],
  ['text-box', TextBox],
  ['threads', Threads],
  ['tools', Tools],
  ['tower', Tower],
  ['triangle-flag', TriangleFlag],
  ['tv', Tv],
  ['user-square', UserSquare],
  ['view-grid', ViewGrid],
  ['warning-triangle', WarningTriangle],
  ['wolf', Wolf],
]);

function resolvePackIconComponent(id: string, explicitIconName?: string) {
  if (explicitIconName) return ICON_BY_NAME.get(explicitIconName) ?? MultiplePages;
  if (id === USER_STYLE_PACK_ID) return Sparks;
  if (id === FAVORITES_PACK_ID) return Heart;
  const declared = getInstalledStylePackSummary(id)?.icon;
  return (declared ? ICON_BY_NAME.get(declared) : undefined) ?? MultiplePages;
}

export function getPackIcon(id: string, size = 18, iconName?: string) {
  const Icon = resolvePackIconComponent(id, iconName);
  return (
    <Icon
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
      width={size}
      height={size}
      fill={id === FAVORITES_PACK_ID ? 'currentColor' : 'none'}
    />
  );
}
