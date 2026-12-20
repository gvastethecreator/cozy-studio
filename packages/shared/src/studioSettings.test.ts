import { describe, expect, it } from 'vitest';

import {
  createDefaultEditableStudioSettings,
  mergeEditableStudioSettingsPatch,
  normalizeEditableStudioSettings,
  sanitizeEditableStudioSettingsPatch,
} from './studioSettings';

describe('studioSettings', () => {
  it('creates non-secret editable settings separate from bootstrap config', () => {
    expect(createDefaultEditableStudioSettings()).toEqual({
      schemaVersion: 'editable-studio-settings/v2',
      language: 'en',
      preferredWorkflow: 'default',
      outputDirectory: null,
      outputDirectoryId: null,
      defaultProviderId: 'chatgpt',
      defaultOutputMode: 'studio_library',
      autoDetectOutputSources: true,
      autoTagGenerated: true,
      libraryDetailsPanel: true,
      notifyOnUpdates: false,
      updateChannel: 'commits',
      clearReviewJobsOnStartup: false,
      toolsPanelSide: 'left',
      jobsPanelSide: 'right',
      createThumbnailPosition: 'right',
      defaultStyleIntensity: 0.75,
      defaultStyleReferenceMode: 'preserve',
      mcpAccess: 'read',
      mcpAllowedImportRoots: [],
      chatgptCreditSpend: 'ask',
      commandCenterCompactMode: false,
      intentionalStylesV1: false,
      wildcards: { enabled: true, disabledSources: [], batchMode: 'perImage' },
      helpers: { disabled: [], pinned: [] },
      duplicateImports: { sameWorkspace: 'link', otherWorkspace: 'import', trash: 'restore' },
      onboardingProgress: expect.objectContaining({ finishedAt: null, lastStep: 'welcome' }),
      showWorkspaceHistoryInCarousel: true,
      preferredLibraryId: null,
      preferredOutputPath: null,
      outputOrganization: {
        subfolderTokens: [],
        fileNameTemplate: '{timestampUtc}_{generation}_{style}_{prompt}',
      },
      providerDefaults: {
        codex: {
          providerId: 'codex',
          model: null,
          reasoningEffort: null,
          serviceTier: null,
        },
      },
      updatedAt: null,
    });
    const previous = {
      ...createDefaultEditableStudioSettings(),
      schemaVersion: 'editable-studio-settings/v1',
      outputOrganization: {
        subfolderTokens: ['workspace'],
        fileNameTemplate: '{date}_{style}_{prompt}',
      },
    };
    expect(normalizeEditableStudioSettings(previous).outputOrganization).toEqual({
      subfolderTokens: ['workspace'],
      fileNameTemplate: '{timestampUtc}_{generation}_{style}_{prompt}',
    });
    for (const settings of [
      { ...previous, schemaVersion: 'editable-studio-settings/v2' },
      { ...previous, outputOrganization: { fileNameTemplate: '{jobId}' } },
    ]) {
      expect(normalizeEditableStudioSettings(settings).outputOrganization.fileNameTemplate).toBe(
        settings.outputOrganization.fileNameTemplate,
      );
    }
  });

  it('sanitizes unknown and secret-like fields before persistence', () => {
    const patch = sanitizeEditableStudioSettingsPatch({
      defaultProviderId: 'fal',
      apiKey: 'must-not-persist',
      language: 'fr',
      updateChannel: 'nightly',
      toolsPanelSide: 'invalid',
      jobsPanelSide: null,
      preferredWorkflow: 'example.fixture/sketch',
      disabledWorkflowModules: ['timeline'],
      hiddenWorkflowModules: ['timeline'],
      mcpAllowedImportRoots: [' C:/Images ', '', 42, 'C:/Images', 'bad\0folder'],
      providerDefaults: {
        fal: {
          providerId: 'fal',
          model: 'fal-ai/nano-banana/edit',
          token: 'must-not-persist',
        },
      },
    });

    expect(patch).toEqual({
      defaultProviderId: 'fal',
      preferredWorkflow: 'example.fixture/sketch',
      mcpAllowedImportRoots: ['C:/Images'],
      providerDefaults: {
        fal: {
          providerId: 'fal',
          model: 'fal-ai/nano-banana/edit',
        },
      },
    });
  });

  it('preserves saved workflow views without accepting malformed or reserved routes', () => {
    for (const preferredWorkflow of ['fixture-sketch', 'fixture-outline', 'example.fixture/sketch'])
      expect(normalizeEditableStudioSettings({ preferredWorkflow }).preferredWorkflow).toBe(
        preferredWorkflow,
      );
    for (const preferredWorkflow of [
      'styles',
      'studio',
      'recipe-sketch',
      'constructor',
      'bad/id',
      '../local',
    ])
      expect(sanitizeEditableStudioSettingsPatch({ preferredWorkflow })).toEqual({});
  });

  it('merges patches while preserving safe provider defaults', () => {
    const settings = mergeEditableStudioSettingsPatch(
      createDefaultEditableStudioSettings(),
      {
        defaultProviderId: 'comfy',
        language: 'es',
        commandCenterCompactMode: true,
        notifyOnUpdates: true,
        updateChannel: 'releases',
        clearReviewJobsOnStartup: true,
        toolsPanelSide: 'right',
        jobsPanelSide: 'left',
        defaultStyleIntensity: 0.4,
        defaultStyleReferenceMode: 'reinterpret',
        mcpAccess: 'write',
        showWorkspaceHistoryInCarousel: false,
        preferredOutputPath: 'D:/cozy-studio/outputs',
        outputOrganization: {
          subfolderTokens: ['date', 'model', 'recipe', 'invalid'],
          fileNameTemplate: '{recipe}/{bad:name}-{jobId}',
        },
        providerDefaults: {
          comfy: {
            providerId: 'comfy',
            model: 'local-workflow',
            reasoningEffort: 'none',
          },
        },
      },
      '2026-05-25T00:00:00.000Z',
    );

    expect(settings.defaultProviderId).toBe('comfy');
    expect(settings.language).toBe('es');
    expect(settings.commandCenterCompactMode).toBe(true);
    expect(settings.notifyOnUpdates).toBe(true);
    expect(settings.updateChannel).toBe('releases');
    expect(normalizeEditableStudioSettings(settings).updateChannel).toBe('releases');
    expect(settings.clearReviewJobsOnStartup).toBe(true);
    expect(normalizeEditableStudioSettings(settings).toolsPanelSide).toBe('right');
    expect(normalizeEditableStudioSettings(settings).jobsPanelSide).toBe('left');
    expect(
      mergeEditableStudioSettingsPatch(settings, {
        toolsPanelSide: 'invalid',
        jobsPanelSide: null,
      }),
    ).toMatchObject({ toolsPanelSide: 'right', jobsPanelSide: 'left' });
    expect(settings.defaultStyleIntensity).toBe(0.4);
    expect(settings.defaultStyleReferenceMode).toBe('reinterpret');
    expect(
      mergeEditableStudioSettingsPatch(settings, { defaultStyleIntensity: 2 })
        .defaultStyleIntensity,
    ).toBe(1);
    expect(
      mergeEditableStudioSettingsPatch(settings, {
        defaultStyleIntensity: Number.NaN,
        defaultStyleReferenceMode: 'invalid',
      }).defaultStyleIntensity,
    ).toBe(0.4);
    expect(
      mergeEditableStudioSettingsPatch(settings, { defaultStyleIntensity: -2 })
        .defaultStyleIntensity,
    ).toBe(0.1);
    expect(settings.mcpAccess).toBe('write');
    expect(mergeEditableStudioSettingsPatch(settings, { mcpAccess: 'invalid' }).mcpAccess).toBe(
      'write',
    );
    expect(mergeEditableStudioSettingsPatch(settings, { mcpAccess: 'off' }).mcpAccess).toBe('off');
    expect(mergeEditableStudioSettingsPatch(settings, { mcpAccess: 'organize' }).mcpAccess).toBe(
      'organize',
    );
    expect(
      mergeEditableStudioSettingsPatch(settings, { notifyOnUpdates: 'false' }).notifyOnUpdates,
    ).toBe(true);
    expect(
      mergeEditableStudioSettingsPatch(settings, { notifyOnUpdates: false }).notifyOnUpdates,
    ).toBe(false);
    expect(settings.showWorkspaceHistoryInCarousel).toBe(false);
    expect(mergeEditableStudioSettingsPatch(settings, {}).showWorkspaceHistoryInCarousel).toBe(
      false,
    );
    expect(
      mergeEditableStudioSettingsPatch(createDefaultEditableStudioSettings(), {})
        .showWorkspaceHistoryInCarousel,
    ).toBe(true);
    expect(settings.preferredOutputPath).toBe('D:/cozy-studio/outputs');
    expect(settings.outputOrganization).toEqual({
      subfolderTokens: ['date', 'model', 'recipe'],
      fileNameTemplate: '{recipe}-{bad-name}-{jobId}',
    });
    expect(settings.providerDefaults.codex.providerId).toBe('codex');
    expect(settings.providerDefaults.comfy).toEqual({
      providerId: 'comfy',
      model: 'local-workflow',
      reasoningEffort: 'none',
      serviceTier: null,
    });
    expect(settings.updatedAt).toBe('2026-05-25T00:00:00.000Z');
  });

  it('keeps workspace as a valid output subfolder token', () => {
    const settings = mergeEditableStudioSettingsPatch(createDefaultEditableStudioSettings(), {
      outputOrganization: {
        subfolderTokens: ['workspace', 'date', 'invalid'],
      },
    });

    expect(settings.outputOrganization.subfolderTokens).toEqual(['workspace', 'date']);
  });

  it('preserves explicit nulls so provider defaults can be cleared', () => {
    const current = mergeEditableStudioSettingsPatch(createDefaultEditableStudioSettings(), {
      providerDefaults: {
        codex: {
          model: 'gpt-custom',
          reasoningEffort: 'high',
          serviceTier: 'fast',
        },
        chatgpt: { imageModel: 'gpt-image-2.6-sunburst' },
      },
    });

    const cleared = mergeEditableStudioSettingsPatch(current, {
      providerDefaults: {
        codex: {
          model: null,
          reasoningEffort: null,
          serviceTier: null,
        },
        chatgpt: { imageModel: null },
      },
    });

    expect(cleared.providerDefaults.codex).toEqual({
      providerId: 'codex',
      model: null,
      reasoningEffort: null,
      serviceTier: null,
    });
    expect(current.providerDefaults.chatgpt.imageModel).toBe('gpt-image-2.6-sunburst');
    expect(cleared.providerDefaults.chatgpt.imageModel).toBeNull();
  });
});
