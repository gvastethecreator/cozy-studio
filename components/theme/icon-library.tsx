import * as React from 'react';
import tablerCatalog from './icon-catalogs/tabler';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BellRing,
  BookOpen,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  Circle,
  CircleDot,
  CircleSlash,
  Clock,
  CloudSun,
  Code2,
  Compass,
  Copy,
  CreditCard,
  Ellipsis,
  Filter,
  Grid3X3,
  GripVertical,
  Inbox,
  LaptopMinimal,
  LayoutGrid,
  LayoutList,
  LayoutPanelLeft,
  LayoutPanelTop,
  LayoutTemplate,
  Layers,
  List,
  ListOrdered,
  Loader2,
  LoaderCircle,
  Mail,
  Magnet,
  MapPin,
  Megaphone,
  Minus,
  MoreHorizontal,
  MoonStar,
  MousePointer2,
  MousePointerClick,
  Palette,
  PanelLeft,
  PanelTop,
  Pause,
  PenSquare,
  Play,
  Plus,
  Pointer,
  Puzzle,
  Radio,
  Rocket,
  RotateCcw,
  RotateCw,
  Rows3,
  Scan,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  SunDim,
  SunMoon,
  Table,
  Tag,
  Terminal,
  Timer,
  TimerReset,
  Truck,
  Type,
  UserPlus,
  Users,
  Wand,
  Wand2,
  Workflow,
  X,
  Zap,
} from 'lucide-react';

export type IconLibrary = 'lucide' | 'hugeicons' | 'tabler' | 'remix' | 'phosphor';

export type ThemeIconName =
  | 'presets'
  | 'system-core'
  | 'chromatic-lab'
  | 'typography-lab'
  | 'geometric-hardness'
  | 'layout-spacing'
  | 'shadow-engine'
  | 'motion-physics'
  | 'button-feedback'
  | 'atmosphere-lab'
  | 'scroll-mechanics'
  | 'sliders-controls'
  | 'live-preview'
  | 'theme-options'
  | 'quick-presets'
  | 'appearance-light'
  | 'appearance-dark'
  | 'appearance-system';

export type SharedIconProps = {
  className?: string;
  size?: number;
  'data-icon'?: 'inline-start' | 'inline-end';
};

type LoadedIconCatalog = {
  appIcons: Partial<Record<AppIconName, unknown>>;
  themeIcons: Partial<Record<ThemeIconName, unknown>>;
  renderIcon: (icon: unknown, props: SharedIconProps) => React.ReactNode;
};

const IconLibraryContext = React.createContext<IconLibrary>('tabler');

export type AppIconName =
  | 'alert-circle'
  | 'arrow-left'
  | 'arrow-right'
  | 'badge-check'
  | 'bell-ring'
  | 'book-open'
  | 'box'
  | 'check'
  | 'check-circle-2'
  | 'chevron-down'
  | 'chevron-left'
  | 'chevron-right'
  | 'chevron-up'
  | 'chevrons-down-up'
  | 'circle'
  | 'circle-dot'
  | 'circle-slash'
  | 'clock'
  | 'cloud-sun'
  | 'code-2'
  | 'compass'
  | 'copy'
  | 'code'
  | 'credit-card'
  | 'ellipsis'
  | 'filter'
  | 'grid-3x3'
  | 'grip-vertical'
  | 'inbox'
  | 'layout-list'
  | 'layout-panel-left'
  | 'layout-panel-top'
  | 'layout-template'
  | 'layers'
  | 'list'
  | 'list-ordered'
  | 'loader-2'
  | 'loader-circle'
  | 'mail'
  | 'magnet'
  | 'map-pin'
  | 'megaphone'
  | 'minus'
  | 'minus-plus'
  | 'more-horizontal'
  | 'mouse-pointer-2'
  | 'mouse-pointer-click'
  | 'panel-left'
  | 'palette'
  | 'panel-top'
  | 'pause'
  | 'pen-square'
  | 'play'
  | 'plus'
  | 'pointer'
  | 'puzzle'
  | 'radio'
  | 'rocket'
  | 'rotate-ccw'
  | 'rotate-cw'
  | 'rows-3'
  | 'scan'
  | 'search'
  | 'settings-2'
  | 'shield-check'
  | 'shopping-bag'
  | 'skip-back'
  | 'skip-forward'
  | 'sliders-horizontal'
  | 'sparkles'
  | 'square'
  | 'sun-dim'
  | 'sun-moon'
  | 'table'
  | 'tag'
  | 'terminal'
  | 'timer'
  | 'timer-reset'
  | 'truck'
  | 'user-plus'
  | 'users'
  | 'wand'
  | 'wand-2'
  | 'workflow'
  | 'x'
  | 'zap';

