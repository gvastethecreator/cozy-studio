/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultEditableStudioSettings } from '../packages/shared/src';
import { StudioSettingsModal } from './StudioSettingsModal';
import {
  buildStudioSettingsPatch,
  getStudioSettingsFormState,
  OUTPUT_SUBFOLDER_PRESETS,
} from '../lib/studioSettingsForm';
import {
  openStudioSettings,
  requestStudioSettingsDomain,
  visibleStudioSettingsDomainTabs,
} from '../lib/studioSettingsDomains';
import { setLanguage, t } from '../lib/i18n';
import { getToastsSnapshot } from '../contexts/toastStore';
import { findCatalogDuplicates } from '../services/studio-api/maintenance';
import { archiveCatalogByFilter } from '../services/studio-api/catalog';
import { importLibraryArchive } from '../services/studio-api/workspaces';

const workspaceState = vi.hoisted(() => ({
  activeWorkspaceId: 'default',
  workspaces: [{ id: 'default', name: 'Test workspace' }],
  createWorkspace: vi.fn(),
  adoptWorkspace: vi.fn(),
  setActiveWorkspace: vi.fn(),
  renameWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
  updateWorkspaceAppearance: vi.fn(),
  setWorkspaceStyleScope: vi.fn(),
}));
vi.mock('../services/studio-api/workspaces', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  importLibraryArchive: vi.fn(),
}));
vi.mock('../services/studio-api/userStyles', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listUserStylePresets: vi.fn().mockResolvedValue({ styles: [] }),
}));
vi.mock('../services/studio-api/extensions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listAvailableExtensions: vi.fn().mockResolvedValue({ sources: [], tokenConfigured: false }),
  getExtensionHub: vi.fn().mockResolvedValue({ configured: false, url: null }),
}));
vi.mock('../lib/installedStylePacks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reloadInstalledStylePacks: vi.fn().mockResolvedValue({
    extensions: [],
    installedLayers: {},
    origins: {},
    invalid: [],
  }),
}));
vi.mock('../contexts/WorkspaceContext', () => ({ useWorkspaceState: () => workspaceState }));
vi.mock('../services/studio-api/maintenance', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findCatalogDuplicates: vi.fn(),
}));
vi.mock('../services/studio-api/catalog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  archiveCatalogByFilter: vi.fn(),
  queryCatalogWorkspaceSummaries: vi
    .fn()
    .mockResolvedValue([{ workspaceId: 'ws-art', imageCount: 7 }]),
}));

const theme = vi.hoisted(() => ({
  preferences: {},
  savedPreferences: {},
  previewPreferences: vi.fn(),
  changePreferences: vi.fn(),
}));
vi.mock('../hooks/useTheme', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTheme: () => theme,
}));
vi.mock('../contexts/GlobalContext', () => ({
  useWorkspaceState: () => workspaceState,
  useToastUi: () => ({ addToast: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  setLanguage('en');
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  workspaceState.activeWorkspaceId = 'default';
  workspaceState.workspaces = [{ id: 'default', name: 'Test workspace' }];
  workspaceState.createWorkspace.mockClear();
  workspaceState.adoptWorkspace.mockClear();
  workspaceState.setActiveWorkspace.mockClear();
  workspaceState.renameWorkspace.mockClear();
  workspaceState.deleteWorkspace.mockClear();
  workspaceState.updateWorkspaceAppearance.mockClear();
  workspaceState.setWorkspaceStyleScope.mockClear();
  vi.mocked(importLibraryArchive).mockReset();
});

function renderSettingsModal(
  overrides: Partial<React.ComponentProps<typeof StudioSettingsModal>> = {},
  view: (element: React.ReactElement) => unknown = render,
) {
  view(
    React.createElement(StudioSettingsModal, {
      isOpen: true,
      settings: createDefaultEditableStudioSettings(),
      libraryDir: 'D:/Library',
      isLoading: false,
      error: null,
      providerCapabilities: null,
      providerRuntimePreflight: null,
      outputSources: null,
      outputSourceFiles: {},
      isLoadingOutputSources: false,
      loadingOutputSourceFiles: {},
      isRegisteringOutputSource: false,
      importingOutputSources: {},
      onClose: vi.fn(),
      onRefresh: vi.fn(),
      onUpdate: vi.fn().mockResolvedValue(undefined),
      onExportLegacyWorkspaceSnapshot: vi.fn(),
      onRegisterOutputSource: vi.fn(),
      onRemoveOutputSource: vi.fn(),
      onLoadOutputSourceFiles: vi.fn(),
      onImportOutputSourceFiles: vi.fn(),
      maintenance: {
        audit: null,
        thumbnailBackfillResult: null,
        isLoadingAudit: false,
        runningAction: null,
        refreshAudit: vi.fn(),
        compactStorage: vi.fn(),
        backfillThumbnails: vi.fn(),
        pruneToolingLogs: vi.fn(),
      },
      onRequestDeleteWorkspace: vi.fn(),
      onRequestEmptyTrash: vi.fn(),
      onResetStudio: vi.fn(),
      isResettingStudio: false,
      ...overrides,
    }),
  );
}

it('finds Spanish settings and focuses maintenance and Library archive controls', async () => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  setLanguage('es');
  renderSettingsModal();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar ajustes' }), {
    target: { value: 'almacenamiento' },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Mantenimiento del almacenamiento/ }));
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: t('settings.health.checkAll') }),
  );
  expect(screen.getByRole('searchbox', { name: 'Buscar ajustes' })).toHaveProperty('value', '');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar ajustes' }), {
    target: { value: 'exportar espacio' },
  });
  // The export is behind the arrow of the active workspace; the search opens it.
  fireEvent.click(screen.getByRole('button', { name: /^Exportar \/ importar espacio/ }));
  await waitFor(() =>
    expect(document.activeElement?.getAttribute('data-tooltip')).toBe(
      t('settings.archive.exportTip'),
    ),
  );
});

