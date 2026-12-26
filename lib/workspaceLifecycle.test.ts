import { describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_WORKSPACE_ID,
  isDefaultWorkspace,
  runWorkspaceDeleteLifecycle,
  runWorkspaceSwitchLifecycle,
} from './workspaceLifecycle';

describe('workspaceLifecycle', () => {
  it('marks the default workspace id as protected', () => {
    expect(isDefaultWorkspace(DEFAULT_WORKSPACE_ID)).toBe(true);
    expect(isDefaultWorkspace('ws-123')).toBe(false);
  });

  it('switches workspace and normalizes the landing view to studio', () => {
    const setActiveWorkspace = vi.fn();
    const onViewChange = vi.fn();

    runWorkspaceSwitchLifecycle({
      workspaceId: 'ws-2',
      currentView: 'recipes',
      setActiveWorkspace,
      onViewChange,
    });

    expect(setActiveWorkspace).toHaveBeenCalledWith('ws-2');
    expect(onViewChange).toHaveBeenCalledWith('studio');
  });

  it('does not force a studio view change when already in studio', () => {
    const setActiveWorkspace = vi.fn();
    const onViewChange = vi.fn();

    runWorkspaceSwitchLifecycle({
      workspaceId: 'ws-3',
      currentView: 'studio',
      setActiveWorkspace,
      onViewChange,
    });

    expect(setActiveWorkspace).toHaveBeenCalledWith('ws-3');
    expect(onViewChange).not.toHaveBeenCalled();
  });

  it('clears local state only after the server deletes the workspace', async () => {
    const calls: string[] = [];
    const onDeleted = vi.fn(async () => {
      calls.push('clear');
    });
    const deleteWorkspace = vi.fn(async () => {
      calls.push('delete');
    });

    await runWorkspaceDeleteLifecycle({
      workspaceId: 'ws-4',
      onDeleted,
      deleteWorkspace,
    });

    expect(onDeleted).toHaveBeenCalledWith('ws-4');
    expect(deleteWorkspace).toHaveBeenCalledWith('ws-4');
    expect(calls).toEqual(['delete', 'clear']);
    deleteWorkspace.mockRejectedValueOnce(new Error('busy'));
    await expect(
      runWorkspaceDeleteLifecycle({ workspaceId: 'ws-4', onDeleted, deleteWorkspace }),
    ).rejects.toThrow('busy');
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });
});
