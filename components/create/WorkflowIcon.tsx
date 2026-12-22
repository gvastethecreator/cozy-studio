import React from 'react';
import {
  IconNetwork as Network,
  IconPhotoFilled as MediaImage,
  IconWandFilled as MagicWand,
  IconUserFilled as User,
  IconUsersGroup as Community,
  IconRun as Running,
  IconBuildings as City,
  IconShirtFilled as Shirt,
  IconCrop as Crop,
  IconCameraFilled as Camera,
  IconMovieFilled as Movie,
  IconClockFilled as Clock,
  IconPlayerPlayFilled as Play,
  IconLayoutGridFilled as ViewGrid,
  IconDatabaseFilled as Database,
  IconTableFilled as Table,
  IconCube3dSphere as Sphere3d,
  IconStack2Filled as Layers,
  IconBulbFilled as Bulb,
  IconLayersSubtract as LayersSplit,
  IconCameraRotate as CameraRotate,
  IconLayoutBoardSplitFilled as Banner,
  IconBoxFilled as Box,
  IconEyeFilled as Eye,
  IconIconsFilled as Shapes,
  IconMessage2Filled as Message,
  IconVolume as Volume,
} from '@tabler/icons-react';
import type { CodeExtensionWorkflowIcon } from '../../packages/shared/src/extensionApi/manifest';

// The generic icon keys a workflow extension may name (API 1.3.2); built-in workflows use them too.
// `lib/extensionIcons.ts` holds the ones for the rail.
const ICONS: Record<CodeExtensionWorkflowIcon, typeof Network> = {
  image: MediaImage,
  wand: MagicWand,
  sphere: Sphere3d,
  layers: Layers,
  bulb: Bulb,
  split: LayersSplit,
  'camera-rotate': CameraRotate,
  user: User,
  users: Community,
  run: Running,
  play: Play,
  buildings: City,
  shirt: Shirt,
  crop: Crop,
  camera: Camera,
  movie: Movie,
  clock: Clock,
  grid: ViewGrid,
  database: Database,
  table: Table,
  banner: Banner,
  box: Box,
  eye: Eye,
  shapes: Shapes,
  message: Message,
  volume: Volume,
};

const WORKFLOW_ICONS: Record<string, CodeExtensionWorkflowIcon> = {
  default: 'image',
  remaster: 'wand',
  'visual-perception': 'sphere',
  parallax: 'layers',
  relight: 'bulb',
  layers: 'split',
  'new-view': 'camera-rotate',
  character: 'user',
  'character-lab': 'users',
  'character-poses': 'run',
  'character-sprites': 'play',
  'character-scenes': 'buildings',
  'character-variants': 'shirt',
  'character-transforms': 'crop',
  camera: 'camera',
  cinematic: 'movie',
  timeline: 'clock',
  'animation-sequence': 'play',
  spritesheet: 'grid',
  'sprite-atlas': 'table',
};

/** A built-in workflow's icon, or the icon key an extension workflow names. */
export default function WorkflowIcon({ id, icon }: { id: string; icon?: string | null }) {
  // An extension without an icon must not borrow one from an old workflow with the same ID.
  const key = icon === undefined && Object.hasOwn(WORKFLOW_ICONS, id) ? WORKFLOW_ICONS[id] : icon;
  const Icon = key && Object.hasOwn(ICONS, key) ? ICONS[key as CodeExtensionWorkflowIcon] : Network;
  return <Icon width={16} height={16} aria-hidden="true" />;
}