it('saves each change at once, asks before Full control and restores a value that was not saved', async () => {
  const settings = createDefaultEditableStudioSettings();
  const onUpdate = vi.fn().mockResolvedValue(undefined);
  const notice = () => getToastsSnapshot().at(-1);
  renderSettingsModal({ settings, onUpdate });
  const reviews = screen.getByRole('switch', { name: t('settings.row.clearReview') });

  // Only the key that changed is sent. The parent still has the old settings here.
  await act(async () => fireEvent.click(reviews));
  expect(onUpdate.mock.calls).toEqual([[{ clearReviewJobsOnStartup: true }]]);
  expect(notice()?.type).toBe('success');
  onUpdate.mockRejectedValueOnce(new Error('Disk is full'));
  await act(async () => fireEvent.click(reviews));
  expect(notice()).toMatchObject({ type: 'error', action: { label: t('library.retry') } });
  expect(notice()?.message).toContain('Disk is full');
  expect(reviews.getAttribute('aria-checked')).toBe('false');

  // An invalid filename stays in its field.
  onUpdate.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Folders & names' }));
  const template = screen.getByLabelText('File name template');
  fireEvent.change(template, { target: { value: '{unknown}' } });
  fireEvent.blur(template);
  expect(screen.getByRole('alert').textContent).toContain(
    getStudioSettingsFormState(settings).outputFileNameTemplate,
  );
  expect(onUpdate).not.toHaveBeenCalled();
  fireEvent.change(template, { target: { value: '{jobId}' } });
  await act(async () => fireEvent.blur(template));
  expect(onUpdate.mock.calls).toMatchObject([
    [{ outputOrganization: { fileNameTemplate: '{jobId}' } }],
  ]);

  onUpdate.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Agents' }));
  const fullControl = () => fireEvent.click(screen.getByRole('radio', { name: /^Full control/ }));
  fullControl();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(onUpdate).not.toHaveBeenCalled();
  fullControl();
  await act(async () =>
    fireEvent.click(
      screen.getByRole('button', { name: t('settings.consent.fullControl.confirm') }),
    ),
  );
  expect(onUpdate.mock.calls).toEqual([[{ mcpAccess: 'write' }]]);
});