type ComponentIcon = React.ComponentType<Record<string, unknown>>;

/**
 * Stable local fallback for quantity-picker style controls.
 * Avoids relying on upstream Lucide exports that may change names between releases.
 */
function MinusPlusIcon({ className, size = 16, ...props }: Record<string, unknown>) {
  const pixelSize = typeof size === 'number' ? size : 16;

  return (
    <svg
      aria-hidden="true"
      className={typeof className === 'string' ? className : undefined}
      fill="none"
      height={pixelSize}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width={pixelSize}
      {...props}
    >
      <path d="M6 12h4" />
      <path d="M14 12h4" />
      <path d="M16 10v4" />
    </svg>
  );
}

const LUCIDE_APP_ICONS: Record<AppIconName, ComponentIcon> = {
  'alert-circle': AlertCircle,
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  'badge-check': BadgeCheck,
  'bell-ring': BellRing,
  'book-open': BookOpen,
  box: Box,
  check: Check,
  'check-circle-2': CheckCircle2,
  'chevron-down': ChevronDown,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-up': ChevronUp,
  'chevrons-down-up': ChevronsDownUp,
  circle: Circle,
  'circle-dot': CircleDot,
  'circle-slash': CircleSlash,
  clock: Clock,
  'cloud-sun': CloudSun,
  'code-2': Code2,
  compass: Compass,
  copy: Copy,
  code: Code2,
  'credit-card': CreditCard,
  ellipsis: Ellipsis,
  filter: Filter,
  'grid-3x3': Grid3X3,
  'grip-vertical': GripVertical,
  inbox: Inbox,
  'layout-list': LayoutList,
  'layout-panel-left': LayoutPanelLeft,
  'layout-panel-top': LayoutPanelTop,
  'layout-template': LayoutTemplate,
  layers: Layers,
  list: List,
  'list-ordered': ListOrdered,
  'loader-2': Loader2,
  'loader-circle': LoaderCircle,
  mail: Mail,
  magnet: Magnet,
  'map-pin': MapPin,
  megaphone: Megaphone,
  minus: Minus,
  'minus-plus': MinusPlusIcon,

  'more-horizontal': MoreHorizontal,
  'mouse-pointer-2': MousePointer2,
  'mouse-pointer-click': MousePointerClick,
  'panel-left': PanelLeft,
  palette: Palette,
  'panel-top': PanelTop,
  pause: Pause,
  'pen-square': PenSquare,
  play: Play,
  plus: Plus,
  pointer: Pointer,
  puzzle: Puzzle,
  radio: Radio,
  rocket: Rocket,
  'rotate-ccw': RotateCcw,
  'rotate-cw': RotateCw,
  'rows-3': Rows3,
  scan: Scan,
  search: Search,
  'settings-2': Settings2,
  'shield-check': ShieldCheck,
  'shopping-bag': ShoppingBag,
  'skip-back': SkipBack,
  'skip-forward': SkipForward,
  'sliders-horizontal': SlidersHorizontal,
  sparkles: Sparkles,
  square: Square,
  'sun-dim': SunDim,
  'sun-moon': SunMoon,
  table: Table,
  tag: Tag,
  terminal: Terminal,
  timer: Timer,
  'timer-reset': TimerReset,
  truck: Truck,
  'user-plus': UserPlus,
  users: Users,
  wand: Wand,
  'wand-2': Wand2,
  workflow: Workflow,
  x: X,
  zap: Zap,
};

// Generator metadata for scripts/generate-icon-catalogs.ts. Exported so copied source compiles
// under `noUnusedLocals`; the theme barrel does not re-export it.
export const _APP_ICON_EXPORTS: Partial<
  Record<AppIconName, Record<Exclude<IconLibrary, 'lucide'>, string[]>>
