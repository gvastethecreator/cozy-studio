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
  IconCube3dSphere as Sphere3d,
  IconStack2Filled as Layers,
  IconBulbFilled as Bulb,
  IconLayersSubtract as LayersSplit,
  IconCameraRotate as CameraRotate,
} from '@tabler/icons-react';
const WORKFLOW_ICONS: Record<string, typeof Network> = {
  default: MediaImage,
  remaster: MagicWand,
  'visual-perception': Sphere3d,
  parallax: Layers,
  relight: Bulb,
  layers: LayersSplit,
  'new-view': CameraRotate,
  character: User,
  'character-lab': Community,
  'character-poses': Running,
  'character-sprites': Play,
  'character-scenes': City,
  'character-variants': Shirt,
  'character-transforms': Crop,
  camera: Camera,
  cinematic: Movie,
  timeline: Clock,
  'animation-sequence': Play,
  spritesheet: ViewGrid,
  'sprite-atlas': Database,
};

export default function WorkflowIcon({ id }: { id: string }) {
  const Icon = WORKFLOW_ICONS[id] ?? Network;
  return <Icon width={16} height={16} aria-hidden="true" />;
}
