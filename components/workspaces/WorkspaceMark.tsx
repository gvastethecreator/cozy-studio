import React from 'react';
import { IconFolderFilled as Folder } from '@tabler/icons-react';
import type { WorkspaceAccent } from '../../packages/shared/src/workspaceContracts';
import { cn } from '../../lib/utils';

export type WorkspaceMarkSize = 'xs' | 'sm' | 'md' | 'lg';

const ICON_SIZE: Record<WorkspaceMarkSize, number> = { xs: 11, sm: 13, md: 15, lg: 16 };

export interface WorkspaceMarkProps {
  accent?: WorkspaceAccent | null;
  emoji?: string | null;
  size?: WorkspaceMarkSize;
  /** Draw a neutral folder tile when the workspace has no color and no emoji. */
  keepEmpty?: boolean;
  className?: string;
}

/**
 * The one workspace mark: its emoji, or a folder, centered on a tile tinted with its color.
 * Shared by the switcher, header trigger, move dialog, Library, Settings and status bar.
 */
export const WorkspaceMark = React.memo(function WorkspaceMark({
  accent = null,
  emoji = null,
  size = 'sm',
  keepEmpty = false,
  className,
}: WorkspaceMarkProps) {
  if (!accent && !emoji && !keepEmpty) return null;

  return (
    <span
      aria-hidden="true"
      data-testid="workspace-mark"
      data-ws-accent={accent ?? undefined}
      data-size={size}
      className={cn('workspace-mark', className)}
    >
      {emoji || <Folder width={ICON_SIZE[size]} height={ICON_SIZE[size]} />}
    </span>
  );
});
