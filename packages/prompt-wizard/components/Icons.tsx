import React from 'react';
import {
  IconUpload as Upload,
  IconCloudDownload as Import,
  IconArrowsSort as ArrowUpDown,
  IconList as List,
  IconSparklesFilled as Sparkles,
  IconCopyFilled as Copy,
  IconCode as FileCode,
  IconPhotoFilled as Image,
  IconVideoFilled as Video,
  IconTrashFilled as Trash2,
  IconCheck as Check,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconDeviceFloppyFilled as Save,
  IconPencilFilled as Edit2,
  IconDownloadFilled as Download,
  IconCode as Code2,
  IconMenu2 as Menu,
  IconLayoutSidebarLeftExpandFilled as Sidebar,
  IconWandFilled as Wand2,
  IconRefresh as Loader2,
  IconFlaskFilled as FlaskConical,
  IconPaletteFilled as Palette,
  IconSearchFilled as Search,
  IconLayoutGridFilled as LayoutGrid,
  IconHomeFilled as Home,
  IconPlus as Plus,
  IconClockFilled as Clock,
  IconCalendarFilled as Calendar,
  IconBrain as Brain,
  IconSendFilled as Send,
  IconNetwork as Network,
  IconAlertTriangleFilled as AlertTriangle,
  IconX as X,
  IconCpu as Cpu,
  IconMovieFilled as Film,
  IconEraser as Brush,
  IconCloudFilled as Ghost,
  IconBoxFilled as Box,
  IconDeviceDesktopFilled as Monitor,
  IconCameraFilled as Camera,
  IconStack2Filled as Layers,
  IconLayoutSidebarFilled as Layout,
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconChevronDown as ChevronDown,
  IconTerminal2Filled as Terminal,
  IconHistory as History,
  IconArrowBackUp as RotateCcw,
  IconCreditCardFilled as CreditCard,
  IconDatabaseFilled as Database,
  IconShieldFilled as Shield,
  IconEyeFilled as Eye,
  IconSettingsFilled as Settings,
  IconAdjustmentsHorizontalFilled as Sliders,
  IconActivity as Activity,
  IconFocus2 as Crosshair,
  IconUserFilled as User,
  IconSunFilled as Sun,
  IconArrowsMaximize as Maximize,
  IconArrowsMinimize as Minimize,
  IconBoltFilled as Zap,
  IconGripVertical as Move,
  IconTarget as Target,
  IconCloudOff as CloudOff,
  IconCommand as Keyboard,
  IconSparklesFilled as Sparkle,
  IconArrowRight as ArrowRight,
  IconInfoCircleFilled as Info,
  IconGitMerge as GitMerge,
  IconHash as Hash,
  IconChartBar as BarChart,
  IconWorldFilled as Globe,
  IconRepeat as Repeat,
} from '@tabler/icons-react';

export const IconUpload = ({ className }: { className?: string }) => (
  <Upload className={className} />
);
export const IconImport = ({ className }: { className?: string }) => (
  <Import className={className} />
);
export const IconSort = ({ className }: { className?: string }) => (
  <ArrowUpDown className={className} />
);
export const IconList = ({ className }: { className?: string }) => <List className={className} />;
export const IconSparkles = ({ className }: { className?: string }) => (
  <Sparkles className={className} />
);
export const IconCopy = ({ className }: { className?: string }) => <Copy className={className} />;
export const IconFileCode = ({ className }: { className?: string }) => (
  <FileCode className={className} />
);
export const IconPhoto = ({ className }: { className?: string }) => <Image className={className} />;
export const IconVideo = ({ className }: { className?: string }) => <Video className={className} />;
export const IconTrash = ({ className }: { className?: string }) => (
  <Trash2 className={className} />
);
export const IconCheck = ({ className }: { className?: string }) => <Check className={className} />;
export const IconHeart = ({ className, filled }: { className?: string; filled?: boolean }) =>
  filled ? <HeartSolid className={className} /> : <Heart className={className} />;