> = {
  'alert-circle': {
    tabler: ['IconAlertCircle', 'IconAlertCircleFilled'],
    remix: ['RiAlertLine', 'RiErrorWarningLine'],
    phosphor: ['WarningCircle', 'Warning'],
    hugeicons: ['AlertCircleIcon', 'Alert02Icon'],
  },
  'arrow-left': {
    tabler: ['IconArrowLeft'],
    remix: ['RiArrowLeftLine', 'RiArrowLeftSLine'],
    phosphor: ['ArrowLeft'],
    hugeicons: ['ArrowLeft01Icon', 'ArrowLeft02Icon'],
  },
  'arrow-right': {
    tabler: ['IconArrowRight'],
    remix: ['RiArrowRightLine', 'RiArrowRightSLine'],
    phosphor: ['ArrowRight'],
    hugeicons: ['ArrowRight01Icon', 'ArrowRight02Icon'],
  },
  'bell-ring': {
    tabler: ['IconBellRinging', 'IconBell'],
    remix: ['RiNotification2Line', 'RiBellLine'],
    phosphor: ['BellRinging', 'Bell'],
    hugeicons: ['Notification03Icon', 'Notification02Icon', 'BellIcon'],
  },
  'book-open': {
    tabler: ['IconBook', 'IconBook2'],
    remix: ['RiBookOpenLine', 'RiBookLine'],
    phosphor: ['BookOpen', 'Book'],
    hugeicons: ['BookOpen01Icon', 'BookOpenTextIcon'],
  },
  box: {
    tabler: ['IconBox'],
    remix: ['RiBox3Line', 'RiCheckboxBlankLine'],
    phosphor: ['Cube', 'Package'],
    hugeicons: ['PackageIcon', 'BoxIcon'],
  },
  check: {
    tabler: ['IconCheck'],
    remix: ['RiCheckLine'],
    phosphor: ['Check'],
    hugeicons: ['CheckmarkIcon', 'Tick02Icon'],
  },
  'check-circle-2': {
    tabler: ['IconCircleCheck'],
    remix: ['RiCheckboxCircleLine'],
    phosphor: ['CheckCircle'],
    hugeicons: ['CheckmarkCircle02Icon', 'CheckmarkCircle01Icon'],
  },
  'chevron-down': {
    tabler: ['IconChevronDown'],
    remix: ['RiArrowDownSLine', 'RiArrowDownLine'],
    phosphor: ['CaretDown', 'ArrowDown'],
    hugeicons: ['ArrowDown01Icon', 'ArrowDown02Icon'],
  },
  'chevron-left': {
    tabler: ['IconChevronLeft'],
    remix: ['RiArrowLeftSLine', 'RiArrowLeftLine'],
    phosphor: ['CaretLeft', 'ArrowLeft'],
    hugeicons: ['ArrowLeft01Icon', 'ArrowLeft02Icon'],
  },
  'chevron-right': {
    tabler: ['IconChevronRight'],
    remix: ['RiArrowRightSLine', 'RiArrowRightLine'],
    phosphor: ['CaretRight', 'ArrowRight'],
    hugeicons: ['ArrowRight01Icon', 'ArrowRight02Icon'],
  },
  'chevron-up': {
    tabler: ['IconChevronUp'],
    remix: ['RiArrowUpSLine', 'RiArrowUpLine'],
    phosphor: ['CaretUp', 'ArrowUp'],
    hugeicons: ['ArrowUp01Icon', 'ArrowUp02Icon'],
  },
  circle: {
    tabler: ['IconCircle'],
    remix: ['RiCheckboxBlankCircleLine', 'RiRadioButtonLine'],
    phosphor: ['Circle'],
    hugeicons: ['CircleIcon', 'OvalIcon'],
  },
  'circle-dot': {
    tabler: ['IconCircleDot'],
    remix: ['RiRadioButtonLine'],
    phosphor: ['DotOutline', 'RadioButton'],
    hugeicons: ['RadioButtonIcon', 'CircleIcon'],
  },
  'circle-slash': {
    tabler: ['IconCircleOff', 'IconBan'],
    remix: ['RiProhibitedLine', 'RiCloseCircleLine'],
    phosphor: ['Prohibit', 'CircleSlash'],
    hugeicons: ['CancelCircleIcon', 'BlockIcon'],
  },
  'cloud-sun': {
    tabler: ['IconCloudSun'],
    remix: ['RiSunCloudyLine'],
    phosphor: ['CloudSun'],
    hugeicons: ['SunCloud01Icon', 'SunCloud02Icon'],
  },
  'code-2': {
    tabler: ['IconCode'],
    remix: ['RiCodeLine', 'RiCodeSSlashLine'],
    phosphor: ['Code'],
    hugeicons: ['CodeIcon', 'CodeFolderIcon'],
  },
  compass: {
    tabler: ['IconCompass'],
    remix: ['RiCompass3Line', 'RiCompassLine'],
    phosphor: ['Compass'],
    hugeicons: ['CompassIcon', 'Compass01Icon'],
  },
  copy: {
    tabler: ['IconCopy'],
    remix: ['RiFileCopyLine', 'RiClipboardLine'],
    phosphor: ['Copy'],
    hugeicons: ['Copy01Icon', 'Copy02Icon'],
  },
  filter: {
    tabler: ['IconFilter'],
    remix: ['RiFilter3Line', 'RiFilterLine'],
    phosphor: ['Funnel'],
    hugeicons: ['FilterIcon', 'FilterHorizontalIcon'],
  },
  'grip-vertical': {
    tabler: ['IconGripVertical'],
    remix: ['RiDragMoveLine'],
    phosphor: ['DotsSixVertical', 'Grip'],
    hugeicons: ['DragVerticalIcon', 'DragDropVerticalIcon'],
  },
  inbox: {
    tabler: ['IconInbox'],
    remix: ['RiInbox2Line', 'RiInboxLine'],
    phosphor: ['Tray', 'Inbox'],
    hugeicons: ['InboxIcon', 'InboxDownloadIcon'],
  },
  'layout-list': {
    tabler: ['IconLayoutList', 'IconListDetails'],
    remix: ['RiLayoutRowLine', 'RiListCheck'],
    phosphor: ['Rows', 'List'],
    hugeicons: ['LayoutTwoRowIcon', 'Layout03Icon'],
  },
  'layout-panel-top': {
    tabler: ['IconLayoutNavbar', 'IconLayoutDashboard'],
    remix: ['RiLayoutTopLine', 'RiLayoutTop2Line'],
    phosphor: ['Layout', 'Browser'],
    hugeicons: ['LayoutTopIcon', 'Layout01Icon'],
  },
  'layout-template': {
    tabler: ['IconLayoutDashboard', 'IconLayoutGrid'],
    remix: ['RiLayoutGridLine', 'RiLayoutLine'],
    phosphor: ['Layout'],
    hugeicons: ['LayoutGridIcon', 'Layout01Icon'],
  },
  layers: {
    tabler: ['IconLayersSelected', 'IconLayersLinked'],
    remix: ['RiStackLine', 'RiLayoutGridLine'],
    phosphor: ['Stack', 'SquaresFour'],
    hugeicons: ['LayersIcon', 'DashboardCircleSettingsIcon'],
  },
  list: {
    tabler: ['IconList', 'IconListDetails'],
    remix: ['RiListCheck', 'RiLayoutRowLine'],
    phosphor: ['List'],
    hugeicons: ['ListViewIcon', 'LeftToRightListDashIcon'],
  },
  'loader-2': {
    tabler: ['IconLoader2', 'IconLoader'],
    remix: ['RiLoader4Line', 'RiLoader2Line'],
    phosphor: ['Spinner', 'CircleNotch'],
    hugeicons: ['Loading03Icon', 'Loading02Icon'],
  },
  'loader-circle': {
    tabler: ['IconLoader', 'IconLoader2'],
    remix: ['RiLoader4Line', 'RiLoaderLine'],
    phosphor: ['Spinner', 'CircleNotch'],
    hugeicons: ['Loading03Icon', 'Loading01Icon'],
  },
  mail: {
    tabler: ['IconMail'],
    remix: ['RiMailLine'],
    phosphor: ['Envelope'],
    hugeicons: ['Mail01Icon', 'Mail02Icon'],
  },
  magnet: {
    tabler: ['IconMagnet'],
    remix: ['RiCompassDiscoverLine', 'RiDragMoveLine'],
    phosphor: ['Magnet'],
    hugeicons: ['MagnetIcon'],
  },
  'map-pin': {
    tabler: ['IconMapPin'],
    remix: ['RiMapPinLine'],
    phosphor: ['MapPin'],
    hugeicons: ['Location01Icon', 'MapsLocation01Icon'],
  },
  minus: {
    tabler: ['IconMinus'],
    remix: ['RiSubtractLine'],
    phosphor: ['Minus'],
    hugeicons: ['MinusSignIcon', 'Remove01Icon'],
  },
  'more-horizontal': {
    tabler: ['IconDots', 'IconDotsHorizontal'],
    remix: ['RiMoreLine', 'RiMore2Line'],
    phosphor: ['DotsThree'],
    hugeicons: ['MoreHorizontalIcon', 'Menu01Icon'],
  },
  'mouse-pointer-2': {
    tabler: ['IconPointer', 'IconCursorText'],
    remix: ['RiCursorLine', 'RiMouseLine'],
    phosphor: ['Cursor'],
    hugeicons: ['CursorPointer01Icon', 'Cursor01Icon'],
  },
  'mouse-pointer-click': {
    tabler: ['IconPointer', 'IconHandClick'],
    remix: ['RiCursorLine', 'RiMouseLine'],
    phosphor: ['CursorClick', 'Cursor'],
    hugeicons: ['Click02Icon', 'CursorClick01Icon'],
  },
  'panel-left': {
    tabler: ['IconLayoutSidebarLeftCollapse', 'IconLayoutSidebar'],
    remix: ['RiLayoutLeftLine'],
    phosphor: ['Sidebar', 'Layout'],
    hugeicons: ['LayoutLeftIcon', 'SidebarLeftIcon'],
  },
  palette: {
    tabler: ['IconPalette'],
    remix: ['RiPaletteLine'],
    phosphor: ['Palette'],
    hugeicons: ['ColorsIcon', 'PaintBoardIcon'],
  },
  plus: {
    tabler: ['IconPlus'],
    remix: ['RiAddLine'],
    phosphor: ['Plus'],
    hugeicons: ['PlusSignIcon', 'Add01Icon'],
  },
  code: {
    tabler: ['IconCode'],
    remix: ['RiCodeLine', 'RiCodeSSlashLine'],
    phosphor: ['Code'],
    hugeicons: ['CodeIcon', 'CodeFolderIcon'],
  },
  puzzle: {
    tabler: ['IconPuzzle'],
    remix: ['RiPuzzleLine'],
    phosphor: ['PuzzlePiece'],
    hugeicons: ['PuzzleIcon'],
  },
  pause: {
    tabler: ['IconPlayerPause'],
    remix: ['RiPauseLine', 'RiPauseFill'],
    phosphor: ['Pause'],
    hugeicons: ['PauseIcon'],
  },
  play: {
    tabler: ['IconPlayerPlay'],
    remix: ['RiPlayLine', 'RiPlayFill'],
    phosphor: ['Play'],
    hugeicons: ['PlayIcon'],
  },
  'rotate-ccw': {
    tabler: ['IconRotateCounterclockwise', 'IconRestore'],
    remix: ['RiRestartLine', 'RiLoopLeftLine'],
    phosphor: ['ArrowCounterClockwise'],
    hugeicons: ['RefreshIcon', 'ResetIcon'],
  },
  'rotate-cw': {
    tabler: ['IconRotateClockwise', 'IconRefresh'],
    remix: ['RiLoopRightLine', 'RiRefreshLine'],
    phosphor: ['ArrowClockwise'],
    hugeicons: ['RefreshIcon', 'ResetIcon'],
  },
  'rows-3': {
    tabler: ['IconLayoutRows'],
    remix: ['RiLayoutRowLine'],
    phosphor: ['Rows'],
    hugeicons: ['LayoutThreeRowIcon', 'LayoutTwoRowIcon'],
  },
  search: {
    tabler: ['IconSearch'],
    remix: ['RiSearchLine'],
    phosphor: ['MagnifyingGlass'],
    hugeicons: ['Search01Icon', 'Search02Icon'],
  },
  'settings-2': {
    tabler: ['IconSettings2', 'IconSettings'],
    remix: ['RiSettings3Line', 'RiSettingsLine'],
    phosphor: ['GearSix', 'Gear'],
    hugeicons: ['Settings02Icon', 'Settings01Icon'],
  },
  'shield-check': {
    tabler: ['IconShieldCheck'],
    remix: ['RiShieldCheckLine'],
    phosphor: ['ShieldCheck'],
    hugeicons: ['ShieldDone01Icon', 'SecurityCheckIcon'],
  },
  'shopping-bag': {
    tabler: ['IconShoppingBag'],
    remix: ['RiShoppingBag3Line', 'RiShoppingBagLine'],
    phosphor: ['ShoppingBagOpen', 'ShoppingBag'],
    hugeicons: ['ShoppingBag01Icon', 'ShoppingBag02Icon'],
  },
  'skip-back': {
    tabler: ['IconPlayerSkipBack'],
    remix: ['RiSkipBackLine'],
    phosphor: ['SkipBack'],
    hugeicons: ['PreviousIcon'],
  },
  'skip-forward': {
    tabler: ['IconPlayerSkipForward'],
    remix: ['RiSkipForwardLine'],
    phosphor: ['SkipForward'],
    hugeicons: ['NextIcon'],
  },
  'sliders-horizontal': {
    tabler: ['IconAdjustmentsHorizontal', 'IconSettings2'],
    remix: ['RiSliderLine', 'RiSettings3Line'],
    phosphor: ['SlidersHorizontal', 'FadersHorizontal'],
    hugeicons: ['SlidersHorizontalIcon', 'Settings02Icon'],
  },
  sparkles: {
    tabler: ['IconSparkles'],
    remix: ['RiSparklingLine'],
    phosphor: ['Sparkle'],
    hugeicons: ['SparklesIcon'],
  },
  square: {
    tabler: ['IconSquare'],
    remix: ['RiCheckboxBlankLine'],
    phosphor: ['Square'],
    hugeicons: ['SquareIcon', 'SquareArrowDataTransferVerticalIcon'],
  },
  'sun-moon': {
    tabler: ['IconSunMoon', 'IconMoonStars'],
    remix: ['RiSunLine', 'RiMoonLine'],
    phosphor: ['MoonStars', 'Sun'],
    hugeicons: ['Sun01Icon', 'MoonIcon'],
  },
  table: {
    tabler: ['IconTable'],
    remix: ['RiTableLine'],
    phosphor: ['Table'],
    hugeicons: ['TableIcon', 'LayoutTable01Icon'],
  },
  terminal: {
    tabler: ['IconTerminal2', 'IconTerminal'],
    remix: ['RiTerminalLine'],
    phosphor: ['Terminal'],
    hugeicons: ['ComputerTerminal01Icon', 'TerminalIcon'],
  },
  'timer-reset': {
    tabler: ['IconRestore', 'IconHistory'],
    remix: ['RiRestartLine', 'RiHistoryLine'],
    phosphor: ['ArrowCounterClockwise', 'Timer'],
    hugeicons: ['ResetIcon', 'RefreshIcon'],
  },
  'user-plus': {
    tabler: ['IconUserPlus'],
    remix: ['RiUserAddLine'],
    phosphor: ['UserPlus'],
    hugeicons: ['UserAdd01Icon', 'UserAdd02Icon'],
  },
  workflow: {
    tabler: ['IconGitBranch', 'IconHierarchy'],
    remix: ['RiGitBranchLine', 'RiFlowChart'],
    phosphor: ['GitBranch', 'TreeStructure'],
    hugeicons: ['WorkflowCircle01Icon', 'WorkflowSquare01Icon', 'HierarchyIcon'],
  },
  'wand-2': {
    tabler: ['IconWand', 'IconSparkles'],
    remix: ['RiMagicLine', 'RiSparklingLine'],
    phosphor: ['MagicWand', 'Sparkle'],
    hugeicons: ['MagicWand01Icon', 'SparklesIcon'],
  },
  x: {
    tabler: ['IconX'],
    remix: ['RiCloseLine'],
    phosphor: ['X'],
    hugeicons: ['Cancel01Icon', 'CancelCircleIcon'],
  },
  zap: {
    tabler: ['IconBolt', 'IconLightning'],
    remix: ['RiFlashlightLine', 'RiFlashlightFill'],
    phosphor: ['Lightning', 'LightningA'],
    hugeicons: ['ZapIcon', 'FlashIcon'],
  },
};

