import { DatabaseSync } from 'node:sqlite';
import type { Database } from 'bun:sqlite';
import { describe, expect, it } from 'vitest';

import { captureRemovedWorkflows, REMOVED_WORKFLOWS_KEY } from './removedWorkflows';
import { hasWorkflowUsage } from './workflowModuleUsage';
import {
  EDITABLE_STUDIO_SETTINGS_KEY,
  readEditableStudioSettings,
  updateEditableStudioSettings,
  type StudioSettingsStorage,
} from './studioSettingsStore';

function createMemoryStorage(initial?: Record<string, string>): StudioSettingsStorage {
  const values = new Map(Object.entries(initial ?? {}));

  return {
    getSetting(key) {
      return values.get(key) ?? null;
    },
    setSetting(key, value) {
      values.set(key, value);
    },
  };
}

describe('studioSettingsStore', () => {
  it('returns editable Studio Settings defaults when no persisted value exists', () => {
    const settings = readEditableStudioSettings(createMemoryStorage());

    expect(settings.defaultProviderId).toBe('chatgpt');
    expect(settings.defaultOutputMode).toBe('studio_library');
    expect(settings.outputOrganization.subfolderTokens).toEqual([]);
    expect(settings.updatedAt).toBe(null);
  });

  it('persists sanitized editable settings under one stable key', () => {
    const storage = createMemoryStorage();

    const settings = updateEditableStudioSettings(
      storage,
      {
        defaultProviderId: 'fal',
        apiKey: 'must-not-persist',
        providerDefaults: {
          fal: {
            providerId: 'fal',
            model: 'fal-ai/nano-banana/edit',
            token: 'must-not-persist',
          },
        },
      },
      '2026-05-25T00:00:00.000Z',
    );

    const raw = storage.getSetting(EDITABLE_STUDIO_SETTINGS_KEY);

    expect(settings.defaultProviderId).toBe('fal');
    expect(raw).toContain('fal-ai/nano-banana/edit');
    expect(raw).not.toContain('must-not-persist');
  });

  it('captures the upgrade once from the last settings or undecided 0.3.0 usage', () => {
    const offer = (storage: StudioSettingsStorage) =>
      JSON.parse(storage.getSetting(REMOVED_WORKFLOWS_KEY) ?? 'null');
    const starters = [
      'remaster',
      'character',
      'camera',
      'spritesheet',
      'timeline',
      'visual-perception',
      'relight',
    ];

    const fresh = createMemoryStorage();
    captureRemovedWorkflows(fresh, true, () => false);
    captureRemovedWorkflows(fresh, false, () => true);
    expect(offer(fresh)).toEqual({ pendingRecipeIds: [], reviewed: true });

    // Read a beta snapshot directly. Current settings normalization may discard retired IDs.
    const decisions = JSON.stringify([
      'character-lab',
      'cinematic',
      'animation-sequence',
      'sprite-atlas',
    ]);
    const beta = createMemoryStorage({
      workflow_module_defaults: decisions,
      [EDITABLE_STUDIO_SETTINGS_KEY]: JSON.stringify({
        preferredWorkflow: 'fixture-outline',
        hiddenWorkflowModules: ['parallax'],
        disabledWorkflowModules: [
          'character-lab',
          'animation-sequence',
          'character-sheet',
          'sprite-atlas',
        ],
      }),
    });
    captureRemovedWorkflows(beta, false, () => {
      throw new Error('Existing decisions must not be inferred again from usage');
    });
    const saved = updateEditableStudioSettings(beta, { language: 'es' });
    expect(saved.preferredWorkflow).toBe('fixture-outline');
    expect(saved).not.toHaveProperty('hiddenWorkflowModules');
    expect(saved).not.toHaveProperty('disabledWorkflowModules');
    expect(JSON.parse(beta.getSetting(EDITABLE_STUDIO_SETTINGS_KEY) ?? '{}')).toEqual(saved);
    expect(beta.getSetting('workflow_module_defaults')).toBe(decisions);
    expect(offer(beta)).toEqual({
      pendingRecipeIds: [...starters.filter((id) => id !== 'character'), 'cinematic'],
      reviewed: false,
    });
    beta.setSetting(
      REMOVED_WORKFLOWS_KEY,
      JSON.stringify({ pendingRecipeIds: [], reviewed: true }),
      '',
    );
    captureRemovedWorkflows(beta, false, () => true);
    expect(offer(beta).pendingRecipeIds).toEqual([]);

    const legacy = createMemoryStorage({
      [EDITABLE_STUDIO_SETTINGS_KEY]: JSON.stringify({ disabledWorkflowModules: ['cinematic'] }),
    });
    const sqlite = new DatabaseSync(':memory:');
    try {
      sqlite.exec(`
        CREATE TABLE jobs (recipe_id TEXT, source_spec_json TEXT);
        CREATE TABLE catalog_images (recipe_id TEXT);
        INSERT INTO jobs VALUES ('cinematic', 'invalid'), ('sprite-atlas', NULL),
          (NULL, '{"recipeId":"character-poses"}');
        INSERT INTO catalog_images VALUES ('animation-sequence');
      `);
      const db = { query: (sql: string) => sqlite.prepare(sql) } as unknown as Database;
      captureRemovedWorkflows(legacy, false, (ids) =>
        hasWorkflowUsage(ids, { db, libraryDirs: [] }),
      );
      captureRemovedWorkflows(legacy, false, () => false);
      expect(offer(legacy)).toEqual({
        pendingRecipeIds: [...starters, 'sprite-atlas', 'animation-sequence', 'character-lab'],
        reviewed: false,
      });
    } finally {
      sqlite.close();
    }
  });

  it('falls back to defaults when the stored payload is corrupt', () => {
    const storage = createMemoryStorage({
      [EDITABLE_STUDIO_SETTINGS_KEY]: '{broken-json',
    });

    expect(readEditableStudioSettings(storage).defaultProviderId).toBe('chatgpt');
  });
});
