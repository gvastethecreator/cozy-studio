import { describe, expect, it, vi } from 'vitest';

import {
  createDefaultSavedStyleMixFieldControls,
  type SavedStyleMix,
  type SavedStyleMixSlot,
} from '../../../packages/shared/src/savedStyleMixes';
import { openTestDatabase } from './db/testDatabase';
import { createSavedStyleMixRoutes } from './savedStyleMixRoutes';
import { createSqliteSavedStyleMixStore } from './sqliteSavedStyleMixes';

function makeSlot(
  presetId: string,
  presetName: string,
  overrides: Partial<SavedStyleMixSlot> = {},
): SavedStyleMixSlot {
  return {
    presetId,
    presetName,
    packId: 'example.pack-a',
    packName: 'Example Pack A',
    strength: 0.75,
    enabled: true,
    fieldControls: createDefaultSavedStyleMixFieldControls(),
    avoidRulesMode: 'merge',
    ...overrides,
  };
}

describe('saved style mix persistence and routes', () => {
  it('saves, persists across store instances, renames, validates, and deletes mixes', async () => {
    const db = openTestDatabase();
    const store = createSqliteSavedStyleMixStore(db);
    const publishEvent = vi.fn();
    const routes = createSavedStyleMixRoutes({ store, publishEvent });

    const customFields = {
      ...createDefaultSavedStyleMixFieldControls(),
      cameraComposition: { enabled: false, weight: 0.5 },
      colorTone: { enabled: true, weight: 0.45 },
    };

    const createResponse = await routes.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Editorial Ink Blend',
        slots: [
          makeSlot('fixture.style-1', 'Ink Study', {
            strength: 0.65,
            fieldControls: customFields,
            avoidRulesMode: 'strict',
          }),
          makeSlot('fixture.style-2', 'Warm Grain', {
            packId: 'example.pack-b',
            packName: 'Example Pack B',
            strength: 0.4,
            enabled: false,
            avoidRulesMode: 'ignore',
          }),
        ],
      }),
    });

    expect(createResponse.status).toBe(201);
    const created = (await createResponse.json()) as SavedStyleMix;
    expect(created.name).toBe('Editorial Ink Blend');
    expect(created.slots).toHaveLength(2);
    expect(created.slots[0]).toMatchObject({
      presetId: 'fixture.style-1',
      packId: 'example.pack-a',
      strength: 0.65,
      enabled: true,
      avoidRulesMode: 'strict',
      fieldControls: expect.objectContaining({
        cameraComposition: { enabled: false, weight: 0.5 },
        colorTone: { enabled: true, weight: 0.45 },
      }),
    });
    expect(created.slots[1]).toMatchObject({
      presetId: 'fixture.style-2',
      packId: 'example.pack-b',
      strength: 0.4,
      enabled: false,
      avoidRulesMode: 'ignore',
    });

    // Survives reload: a fresh store instance reading the same SQLite database sees the exact mix.
    const reloadedStore = createSqliteSavedStyleMixStore(db);
    expect(reloadedStore.listSavedStyleMixes()).toEqual([created]);

    const listResponse = await routes.request('/');
    expect(listResponse.status).toBe(200);
    await expect(listResponse.json()).resolves.toEqual({ mixes: [created] });

    const renameResponse = await routes.request(`/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Soft Ink Study' }),
    });
    expect(renameResponse.status).toBe(200);
    const renamed = (await renameResponse.json()) as SavedStyleMix;
    expect(renamed.name).toBe('Soft Ink Study');
    expect(renamed.slots).toEqual(created.slots);

    const invalidCreate = await routes.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '   ', slots: [] }),
    });
    expect(invalidCreate.status).toBe(400);

    const invalidRename = await routes.request(`/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '   ' }),
    });
    expect(invalidRename.status).toBe(400);

    const deleteResponse = await routes.request(`/${created.id}`, { method: 'DELETE' });
    expect(deleteResponse.status).toBe(200);
    await expect(deleteResponse.json()).resolves.toMatchObject({
      id: created.id,
      name: 'Soft Ink Study',
    });

    expect(reloadedStore.listSavedStyleMixes()).toEqual([]);
    const missingResponse = await routes.request(`/${created.id}`);
    expect(missingResponse.status).toBe(404);

    expect(publishEvent).toHaveBeenCalledWith(
      'style.mix.created',
      expect.objectContaining({ id: created.id, name: 'Editorial Ink Blend' }),
    );
    expect(publishEvent).toHaveBeenCalledWith(
      'style.mix.updated',
      expect.objectContaining({ id: created.id, name: 'Soft Ink Study' }),
    );
    expect(publishEvent).toHaveBeenCalledWith(
      'style.mix.deleted',
      expect.objectContaining({ id: created.id, name: 'Soft Ink Study' }),
    );
  });
});