const loadedLibraryCache = new Map<Exclude<IconLibrary, 'lucide'>, LoadedIconCatalog>([
  ['tabler', tablerCatalog],
]);
const loadingLibraryCache = new Map<Exclude<IconLibrary, 'lucide'>, Promise<LoadedIconCatalog>>();

const LUCIDE_ICONS: Record<ThemeIconName, ComponentIcon> = {
  presets: Sparkles,
  'system-core': Settings2,
  'chromatic-lab': Palette,
  'typography-lab': Type,
  'geometric-hardness': LayoutGrid,
  'layout-spacing': Rows3,
  'shadow-engine': SlidersHorizontal,
  'motion-physics': Sparkles,
  'button-feedback': Sparkles,
  'atmosphere-lab': MoonStar,
  'scroll-mechanics': Rows3,
  'sliders-controls': SlidersHorizontal,
  'live-preview': LayoutGrid,
  'theme-options': Settings2,
  'quick-presets': Sparkles,
  'appearance-light': SunDim,
  'appearance-dark': MoonStar,
  'appearance-system': LaptopMinimal,
};

// Generator metadata; see `_APP_ICON_EXPORTS`.
export const _THEME_ICON_EXPORTS: Record<
  ThemeIconName,
  Record<Exclude<IconLibrary, 'lucide'>, string[]>
