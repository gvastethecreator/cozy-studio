import { describe, expect, it, vi } from 'vitest';
import { STUDIO_RESET_CONFIRMATION } from '../../../packages/shared/src';
import { subscribeEvents } from './events';
import { createStudioControlRoutes } from './studioControlRoutes';
import { StorageMaintenanceBusyError } from './storageMaintenance';

describe('studioControlRoutes', () => {
  it('resets only with the confirm token and passes the worker seam', async () => {
    const worker = {
      resetWorkerState: vi.fn(async () => {}),
    };
    const resetStudioData = vi.fn(async () => ({
      ok: true,
      resetAt: '2026-05-29T00:00:00.000Z',
      libraryDir: 'D:/library',
      defaultWorkspaceId: 'default',
    }));

    const routes = createStudioControlRoutes({ resetStudioData, worker });

    for (const body of [undefined, '{"confirm":"purge-trash"}']) {
      const rejected = await routes.request('/reset', { method: 'POST', body });
      expect(rejected.status, String(body)).toBe(400);
      await expect(rejected.json()).resolves.toMatchObject({ code: 'confirmation_required' });
    }
    expect(resetStudioData).not.toHaveBeenCalled();

    const response = await routes.request('/reset', {
      method: 'POST',
      body: JSON.stringify({ confirm: STUDIO_RESET_CONFIRMATION }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({ ok: true, defaultWorkspaceId: 'default' }),
    );
    expect(resetStudioData).toHaveBeenCalledWith(worker);
  });

  it('publishes settings.updated after a reset so open pages resync wiped settings', async () => {
    const seen: string[] = [];
    const unsubscribe = subscribeEvents((event) => seen.push(event.type));
    try {
      const routes = createStudioControlRoutes({
        resetStudioData: vi.fn(async () => ({
          ok: true,
          resetAt: '2026-05-29T00:00:00.000Z',
          libraryDir: 'D:/library',
          defaultWorkspaceId: 'default',
        })),
        worker: { resetWorkerState: vi.fn(async () => {}) },
      });
      const response = await routes.request('/reset', {
        method: 'POST',
        body: JSON.stringify({ confirm: STUDIO_RESET_CONFIRMATION }),
      });
      expect(response.status).toBe(200);
      expect(seen).toContain('settings.updated');
    } finally {
      unsubscribe();
    }
  });

  it('answers 409 with the running task when a reset cannot start', async () => {
    const busy = vi.fn(async () => {
      throw new StorageMaintenanceBusyError('Studio is busy: vacuuming is running.', 'vacuuming');
    });
    const routes = createStudioControlRoutes({
      resetStudioData: busy,
      worker: { resetWorkerState: vi.fn(async () => {}) },
    });
    const response = await routes.request('/reset', {
      method: 'POST',
      body: JSON.stringify({ confirm: STUDIO_RESET_CONFIRMATION }),
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ task: 'vacuuming' });
  });
});
