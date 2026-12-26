import { describe, expect, it } from 'vitest';

import {
  catalogRefreshScopeFromEvent,
  describeCatalogOperationResult,
  mergeCatalogRefreshScopes,
} from './catalogOperationResult';

describe('catalogOperationResult', () => {
  it('describes catalog command summaries for shell toasts', () => {
    expect(
      describeCatalogOperationResult({
        ok: true,
        action: 'archive',
        matchedCount: 4,
        changedCount: 3,
        failed: [{ id: 'img-4', reason: 'operation_failed' }],
      }),
    ).toEqual({
      type: 'error',
      message: 'Moved 3 images to Trash. 1 image failed.',
    });

    expect(
      describeCatalogOperationResult({
        ok: true,
        action: 'restore',
        matchedCount: 2,
        changedCount: 2,
        failed: [],
      }),
    ).toEqual({
      type: 'success',
      message: 'Restored 2 images from Trash.',
    });
  });

  it('refreshes the source and destination of moves and deletions, and scopes new images', () => {
    expect(
      catalogRefreshScopeFromEvent({
        type: 'catalog.created',
        image: { id: 'img-1', workspaceId: 'studio', isDeleted: false } as never,
      }),
    ).toEqual({
      kind: 'workspace',
      workspaceId: 'studio',
    });
    expect(
      catalogRefreshScopeFromEvent({
        type: 'catalog.updated',
        image: { id: 'img-1', workspaceId: null, isDeleted: true } as never,
      }),
    ).toEqual({ kind: 'all' });
    expect(
      catalogRefreshScopeFromEvent({
        type: 'catalog.updated',
        image: { id: 'img-1', workspaceId: 'other', isDeleted: false } as never,
      }),
    ).toEqual({ kind: 'all' });
    expect(
      mergeCatalogRefreshScopes([
        { kind: 'workspace', workspaceId: 'studio' },
        { kind: 'workspace', workspaceId: 'studio' },
      ]),
    ).toEqual({ kind: 'workspace', workspaceId: 'studio' });
    expect(
      mergeCatalogRefreshScopes([{ kind: 'workspace', workspaceId: 'studio' }, { kind: 'trash' }]),
    ).toEqual({ kind: 'all' });
  });
});