> = {
  presets: {
    tabler: ['IconSparkles'],
    remix: ['RiSparklingLine'],
    phosphor: ['Sparkle'],
    hugeicons: ['SparklesIcon'],
  },
  'system-core': {
    tabler: ['IconSettings2'],
    remix: ['RiSettings3Line'],
    phosphor: ['GearSix'],
    hugeicons: ['Settings01Icon'],
  },
  'chromatic-lab': {
    tabler: ['IconPalette'],
    remix: ['RiPaletteLine'],
    phosphor: ['Palette'],
    hugeicons: ['ColorsIcon'],
  },
  'typography-lab': {
    tabler: ['IconTypography'],
    remix: ['RiText'],
    phosphor: ['TextAa'],
    hugeicons: ['TextIcon'],
  },
  'geometric-hardness': {
    tabler: ['IconLayoutGrid'],
    remix: ['RiLayoutGridLine'],
    phosphor: ['Layout'],
    hugeicons: ['LayoutGridIcon'],
  },
  'layout-spacing': {
    tabler: ['IconLayoutRows'],
    remix: ['RiLayoutRowLine'],
    phosphor: ['Rows'],
    hugeicons: ['LayoutTwoRowIcon'],
  },
  'shadow-engine': {
    tabler: ['IconSettings2'],
    remix: ['RiSettings3Line'],
    phosphor: ['SlidersHorizontal'],
    hugeicons: ['SlidersHorizontalIcon'],
  },
  'motion-physics': {
    tabler: ['IconSparkles'],
    remix: ['RiSparklingLine'],
    phosphor: ['Sparkle'],
    hugeicons: ['SparklesIcon'],
  },
  'button-feedback': {
    tabler: ['IconSparkles'],
    remix: ['RiSparklingLine'],
    phosphor: ['Sparkle'],
    hugeicons: ['SparklesIcon'],
  },
  'atmosphere-lab': {
    tabler: ['IconMoonStars'],
    remix: ['RiMoonLine'],
    phosphor: ['MoonStars'],
    hugeicons: ['MoonIcon'],
  },
  'scroll-mechanics': {
    tabler: ['IconLayoutRows'],
    remix: ['RiLayoutRowLine'],
    phosphor: ['Rows'],
    hugeicons: ['LayoutTwoRowIcon'],
  },
  'sliders-controls': {
    tabler: ['IconSettings2'],
    remix: ['RiSettings3Line'],
    phosphor: ['SlidersHorizontal'],
    hugeicons: ['SlidersHorizontalIcon'],
  },
  'live-preview': {
    tabler: ['IconLayoutGrid'],
    remix: ['RiLayoutGridLine'],
    phosphor: ['Layout'],
    hugeicons: ['LayoutGridIcon'],
  },
  'theme-options': {
    tabler: ['IconSettings2'],
    remix: ['RiSettings3Line'],
    phosphor: ['GearSix'],
    hugeicons: ['Settings01Icon'],
  },
  'quick-presets': {
    tabler: ['IconSparkles'],
    remix: ['RiSparklingLine'],
    phosphor: ['Sparkle'],
    hugeicons: ['SparklesIcon'],
  },
  'appearance-light': {
    tabler: ['IconSun'],
    remix: ['RiSunLine'],
    phosphor: ['Sun'],
    hugeicons: ['Sun01Icon'],
  },
  'appearance-dark': {
    tabler: ['IconMoonStars'],
    remix: ['RiMoonLine'],
    phosphor: ['MoonStars'],
    hugeicons: ['MoonIcon'],
  },
  'appearance-system': {
    tabler: ['IconDeviceLaptop'],
    remix: ['RiComputerLine'],
    phosphor: ['Desktop'],
    hugeicons: ['ComputerSettingsIcon'],
  },
};

