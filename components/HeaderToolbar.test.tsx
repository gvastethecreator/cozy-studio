/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StudioCommandCenterProjection } from '../lib/commandCenterProjection';
import type { StudioUsageSummary } from '../lib/studioDiagnostics';
import { ThemeProvider } from '../hooks/useTheme';
import { HeaderToolbar, type HeaderToolbarProps } from './HeaderToolbar';
import { StudioNavigationRail } from './shell/StudioNavigationRail';
import {
  RecipeWorkbenchContext,
  createWorkflowPromptStore,
} from './recipes/recipeWorkbenchContextState';

// No extension list: the header must not ask a running Studio.
vi.mock('../lib/codeExtensionState', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/codeExtensionState')>()),
  useCodeExtensions: () => [],
}));

afterEach(() => {
  cleanup();
  window.localStorage.removeItem('cozy-studio-appearance');
  window.localStorage.removeItem('cozy-studio-theme-index');
  window.localStorage.removeItem('cozy-studio-navigation-expanded');
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-appearance');
});

const usage: StudioUsageSummary = {
  value: '120',
  meta: 'ChatGPT Pro',
  tooltip: 'Available usage for ChatGPT Pro',
  unitLabel: 'credits',
  limits: [],
  tone: 'available',
  isLoading: false,
};

const commandCenter: StudioCommandCenterProjection = {
  compactMode: false,
  runtimeStatus: { label: 'Ready', tone: 'success', tooltip: 'Runtime ready.' },
  provider: {
    id: 'codex',
    label: 'Codex app-server',
    shortLabel: 'Codex',
    toolbarLabel: 'Codex',
    status: 'active',
    tone: 'success',
    tooltip: 'Ready',
    canExecute: true,
    statusDetail: 'Ready',
  },
  providerOptions: [],
  queue: { activeCount: 1, reviewCount: 4, isOpen: false },
};

function renderHeader(
  overrides: Partial<HeaderToolbarProps> = {},
  compare?: { showReference: boolean; toggle: () => void } | null,
) {
  const props: HeaderToolbarProps = {
    isGenerating: false,
    workspaces: [
      {
        id: 'default',
        name: 'Shots',
        createdAt: 1,
        imageCount: 3,
        totalFileSizeBytes: 0,
        knownFileSizeCount: 0,
      },
    ],
    activeWorkspaceId: 'default',
    onSwitchWorkspace: vi.fn(),
    onAddWorkspace: vi.fn(),
    onDeleteWorkspace: vi.fn(),
    onRenameWorkspace: vi.fn(),
    onReorderWorkspaces: vi.fn(),
    routeView: 'recipes',
    currentView: 'recipes',
    onViewChange: vi.fn(),
    activeRecipe: null,
    onCloseRecipe: vi.fn(),
    onOpenDashboard: vi.fn(),
    onOpenOnboarding: vi.fn(),
    onOpenSupport: vi.fn(),
    onOpenChat: vi.fn(),
    onOpenTrash: vi.fn(),
    trashCount: 0,
    onToggleDebug: vi.fn(),
    usage,
    commandCenter,
    isQueueOpen: false,
    onToggleQueue: vi.fn(),
    onOpenSettings: vi.fn(),
    onSelectProvider: vi.fn(),
    isProviderSaving: false,
    onSelectRecipe: vi.fn(),
    ...overrides,
  };
  return render(
    <ThemeProvider>
      <RecipeWorkbenchContext
        value={{
          controls: null,
          action: null,
          overlay: null,
          sidePanel: null,
          compare: compare ?? null,
          setCompare: vi.fn(),
          promptStore: createWorkflowPromptStore(),
        }}
      >
        <StudioNavigationRail {...props} workspaceOpen={false} />
        <HeaderToolbar {...props} workspaceOpen={false} setWorkspaceOpen={vi.fn()} />
      </RecipeWorkbenchContext>
    </ThemeProvider>,
  );
}

describe('HeaderToolbar chrome', () => {
  it('keeps workspace on the right and drops provider and jobs from the top bar', () => {
    renderHeader();

    expect(screen.getByRole('button', { name: 'Open create workspace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Library' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /open workspace switcher: shots/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Workflow: Default' })).toBeTruthy();
    expect(document.querySelector('.create-workflow-block.is-header')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Studio navigation' });
    expect(nav.contains(screen.getByRole('button', { name: 'Open create workspace' }))).toBe(true);
    expect(nav.contains(screen.getByRole('button', { name: 'Workflow: Default' }))).toBe(false);
    expect(screen.queryByRole('button', { name: /change provider/i })).toBeNull();
    expect(nav.contains(screen.getByRole('button', { name: /open jobs/i }))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(nav.getAttribute('data-expanded')).toBe('true');
    expect(localStorage.getItem('cozy-studio-navigation-expanded')).toBe('true');
    expect(document.querySelector('.studio-toolbar-shell.studio-bar')).toBeTruthy();
  });

  it('toggles light and dark appearance from the toolbar', () => {
    renderHeader();
    const toggle = screen.getByRole('button', { name: 'Switch to dark appearance' });
    expect(document.documentElement.getAttribute('data-theme')).toBe('paper');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Switch to light appearance' })).toBeTruthy();
    expect(document.documentElement.getAttribute('data-theme')).toBe('carbon');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light appearance' }));
    expect(screen.getByRole('button', { name: 'Switch to dark appearance' })).toBeTruthy();
    expect(document.documentElement.getAttribute('data-theme')).toBe('paper');
  });

  it('opens setup from the Help menu and Trash directly from navigation', async () => {
    const onOpenOnboarding = vi.fn();
    const onOpenTrash = vi.fn();
    renderHeader({ onOpenOnboarding, onOpenTrash });
    fireEvent.click(screen.getByRole('button', { name: 'Open help and setup' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Set up Cozy Studio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Trash' }));
    expect(onOpenOnboarding).toHaveBeenCalledOnce();
    expect(onOpenTrash).toHaveBeenCalledOnce();
  });

  it('opens the workflow picker explicitly from Library and chooses Default', async () => {
    const onCloseRecipe = vi.fn();
    renderHeader({ currentView: 'studio', routeView: 'studio', onCloseRecipe });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create with workflow…' }));
      await vi.dynamicImportSettled();
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Default' }));
    expect(onCloseRecipe).toHaveBeenCalledOnce();
  });

  it('keeps Compare off the header', () => {
    renderHeader({}, { showReference: false, toggle: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Compare reference' })).toBeNull();
  });

  it('shows the core styles recipe as Default in the workflow control', async () => {
    const onCloseRecipe = vi.fn();
    renderHeader({
      routeView: 'recipe',
      currentView: 'recipes',
      activeRecipe: 'styles',
      onCloseRecipe,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Workflow: Default' }));
      await vi.dynamicImportSettled();
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Default' }));
    expect(onCloseRecipe).toHaveBeenCalledTimes(1);
  });
});
