import { createHash } from 'node:crypto';
import { captureWorkflowOutput } from './outputDestination';
import {
  formatOutputRelativePath,
  validateOutputTemplate,
} from '../../../packages/shared/src/outputLayout';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultEditableStudioSettings, type Job } from '../../../packages/shared/src';
import { createWorkerAssetPathing, inferGeneratedAssetMimeType } from './workerAssetPathing';

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: overrides.id ?? 'job-asset-pathing',
    workspaceId: overrides.workspaceId ?? 'default',
    kind: overrides.kind ?? 'image_generate',
    providerId: overrides.providerId ?? 'codex',
    sourceSpec: overrides.sourceSpec ?? null,
    status: overrides.status ?? 'queued',
    execution: overrides.execution ?? null,
    libraryContext: overrides.libraryContext ?? null,
    originalPrompt: overrides.originalPrompt ?? 'prompt',
    expandedPrompt: overrides.expandedPrompt ?? null,
    finalPromptUsed: overrides.finalPromptUsed ?? 'prompt',
    error: overrides.error ?? null,
    createdAt: overrides.createdAt ?? new Date().toISOString(),
    updatedAt: overrides.updatedAt ?? new Date().toISOString(),
    completedAt: overrides.completedAt ?? null,
  };
}

/** Output layout with a Workspace subfolder, as these tests check the folder slugs. */
function workspaceLayoutSettings() {
  return {
    ...createDefaultEditableStudioSettings(),
    outputOrganization: {
      subfolderTokens: ['workspace' as const],
      fileNameTemplate: '{timestamp}-{provider}-{jobId}',
    },
  };
}