function renderComponentIcon(
  Icon: ComponentIcon,
  { className, size = 16, ...iconProps }: SharedIconProps,
) {
  return (
    <Icon
      aria-hidden="true"
      className={className}
      size={size}
      strokeWidth={1.8}
      weight="regular"
      {...iconProps}
    />
  );
}

const iconCatalogLoaders: Record<
  Exclude<IconLibrary, 'lucide'>,
  () => Promise<LoadedIconCatalog>
> = {
  tabler: () => import('./icon-catalogs/tabler').then((module) => module.default),
  remix: () => import('./icon-catalogs/remix').then((module) => module.default),
  phosphor: () => import('./icon-catalogs/phosphor').then((module) => module.default),
  hugeicons: () => import('./icon-catalogs/hugeicons').then((module) => module.default),
};

async function loadIconLibraryModule(
  library: Exclude<IconLibrary, 'lucide'>,
): Promise<LoadedIconCatalog> {
  const cached = loadedLibraryCache.get(library);
  if (cached) {
    return cached;
  }

  const inFlight = loadingLibraryCache.get(library);
  if (inFlight) {
    return inFlight;
  }

  const promise = iconCatalogLoaders[library]();

  loadingLibraryCache.set(library, promise);

  const resolved = await promise;
  loadedLibraryCache.set(library, resolved);
  loadingLibraryCache.delete(library);

  return resolved;
}

