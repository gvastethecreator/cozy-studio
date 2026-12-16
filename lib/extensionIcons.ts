import {
  IconFlaskFilled as Flask,
  IconFoldersFilled as Folders,
  IconLayoutSidebarFilled as LayoutLeft,
  IconPhotoFilled as Photo,
  IconPuzzleFilled as Puzzle,
  IconScissors as Scissors,
  IconSparklesFilled as Sparks,
  IconTagsFilled as Tags,
  IconWandFilled as MagicWand,
} from '@tabler/icons-react';

// Generic icons an extension manifest may name; anything else shows the puzzle piece.
const EXTENSION_ICONS: Record<string, typeof Puzzle> = {
  puzzle: Puzzle,
  tags: Tags,
  sparkles: Sparks,
  wand: MagicWand,
  photo: Photo,
  folders: Folders,
  flask: Flask,
  layout: LayoutLeft,
  scissors: Scissors,
};

/** The icon of a code extension, the same in the rail and beside its Library actions. */
export function extensionIcon(extension: { rail?: { icon?: string | null } | null }) {
  return EXTENSION_ICONS[extension.rail?.icon ?? ''] ?? Puzzle;
}