export const IconSave = ({ className }: { className?: string }) => <Save className={className} />;
export const IconEdit = ({ className }: { className?: string }) => <Edit2 className={className} />;
export const IconDownload = ({ className }: { className?: string }) => (
  <Download className={className} />
);
export const IconCode = ({ className }: { className?: string }) => <Code2 className={className} />;
export const IconMenu = ({ className }: { className?: string }) => <Menu className={className} />;
export const IconSidebar = ({ className }: { className?: string }) => (
  <Sidebar className={className} />
);
export const IconRefine = ({ className }: { className?: string }) => (
  <Wand2 className={className} />
);
export const IconLoader = ({ className }: { className?: string }) => (
  <Loader2 className={`animate-spin ${className}`} />
);
export const IconFlask = ({ className }: { className?: string }) => (
  <FlaskConical className={className} />
);
export const IconPalette = ({ className }: { className?: string }) => (
  <Palette className={className} />
);
export const IconSearch = ({ className }: { className?: string }) => (
  <Search className={className} />
);
export const IconGrid = ({ className }: { className?: string }) => (
  <LayoutGrid className={className} />
);
export const IconHome = ({ className }: { className?: string }) => <Home className={className} />;
export const IconPlus = ({ className }: { className?: string }) => <Plus className={className} />;
export const IconClock = ({ className }: { className?: string }) => <Clock className={className} />;
export const IconCalendar = ({ className }: { className?: string }) => (
  <Calendar className={className} />
);
export const IconBrain = ({ className }: { className?: string }) => <Brain className={className} />;
export const IconSend = ({ className }: { className?: string }) => <Send className={className} />;
export const IconNetwork = ({ className }: { className?: string }) => (
  <Network className={className} />
);
export const IconAlert = ({ className }: { className?: string }) => (
  <AlertTriangle className={className} />
);
export const IconX = ({ className }: { className?: string }) => <X className={className} />;
export const IconCpu = ({ className }: { className?: string }) => <Cpu className={className} />;
export const IconFilm = ({ className }: { className?: string }) => <Film className={className} />;
export const IconBrush = ({ className }: { className?: string }) => <Brush className={className} />;
export const IconGhost = ({ className }: { className?: string }) => <Ghost className={className} />;
export const IconBox = ({ className }: { className?: string }) => <Box className={className} />;
export const IconMonitor = ({ className }: { className?: string }) => (
  <Monitor className={className} />
);
export const IconCamera = ({ className }: { className?: string }) => (
  <Camera className={className} />
);
export const IconLayers = ({ className }: { className?: string }) => (
  <Layers className={className} />
);
export const IconLayout = ({ className }: { className?: string }) => (
  <Layout className={className} />
);
export const IconChevronLeft = ({ className }: { className?: string }) => (
  <ChevronLeft className={className} />
);
export const IconChevronRight = ({ className }: { className?: string }) => (
  <ChevronRight className={className} />
);
export const IconChevronDown = ({ className }: { className?: string }) => (
  <ChevronDown className={className} />
);
export const IconTerminal = ({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) => <Terminal className={className} style={style} />;
export const IconHistory = ({ className }: { className?: string }) => (
  <History className={className} />
);
export const IconRotateCcw = ({ className }: { className?: string }) => (
  <RotateCcw className={className} />
);
export const IconCreditCard = ({ className }: { className?: string }) => (
  <CreditCard className={className} />
);
export const IconDatabase = ({ className }: { className?: string }) => (
  <Database className={className} />
);
export const IconShield = ({ className }: { className?: string }) => (
  <Shield className={className} />
);
export const IconEye = ({ className }: { className?: string }) => <Eye className={className} />;
export const IconSettings = ({ className }: { className?: string }) => (
  <Settings className={className} />
);
export const IconSliders = ({ className }: { className?: string }) => (
  <Sliders className={className} />
);
export const IconActivity = ({ className }: { className?: string }) => (
  <Activity className={className} />
);
export const IconCrosshair = ({ className }: { className?: string }) => (
  <Crosshair className={className} />
);
export const IconUser = ({ className }: { className?: string }) => <User className={className} />;
export const IconSun = ({ className }: { className?: string }) => <Sun className={className} />;
export const IconMaximize = ({ className }: { className?: string }) => (
  <Maximize className={className} />
);
export const IconMinimize = ({ className }: { className?: string }) => (
  <Minimize className={className} />
);
export const IconZap = ({ className }: { className?: string }) => <Zap className={className} />;
export const IconMove = ({ className }: { className?: string }) => <Move className={className} />;
export const IconTarget = ({ className }: { className?: string }) => (
  <Target className={className} />
);
export const IconCloudOff = ({
  className,
  ...props
}: { className?: string } & React.SVGProps<SVGSVGElement>) => (
  <CloudOff className={className} {...props} />
);
export const IconKeyboard = ({ className }: { className?: string }) => (
  <Keyboard className={className} />
);
export const IconSparklines = ({ className }: { className?: string }) => (
  <Sparkle className={className} />
);
export const IconArrowRight = ({ className }: { className?: string }) => (
  <ArrowRight className={className} />
);
export const IconInfo = ({ className }: { className?: string }) => <Info className={className} />;
export const IconMerge = ({ className }: { className?: string }) => (
  <GitMerge className={className} />
);
export const IconHash = ({ className }: { className?: string }) => <Hash className={className} />;
export const IconChartBar = ({ className }: { className?: string }) => (
  <BarChart className={className} />
);
export const IconGlobe = ({ className }: { className?: string }) => <Globe className={className} />;
export const IconRepeat = ({ className }: { className?: string }) => (
  <Repeat className={className} />
);