function useLoadedIconLibrary(library: IconLibrary) {
  const [module, setModule] = React.useState<LoadedIconCatalog | null>(() => {
    if (library === 'lucide') {
      return null;
    }

    return loadedLibraryCache.get(library) ?? null;
  });

  React.useEffect(() => {
    if (library === 'lucide') {
      setModule(null);
      return;
    }

    let cancelled = false;

    void loadIconLibraryModule(library).then((resolvedModule) => {
      if (!cancelled) {
        setModule(resolvedModule);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [library]);

  return module;
}

export function IconLibraryProvider({
  value,
  children,
}: {
  value: IconLibrary;
  children: React.ReactNode;
}) {
  return <IconLibraryContext.Provider value={value}>{children}</IconLibraryContext.Provider>;
}

export function useIconLibrary() {
  return React.useContext(IconLibraryContext);
}

export function AppIcon({
  name,
  library,
  className,
  size = 16,
  ...iconProps
}: SharedIconProps & {
  name: AppIconName;
  library?: IconLibrary;
}) {
  const contextLibrary = useIconLibrary();
  const activeLibrary = library ?? contextLibrary;
  const loadedModule = useLoadedIconLibrary(activeLibrary);

  if (activeLibrary === 'lucide') {
    if (!LUCIDE_APP_ICONS[name]) {
      return null;
    }
    return renderComponentIcon(LUCIDE_APP_ICONS[name], { className, size, ...iconProps });
  }

  const icon = loadedModule?.appIcons[name];
  if (!loadedModule || !icon) {
    return renderComponentIcon(LUCIDE_APP_ICONS[name], { className, size, ...iconProps });
  }

  return loadedModule.renderIcon(icon, { className, size, ...iconProps });
}

export function ThemeIcon({
  library,
  name,
  className,
  size = 16,
  ...iconProps
}: SharedIconProps & {
  library: IconLibrary;
  name: ThemeIconName;
}) {
  const loadedModule = useLoadedIconLibrary(library);

  if (library === 'lucide') {
    return renderComponentIcon(LUCIDE_ICONS[name], { className, size, ...iconProps });
  }

  const icon = loadedModule?.themeIcons[name];
  if (!loadedModule || !icon) {
    return renderComponentIcon(LUCIDE_ICONS[name], { className, size, ...iconProps });
  }

  return loadedModule.renderIcon(icon, { className, size, ...iconProps });
}
