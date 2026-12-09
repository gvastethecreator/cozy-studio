import React from 'react';
import type { WorkspaceAccent } from '../../packages/shared/src/workspaceContracts';
import { cn } from '../../lib/utils';

export type WorkspaceMarkSize = 'xs' | 'sm' | 'md';

const DOT_SIZE_CLASS: Record<WorkspaceMarkSize, string> = {
  xs: 'size-1.5',
  sm: 'size-[7px]',
  md: 'size-2',
};

const EMOJI_SIZE_CLASS: Record<WorkspaceMarkSize, string> = {
  xs: 'text-[13px] leading-none',
  sm: 'text-[15px] leading-none',
  md: 'text-[17px] leading-none',
};

export interface WorkspaceMarkProps {
  accent?: WorkspaceAccent | null;
  emoji?: string | null;
  size?: WorkspaceMarkSize;
  className?: string;
}

/**
 * Single visual mark (dot + emoji) shared by the workspace switcher, header trigger,
 * move dialog, Organizer and status bar so spacing and colors stay consistent.
 */
export const WorkspaceMark = React.memo(function WorkspaceMark({
  accent = null,
  emoji = null,
  size = 'sm',
  className,
}: WorkspaceMarkProps) {
  if (!accent && !emoji) return null;

  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center gap-1.5 select-none', className)}
    >
      {accent ? (
        <span
          data-testid="workspace-mark-dot"
          className={cn('shrink-0 rounded-full', DOT_SIZE_CLASS[size])}
          style={{ backgroundColor: `var(--ws-${accent})` }}
        />
      ) : null}
      {emoji ? (
        <span data-testid="workspace-mark-emoji" className={cn('shrink-0', EMOJI_SIZE_CLASS[size])}>
          {emoji}
        </span>
      ) : null}
    </span>
  );
});
