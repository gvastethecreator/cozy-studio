import {
  IconBoxFilled as Box,
  IconEyeFilled as Eye,
  IconFlaskFilled as Flask,
  IconFoldersFilled as Folders,
  IconIconsFilled as Shapes,
  IconLayoutBoardSplitFilled as Banner,
  IconLayoutSidebarFilled as LayoutLeft,
  IconMessage2Filled as Message,
  IconPhotoSearch,
  IconPhotoFilled as Photo,
  IconPuzzleFilled as Puzzle,
  IconScissors as Scissors,
  IconSparklesFilled as Sparks,
  IconTableFilled as Table,
  IconTagsFilled as Tags,
  IconVolume as Volume,
  IconWandFilled as MagicWand,
} from '@tabler/icons-react';

// Generic icons an extension manifest may name; anything else shows the puzzle piece.
const EXTENSION_ICONS: Record<string, typeof Puzzle> = {
  puzzle: Puzzle,
  tags: Tags,
  sparkles: Sparks,
  wand: MagicWand,
  'photo-search': IconPhotoSearch,
  photo: Photo,
  folders: Folders,
  flask: Flask,
  layout: LayoutLeft,
  scissors: Scissors,
  table: Table,
  banner: Banner,
  box: Box,
  eye: Eye,
  shapes: Shapes,
  message: Message,
  volume: Volume,
};

/**
 * The icon of a code extension, the same in the rail and beside its Library actions. Without a rail
 * view it is the icon of its first workflow.
 */
export function extensionIcon(extension: {
  librarySearch?: boolean;
  rail?: { icon?: string | null } | null;
  workflows?: readonly { icon?: string | null }[];
}) {
  if (extension.librarySearch) return IconPhotoSearch;
  return EXTENSION_ICONS[extension.rail?.icon ?? extension.workflows?.[0]?.icon ?? ''] ?? Puzzle;
}
