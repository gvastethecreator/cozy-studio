import {
  IconArchiveFilled as Archive,
  IconBoltFilled as Bolt,
  IconCube as Box,
  IconBriefcaseFilled as Briefcase,
  IconBuilding as Building,
  IconCameraFilled as Camera,
  IconCpu as Cpu,
  IconDeviceGamepad2Filled as Gamepad2,
  IconDeviceTvFilled as Tv,
  IconFolderFilled as Folder,
  IconLeafFilled as Leaf,
  IconMoonStars as MoonStars,
  IconPencilFilled as Pen,
  IconPlayerPlayFilled as Play,
  IconShirtFilled as Shirt,
  IconSparklesFilled as Sparkles,
  IconStack2Filled as Layers,
  IconSunFilled as Sun,
  IconAdjustmentsHorizontalFilled as SlidersHorizontal,
  IconUserFilled as User,
  IconWandFilled as Wand2,
} from '@tabler/icons-react';
import React from 'react';

import type { StyleCategoryIconId } from './styleCategoryIdentity';

const ICONS: Record<StyleCategoryIconId, React.ComponentType<React.SVGProps<SVGSVGElement>>> = {
  archive: Archive,
  bolt: Bolt,
  box: Box,
  briefcase: Briefcase,
  building: Building,
  camera: Camera,
  cpu: Cpu,
  folder: Folder,
  gamepad: Gamepad2,
  layers: Layers,
  leaf: Leaf,
  moon: MoonStars,
  pen: Pen,
  play: Play,
  shirt: Shirt,
  sliders: SlidersHorizontal,
  sparkles: Sparkles,
  sun: Sun,
  tv: Tv,
  user: User,
  wand: Wand2,
};

export function StyleCategoryGlyph({
  iconId,
  size = 12,
}: {
  iconId: StyleCategoryIconId;
  size?: number;
}) {
  const Icon = ICONS[iconId] ?? Folder;
  return <Icon width={size} height={size} />;
}