describe('StudioSettingsModal provider defaults', () => {
  it('keeps favorites by default, requires a keeper and reports actual archive results after rescanning', async () => {
    const images = ['keeper', 'favorite', 'copy', 'locked'].map((id) => ({
      id,
      thumbnailUrl: null,
      publicUrl: `/library/${id}.png`,
      createdAt: '2026-01-01',
      isFavorite: id === 'keeper' || id === 'favorite',
      recipeId: 'default',
      width: 256,
      height: 256,
      fileSizeBytes: 100,
    }));
    vi.mocked(findCatalogDuplicates)
      .mockResolvedValueOnce({
        hashedNow: 4,
        pending: 0,
        checked: 4,
        total: 4,
        skipped: 0,
        exactGroups: [],
        groups: [{ keeperId: 'keeper', images }],
      })
      .mockResolvedValueOnce({
        hashedNow: 0,
        pending: 0,
        checked: 3,
        total: 3,
        skipped: 0,
        exactGroups: [],
        groups: [{ keeperId: 'keeper', images: images.filter((image) => image.id !== 'copy') }],
      });
    vi.mocked(archiveCatalogByFilter).mockResolvedValueOnce({
      ok: true,
      action: 'archive',
      matchedCount: 2,
      changedCount: 1,
      failed: [{ id: 'locked', reason: 'operation_failed', message: 'File is locked' }],
    });
    renderSettingsModal();
    fireEvent.click(screen.getByRole('button', { name: 'Maintenance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find duplicates in Test workspace' }));
    await screen.findByText('4 of 4 images checked in Test workspace');
    expect(
      screen
        .getByRole('checkbox', { name: 'Move image keeper to Trash' })
        .getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      screen
        .getByRole('checkbox', { name: 'Move image favorite to Trash' })
        .getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      screen
        .getByRole('checkbox', { name: 'Move image copy to Trash' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Move image keeper to Trash' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Move image favorite to Trash' }));
    expect(screen.getByText('Keep at least one image in each group.')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Move 4 to Trash' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Move image keeper to Trash' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Move image favorite to Trash' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move 2 to Trash' }));
    expect(archiveCatalogByFilter).not.toHaveBeenCalled();
    const confirmation = screen.getByRole('dialog', { name: 'Move 2 to Trash' });
    expect(confirmation.textContent).toContain('restored from Trash');
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Move 2 to Trash' }));
    await waitFor(() =>
      expect(archiveCatalogByFilter).toHaveBeenCalledWith({
        ids: ['copy', 'locked'],
        workspaceId: 'default',
      }),
    );
    await screen.findByText('3 of 3 images checked in Test workspace');
    expect(screen.getByText('Moved 1 to Trash.')).toBeTruthy();
    expect(screen.getByText('locked: File is locked')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Move image copy to Trash' })).toBeNull();
    expect(findCatalogDuplicates).toHaveBeenCalledTimes(2);
  });

  it('round-trips editable provider defaults including nullable resets', () => {
    const settings = createDefaultEditableStudioSettings();
    settings.providerDefaults.codex = {
      providerId: 'codex',
      model: null,
      reasoningEffort: null,
      serviceTier: null,
    };

    settings.mcpAccess = 'write';
    settings.mcpAllowedImportRoots = ['C:/References', 'D:/Art'];
    settings.clearReviewJobsOnStartup = true;
    settings.toolsPanelSide = 'right';
    settings.jobsPanelSide = 'left';
    settings.defaultStyleIntensity = 0.4;
    settings.defaultStyleReferenceMode = 'reinterpret';
    const patch = buildStudioSettingsPatch(getStudioSettingsFormState(settings));

    expect(patch.mcpAccess).toBe('write');
    expect(patch.mcpAllowedImportRoots).toEqual(settings.mcpAllowedImportRoots);
    expect(
      buildStudioSettingsPatch({
        ...getStudioSettingsFormState(settings),
        mcpAllowedImportRoots: '',
      }).mcpAllowedImportRoots,
    ).toEqual([]);
    expect(patch.toolsPanelSide).toBe('right');
    expect(patch.jobsPanelSide).toBe('left');
    expect(patch.clearReviewJobsOnStartup).toBe(true);
    expect(patch.defaultStyleIntensity).toBe(0.4);
    expect(patch.defaultStyleReferenceMode).toBe('reinterpret');
    expect(patch.providerDefaults?.codex).toEqual(settings.providerDefaults.codex);
  });

  it('keeps imports in the shown workspace and adopts an archive workspace without creating it again', async () => {
    workspaceState.activeWorkspaceId = 'current';
    workspaceState.workspaces.push({ id: 'current', name: 'Current workspace' });
    const importFiles = vi.fn();
    requestStudioSettingsDomain({ section: 'organization', tab: 'collection' });
    renderSettingsModal({
      outputSources: {
        registry: {
          schemaVersion: 'external-output-sources/v1',
          sources: [
            {
              id: 'source',
              label: 'External',
              path: 'D:/External',
              providerId: null,
              status: 'registered',
              createdAt: '',
              updatedAt: '',
            },
          ],
        },
        candidates: [],
      },
      outputSourceFiles: {
        source: {
          files: [
            {
              relativePath: 'image.png',
              fileName: 'image.png',
              sizeBytes: 1,
              modifiedAt: null,
              mimeType: 'image/png',
            },
          ],
          importedCount: 0,
          hasMore: false,
          error: null,
        },
      },
      onImportOutputSourceFiles: importFiles,
    });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Collections\b/, pressed: true })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(visibleStudioSettingsDomainTabs().map((tab) => t(tab.labelKey)));
    // Tags and Styles panels need the workspace provider and live in their own files.
    for (const tab of visibleStudioSettingsDomainTabs().filter(
      ({ id }) => id !== 'extensions' && id !== 'styles',
    )) {
      fireEvent.click(within(nav).getByRole('button', { name: t(tab.labelKey) }));
      expect(document.body.textContent).not.toContain('Preferred Output Path');
      expect(document.querySelector('[class*="bg-zinc-950"]')).toBeNull();
    }
    fireEvent.click(within(nav).getByRole('button', { name: 'Library' }));
    expect(screen.getByRole('button', { name: /^Tags\b/, pressed: true })).toBeTruthy();
    expect(
      screen.getByRole('combobox', { name: t('settings.row.importWorkspace') }).textContent,
    ).toContain('Current workspace');
    fireEvent.click(screen.getByRole('button', { name: 'Details of External' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Choose image.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import 1' }));
    expect(importFiles).toHaveBeenCalledWith('source', ['image.png'], 'current');
    vi.mocked(importLibraryArchive).mockResolvedValueOnce({
      workspace: {
        id: 'restored',
        name: 'Restored',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        filter: {},
        sortOrder: 'newest',
        styleScope: [],
      },
      imported: 1,
      skipped: [],
      missing: [],
      skippedStylePacks: [],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Workspaces' }));
    expect(screen.getByRole('button', { name: 'Import a workspace ZIP' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Workspace archive ZIP'), {
      target: { files: [new File(['fixture'], 'library.zip', { type: 'application/zip' })] },
    });
    await waitFor(() =>
      expect(workspaceState.adoptWorkspace).toHaveBeenCalledWith(
        {
          id: 'restored',
          name: 'Restored',
          createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
          styleScope: [],
        },
        { activate: true },
      ),
    );
    expect(workspaceState.createWorkspace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Providers' }));
    // The provider in use is one row, with its decorative brand mark.
    const inUse = document.querySelector('[data-settings-row="defaultProvider"] [data-provider]');
    expect(inUse?.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('keeps a flat default output preset alongside date provider model and recipe', () => {
    expect(OUTPUT_SUBFOLDER_PRESETS[0]).toEqual({
      labelKey: 'settings.output.preset.flat',
      value: [],
    });
    expect(OUTPUT_SUBFOLDER_PRESETS.map((preset) => preset.value)).toContainEqual([
      'date',
      'provider',
      'recipe',
    ]);
    expect(OUTPUT_SUBFOLDER_PRESETS.map((preset) => preset.value)).toContainEqual([
      'date',
      'model',
      'recipe',
    ]);
  });

  it('provides dedicated Workspaces and Styles sections, didactic Maintenance prompts, and search fallback rows', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    workspaceState.workspaces = [
      { id: 'default', name: 'Outputs' },
      { id: 'ws-art', name: 'Concept Art' },
    ];
    let rerender: ReturnType<typeof render>['rerender'] = () => undefined;
    const onRequestDeleteWorkspace = vi.fn();
    renderSettingsModal(
      { onRequestDeleteWorkspace },
      (element) => ({ rerender } = render(element)),
    );

    // 1. Workspaces section: list, rename, appearance trigger, default badge, folder link
    fireEvent.click(screen.getByRole('button', { name: 'Workspaces' }));
    expect(document.querySelector('[data-settings-workspace-id="default"]')).not.toBeNull();
    expect(document.querySelector('[data-settings-workspace-id="ws-art"]')).not.toBeNull();
    // Its settings are behind the arrow, out of reach until it opens.
    const artDetails = screen.getByRole('button', { name: 'Details of Concept Art' });
    const artRegion = document.getElementById(artDetails.getAttribute('aria-controls')!)!;
    expect(artRegion.hasAttribute('inert')).toBe(true);
    fireEvent.click(artDetails);
    expect(artRegion.hasAttribute('inert')).toBe(false);
    expect(
      screen.getByRole('button', { name: 'Customize color and emoji for Concept Art' }),
    ).toBeTruthy();
    const renameInput = screen.getByLabelText('Rename workspace Concept Art');
    fireEvent.change(renameInput, {
      target: { value: 'World Art' },
    });
    fireEvent.blur(renameInput);
    expect(workspaceState.renameWorkspace).toHaveBeenCalledWith('ws-art', 'World Art');
    // The question before a deletion says how many images go to the Trash; the default one stays.
    fireEvent.click(screen.getByRole('button', { name: 'Delete… Concept Art' }));
    await waitFor(() =>
      expect(onRequestDeleteWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'ws-art', imageCount: 7 }),
      ),
    );
    expect(screen.queryByRole('button', { name: 'Delete… Outputs' })).toBeNull();

    // Jump to Folders & names from the Workspaces section
    fireEvent.click(screen.getByRole('button', { name: 'Change the output folder' }));
    expect(document.querySelector('[data-settings-row="workspaceFolders"]')).not.toBeNull();

    // 2. Styles section owns Style packs, My styles & style defaults; Extensions owns the extension list
    fireEvent.click(screen.getByRole('button', { name: 'Styles' }));
    expect(document.querySelector('[data-settings-row="stylePacks"]')).not.toBeNull();
    expect(document.querySelector('[data-settings-row="userStyles"]')).not.toBeNull();
    expect(document.querySelector('[data-settings-row="styleIntensity"]')).not.toBeNull();
    expect(document.querySelector('[data-settings-row="codeExtensions"]')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Extensions' }));
    expect(document.querySelector('[data-settings-row="codeExtensions"]')).not.toBeNull();
    expect(document.querySelector('[data-settings-row="stylePacks"]')).toBeNull();

    // 3. Maintenance names the problem and writes only after its plan and a confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Maintenance' }));
    const backfillThumbnails = vi.fn(() =>
      Promise.resolve({
        libraryDir: 'D:/Library',
        dbPath: 'D:/Library/studio.sqlite',
        backup: null,
        mode: 'dry-run' as const,
        limit: 1000,
        scannedRows: 6,
        plannedRows: 6,
        missingSourceFiles: 0,
        wroteRows: 0,
        errors: 0,
      }),
    );
    const maintenance = {
      audit: {
        libraryDir: 'D:/Library',
        dbPath: 'D:/Library/studio.sqlite',
        database: { bytes: 1000, formattedBytes: '1000 B', walBytes: 0, shmBytes: 0 },
        counts: {},
        payloadFields: [],
        catalog: { rows: 80, missingThumbnails: 6, knownExactDuplicates: 0 },
        inputStoreReview: null,
        modelStoreUnnamed: 0,
        references: {
          files: 0,
          bytes: 0,
          uniqueHashes: 0,
          duplicateFiles: 0,
          duplicateBytes: 0,
          formattedDuplicateBytes: '0 B',
        },
        directories: {},
      },
      thumbnailBackfillResult: null,
      isLoadingAudit: false,
      runningAction: null,
      refreshAudit: vi.fn(),
      compactStorage: vi.fn(),
      backfillThumbnails,
      pruneToolingLogs: vi.fn(),
    };
    renderSettingsModal({ maintenance }, rerender);
    expect(screen.getByRole('heading', { name: '6 thumbnails are missing' })).toBeTruthy();
    const rebuild = screen.getByRole('button', { name: 'Rebuild 6' }) as HTMLButtonElement;
    await waitFor(() => expect(rebuild.disabled).toBe(false));
    fireEvent.click(rebuild);
    expect(backfillThumbnails.mock.calls).toEqual([[{ limit: 1000 }]]);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(backfillThumbnails).toHaveBeenLastCalledWith({
      write: true,
      confirm: 'backfill-thumbnails',
      limit: 1000,
    });

    // 4. Links from before a section moved or joined another still find their place
    act(() => openStudioSettings('updates'));
    expect(
      screen.getByRole('button', { name: 'Version & help' }).getAttribute('aria-current'),
    ).toBe('page');
    act(() => openStudioSettings('maintenance', 'agentAccess'));
    expect(screen.getByRole('button', { name: 'Agents' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: /^Read only/ }));
    expect(document.querySelectorAll('[data-diagnostic-prompt]').length).toBe(6);

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy prompt: Images missing from Library' }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copiedText = String(writeText.mock.calls[0]?.[0] ?? '');
    expect(copiedText).toContain('cozy-studio-mcp');
    expect(copiedText).toContain('read-only');
    expect(copiedText).toContain('studio_catalog');

    // 5. Searching a conditionally hidden row jumps to its fallback row
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search settings' }), {
      target: { value: 'Move existing images' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Move existing images/ }));
    expect(document.activeElement).toBe(
      screen.getByRole('switch', { name: 'Use workspace as the top folder' }),
    );
  });
});