describe('workerAssetPathing', () => {
  it('keeps admission numbers in filenames when jobs finish out of order and share a second', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'output-generation-order-'));
    try {
      const settings = createDefaultEditableStudioSettings();
      const allocateOutputGeneration = vi.fn((owner: string) => (owner === 'job:ninth' ? 9 : 10));
      const pathing = createWorkerAssetPathing({
        resolveExecutionOptions: () => ({
          model: 'gpt-5.4-mini',
          reasoningEffort: 'medium',
          serviceTier: null,
        }),
        readEditableStudioSettings: () => settings,
        getSetting: () => null,
        setSetting: () => {},
        resolveLibraryPath: (...segments) => path.join(root, ...segments),
        allocateOutputGeneration,
      });
      const libraryContext = {
        libraryId: 'main',
        rootPath: root,
        outputOrganization: settings.outputOrganization,
      };
      const createdAt = '2026-10-03T14:00:00.000Z';
      const tenth = createJob({ id: 'tenth', createdAt, libraryContext });
      const ninth = createJob({ id: 'ninth', createdAt, libraryContext });
      const laterPath = pathing.resolveGeneratedAssetTargetPath(tenth, 'chatgpt', '.png');
      const earlierPath = pathing.resolveGeneratedAssetTargetPath(ninth, 'chatgpt', '.png');
      expect([laterPath, earlierPath].sort()).toEqual([earlierPath, laterPath]);
      expect(path.basename(earlierPath)).toContain('_000009_');
      expect(path.basename(laterPath)).toContain('_000010_');
      expect(pathing.resolveGeneratedAssetTargetPath(ninth, 'chatgpt', '.png')).toBe(earlierPath);
      const secondOutput = pathing.resolveGeneratedAssetTargetPath(ninth, 'chatgpt', '.png', 1);
      expect(secondOutput).toBe(earlierPath.replace('.png', '-2.png'));
      expect(pathing.resolveGeneratedAssetTargetPath(ninth, 'chatgpt', '.png', 1)).toBe(
        secondOutput,
      );
      expect(allocateOutputGeneration).toHaveBeenCalledWith('job:ninth');

      const atlasGeneration = vi.fn(() => 11);
      const input = { jobId: 'atlas', createdAt: new Date(createdAt), extension: '.png' };
      const png = captureWorkflowOutput(libraryContext, input, atlasGeneration);
      const json = captureWorkflowOutput(
        libraryContext,
        { ...input, extension: '.json' },
        atlasGeneration,
      );
      expect(path.parse(png).name).toBe(path.parse(json).name);
      expect(atlasGeneration.mock.calls).toEqual([['workflow:atlas'], ['workflow:atlas']]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it('uses the shared preview, reserves collisions, and keeps a captured destination', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'output-capture-'));
    try {
      const outputRoot = path.join(root, 'chosen');
      mkdirSync(outputRoot);
      const organization = {
        subfolderTokens: ['workflow', 'date'] as const,
        fileNameTemplate: '{workspace}-{time}',
      };
      const context = {
        libraryId: 'main',
        rootPath: root,
        output: { libraryId: 'chosen', rootPath: outputRoot },
        workspaceSlug: 'CON',
        outputOrganization: { ...organization, subfolderTokens: [...organization.subfolderTokens] },
      };
      const input = {
        jobId: 'one',
        recipeId: 'camera',
        extension: '.png',
        createdAt: new Date(2026, 8, 26, 1, 2, 3),
      };
      const preview = formatOutputRelativePath(context.outputOrganization, {
        ...input,
        workspaceSlug: context.workspaceSlug,
      });
      const first = captureWorkflowOutput(context, input);
      expect(first).toBe(path.resolve(outputRoot, preview));
      expect(path.basename(first)).toBe('_CON-010203.png');
      expect(captureWorkflowOutput(context, input)).toBe(first);
      expect(captureWorkflowOutput(context, { ...input, jobId: 'two' })).toBe(
        first.replace('.png', '-2.png'),
      );
      mkdirSync(path.dirname(first), { recursive: true });
      writeFileSync(first, 'keep');
      expect(captureWorkflowOutput(context, input)).toBe(first);
      expect(readFileSync(first, 'utf8')).toBe('keep');
      const reservation = path.join(
        root,
        '.studio',
        'state',
        'output-reservations',
        `${createHash('sha256').update(first.toLowerCase()).digest('hex')}.json`,
      );
      writeFileSync(reservation, JSON.stringify({ jobId: 'one' }));
      expect(() => captureWorkflowOutput(context, input)).toThrow('Invalid output reservation');
      expect(readFileSync(first, 'utf8')).toBe('keep');

      expect(validateOutputTemplate('{unknown}')).toContain('Unknown');
      expect(validateOutputTemplate('../escape')).not.toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('infers generated asset mime type from extension', () => {
    expect(inferGeneratedAssetMimeType('x.png')).toBe('image/png');
    expect(inferGeneratedAssetMimeType('x.jpg')).toBe('image/jpeg');
    expect(inferGeneratedAssetMimeType('x.jpeg')).toBe('image/jpeg');
    expect(inferGeneratedAssetMimeType('x.webp')).toBe('image/webp');
    expect(inferGeneratedAssetMimeType('x.gif')).toBe('image/gif');
    expect(inferGeneratedAssetMimeType('x.svg')).toBe('image/svg+xml');
  });

  it('organizes discovered files into output paths and keeps bytes intact', () => {
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-asset-pathing-'));

    try {
      const pathing = createWorkerAssetPathing({
        resolveExecutionOptions: () => ({
          model: 'gpt-5.4-mini',
          reasoningEffort: 'medium',
          serviceTier: null,
        }),
        readEditableStudioSettings: workspaceLayoutSettings,
        getSetting: () => null,
        setSetting: () => {},
        resolveLibraryPath: (...segments: string[]) => path.join(tempRoot, ...segments),
      });

      const sourcePath = path.join(tempRoot, 'incoming', 'image.png');
      mkdirSync(path.dirname(sourcePath), { recursive: true });
      writeFileSync(sourcePath, 'pixel-data', 'utf8');

      const job = createJob();
      const organizedPath = pathing.organizeGeneratedAssetPath(job, sourcePath, 'codex');

      expect(organizedPath).not.toBe(sourcePath);
      expect(organizedPath).toContain(`${path.sep}outputs${path.sep}default${path.sep}`);
      expect(existsSync(organizedPath)).toBe(true);
      expect(existsSync(sourcePath)).toBe(false);
      expect(readFileSync(organizedPath, 'utf8')).toBe('pixel-data');
      writeFileSync(sourcePath, 'pixel-data');
      expect(pathing.moveGeneratedAssetToPath(sourcePath, organizedPath)).toBe(organizedPath);
      expect(existsSync(sourcePath)).toBe(false);
      writeFileSync(sourcePath, 'different-image');
      expect(() => pathing.moveGeneratedAssetToPath(sourcePath, organizedPath)).toThrow(
        'not overwritten',
      );
      expect(readFileSync(organizedPath, 'utf8')).toBe('pixel-data');
      expect(readFileSync(sourcePath, 'utf8')).toBe('different-image');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('resolves unique target paths when the generated path is already taken', () => {
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-asset-pathing-unique-'));
    const fixedTarget = path.join(tempRoot, 'outputs', 'fixed-file.png');

    try {
      const pathing = createWorkerAssetPathing({
        resolveExecutionOptions: () => ({
          model: 'gpt-5.4-mini',
          reasoningEffort: 'medium',
          serviceTier: null,
        }),
        readEditableStudioSettings: workspaceLayoutSettings,
        getSetting: () => null,
        setSetting: () => {},
        resolveLibraryPath: () => fixedTarget,
      });

      mkdirSync(path.dirname(fixedTarget), { recursive: true });
      writeFileSync(fixedTarget, 'occupied', 'utf8');

      const resolved = pathing.resolveGeneratedAssetTargetPath(createJob(), 'codex', '.png');
      expect(resolved).not.toBe(fixedTarget);
      expect(path.basename(resolved)).toBe('fixed-file-2.png');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('keeps an in-flight job on its captured Library root', () => {
    const bootstrapRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-bootstrap-library-'));
    const selectedRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-selected-library-'));

    try {
      const pathing = createWorkerAssetPathing({
        resolveExecutionOptions: () => ({
          model: 'gpt-5.4-mini',
          reasoningEffort: 'medium',
          serviceTier: null,
        }),
        readEditableStudioSettings: workspaceLayoutSettings,
        getSetting: () => null,
        setSetting: () => {},
        resolveLibraryPath: (...segments: string[]) => path.join(bootstrapRoot, ...segments),
      });

      const target = pathing.resolveGeneratedAssetTargetPath(
        createJob({
          libraryContext: { libraryId: 'library-selected', rootPath: selectedRoot },
        }),
        'codex',
        '.png',
      );

      expect(path.relative(selectedRoot, target)).not.toMatch(/^\.\./);
      expect(path.relative(bootstrapRoot, target)).toMatch(/^\.\./);
    } finally {
      rmSync(bootstrapRoot, { recursive: true, force: true });
      rmSync(selectedRoot, { recursive: true, force: true });
    }
  });

  it('places a named Workspace job under outputs/<workspace-slug>/', () => {
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-asset-workspace-'));

    try {
      const pathing = createWorkerAssetPathing({
        resolveExecutionOptions: () => ({
          model: 'gpt-5.4-mini',
          reasoningEffort: 'medium',
          serviceTier: null,
        }),
        readEditableStudioSettings: workspaceLayoutSettings,
        getSetting: () => null,
        setSetting: () => {},
        resolveLibraryPath: (...segments: string[]) => path.join(tempRoot, ...segments),
        getWorkspace: (id) =>
          id === 'ws-pixel'
            ? { id: 'ws-pixel', name: 'Pixel Art' }
            : { id: 'default', name: 'Default' },
        listWorkspaces: () => [
          { id: 'default', name: 'Default' },
          { id: 'ws-pixel', name: 'Pixel Art' },
        ],
      });

      const target = pathing.resolveGeneratedAssetTargetPath(
        createJob({ workspaceId: 'ws-pixel' }),
        'codex',
        '.png',
      );

      expect(target).toContain(`${path.sep}outputs${path.sep}Pixel-Art${path.sep}`);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('does not use preferredOutputPath as the generate library root', () => {
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-asset-library-root-'));
    const scanPath = path.join(tempRoot, 'external-scan');

    try {
      const settings = createDefaultEditableStudioSettings();
      settings.preferredOutputPath = scanPath;

      const pathing = createWorkerAssetPathing({
        resolveExecutionOptions: () => ({
          model: 'gpt-5.4-mini',
          reasoningEffort: 'medium',
          serviceTier: null,
        }),
        readEditableStudioSettings: () => settings,
        allocateOutputGeneration: () => 1,
        getSetting: () => null,
        setSetting: () => {},
        resolveLibraryPath: (...segments: string[]) => path.join(tempRoot, ...segments),
      });

      const job = createJob({
        libraryContext: { libraryId: 'library-selected', rootPath: tempRoot },
      });
      const target = pathing.resolveGeneratedAssetTargetPath(job, 'codex', '.png');

      expect(job.libraryContext?.rootPath).toBe(tempRoot);
      expect(job.libraryContext?.rootPath).not.toBe(scanPath);
      expect(path.relative(path.join(tempRoot, 'outputs'), target)).not.toMatch(/^\.\./);
      expect(target.includes('external-scan')).toBe(false);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('does not capture preferredOutputPath when creating a generate job library context', () => {
    const intake = readFileSync(
      fileURLToPath(new URL('./persistentJobIntake.ts', import.meta.url)),
      'utf8',
    );
    const factory = readFileSync(
      fileURLToPath(new URL('./appFactory.ts', import.meta.url)),
      'utf8',
    );
    expect(intake).not.toMatch(/preferredOutputPath/);
    expect(factory).not.toMatch(/preferredOutputPath/);
  });
});
