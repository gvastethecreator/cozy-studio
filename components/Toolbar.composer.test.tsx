import {
  RecipeWorkbenchContext,
  createWorkflowPromptStore,
} from './recipes/recipeWorkbenchContextState';
/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLanguage, setLanguage } from '../lib/i18n';
import manifest from '../apps/local-server/test-fixtures/extensions/example.fixture-workflow/extension.json';
import { setExtensionRecipes } from '../lib/recipeIds';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';

/** Types into the prompt editor the way a browser does: new text, then an input event. */
function typePrompt(editor: HTMLElement, text: string) {
  editor.textContent = text;
  fireEvent.input(editor);
}

const workspaceState = vi.hoisted(() => ({ activeWorkspaceId: 'workspace-a' }));

vi.mock('../contexts/GlobalContext', () => ({
  useToastUi: () => ({ addToast: vi.fn() }),
  useWorkspaceState: () => workspaceState,
}));

vi.mock('../contexts/GenerationContext', () => ({
  useGenerationDraft: vi.fn(() => ({
    draftPersistenceError: null,
    retryDraftPersistence: vi.fn(),
    downloadDraftCopy: vi.fn(),
    referencePersistenceErrors: {},
    retryReferencePersistence: vi.fn(),
  })),
}));

// No read of a running Studio from here.
vi.mock('../hooks/useComfyServer', () => ({
  useComfyServer: () => null,
  recheckComfyServer: vi.fn(),
}));

vi.mock('../services/studio-api/wildcards', async (original) => ({
  ...(await original<typeof import('../services/studio-api/wildcards')>()),
  listWildcardIds: vi.fn(async () => ({ revision: 1, lists: [] })),
  resolveWildcardPrompt: vi.fn(async () => ({
    combinations: { count: 25, tooMany: true, limit: 16 },
    issues: [],
  })),
}));

vi.mock('../services/studio-api/catalog', () => ({
  getCatalogImageDetail: vi.fn(async (id) => ({
    id,
    publicUrl: '/library/source.png',
    filePath: 'X:/library/source.png',
    sourceExists: true,
    createdAt: '2026-10-07T00:00:00Z',
    width: 1024,
    height: 1024,
  })),
}));

import { MODELS } from '../constants';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import { resolveWildcardPrompt } from '../services/studio-api/wildcards';
import type { StudioCommandCenterProjection } from '../lib/commandCenterProjection';
import type { ImageGenerationConfig } from '../types';
import { Toolbar, type ToolbarProps } from './Toolbar';
// Load the real options module before the first popup assertion starts its DOM wait.
import './ToolbarExecutionOptions';
import { StudioGenerationDock, type StudioGenerationDockProps } from './shell/StudioGenerationDock';
import { useGenerationDraft } from '../contexts/GenerationContext';

afterEach(() => {
  cleanup();
  workspaceState.activeWorkspaceId = 'workspace-a';
});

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
  providerOptions: [
    {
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
    {
      id: 'grok',
      label: 'Grok Imagine',
      shortLabel: 'Grok',
      toolbarLabel: 'Grok',
      status: 'active',
      tone: 'success',
      tooltip: 'Ready',
      canExecute: true,
      statusDetail: 'Ready',
    },
  ],
  queue: { activeCount: 0, reviewCount: 0, isOpen: false },
};

function config(overrides: Partial<ImageGenerationConfig> = {}): ImageGenerationConfig {
  return {
    prompt: 'A lantern',
    attachments: [],
    aspectRatio: '1:1',
    batchCount: 4,
    model: MODELS.CODEX_IMAGEGEN,
    executionModel: 'gpt-5.4-codex',
    executionReasoningEffort: 'medium',
    executionSpeed: 'standard',
    ...overrides,
  };
}

function renderToolbar(overrides: Partial<ToolbarProps> = {}) {
  const props: ToolbarProps = {
    generationConfig: config(),
    updateConfig: vi.fn(),
    updateAttachment: vi.fn(),
    onGenerate: vi.fn(),
    isGenerating: false,
    generationStartTime: null,
    onFileSelect: vi.fn(),
    onFilesDrop: vi.fn(),
    onRemoveAttachment: vi.fn(),
    setPreviewRatio: vi.fn(),
    setIsInteracting: vi.fn(),
    onOpenEditor: vi.fn(),
    isKeyPopoverOpen: false,
    onOpenKeySelector: vi.fn(),
    onSelectKey: vi.fn(),
    maxAttachments: 4,
    codexModelCatalog: null,
    isLoadingCodexModelCatalog: false,
    codexModelCatalogError: null,
    activeProviderId: 'codex',
    commandCenter,
    onSelectProvider: vi.fn(),
    onOpenSettings: vi.fn(),
    layout: 'rail',
    ...overrides,
  };
  return { ...render(<Toolbar {...props} />), props };
}

function railAction(name: string) {
  const row = document.querySelector<HTMLElement>('.create-tool-action-row')!;
  return within(row).getByRole('button', { name });
}

describe('Toolbar composer chrome', () => {
  it('keeps generation available to enqueue images while showing the working mascot', () => {
    const { container, props } = renderToolbar({
      isGenerating: true,
      generationStartTime: Date.now(),
      activeProviderId: 'chatgpt',
      codexTransport: 'subscription_http',
      codexAvailableTransports: ['subscription_http'],
    });
    const button = railAction('Add to queue 4 images');
    expect(button).toHaveProperty('disabled', false);
    expect(button.querySelector('.cozy-mascot')).not.toBeNull();
    expect(container.querySelector('.create-generate-spinner')).toBeNull();
    fireEvent.click(button);
    expect(props.onGenerate).toHaveBeenCalledWith(
      'A lantern',
      {
        recipeId: null,
        codexTransport: 'subscription_http',
        imageSize: undefined,
        batchCount: 4,
        outputMimeType: 'image/png',
        codexImageModel: 'gpt-image-2.5-flare',
      },
      { preventModal: true },
    );
  });

  it('keeps one draft recovery banner in rail and dock, with a copy of the latest prompt', () => {
    const previous = vi.mocked(useGenerationDraft).getMockImplementation()!;
    const downloadDraftCopy = vi.fn();
    const retryDraftPersistence = vi.fn(async () => {});
    const draft = {
      ...useGenerationDraft(),
      draftPersistenceError: 'Draft could not be saved.',
      downloadDraftCopy,
      retryDraftPersistence,
    };
    vi.mocked(useGenerationDraft).mockImplementation(() => draft);
    try {
      const view = renderToolbar();
      typePrompt(screen.getByRole('textbox', { name: 'Prompt input' }), 'latest unsaved prompt');
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Save draft copy' }));
      expect(downloadDraftCopy).toHaveBeenCalledWith('latest unsaved prompt');
      fireEvent.click(screen.getByRole('button', { name: 'Retry saving draft' }));
      expect(retryDraftPersistence).toHaveBeenCalledOnce();
      view.rerender(<Toolbar {...view.props} layout="dock" />);
      expect(screen.getAllByRole('alert')).toHaveLength(1);
    } finally {
      vi.mocked(useGenerationDraft).mockImplementation(previous);
    }
  });

  it('counts every combination with the server and stops a batch over the limit', async () => {
    const { props } = renderToolbar({
      generationConfig: config({ prompt: 'A {red|blue} lantern', batchCount: 3 }),
      activeProviderId: 'chatgpt',
      codexTransport: 'subscription_http',
      codexAvailableTransports: ['subscription_http'],
    });
    const generate = () => document.querySelector('[data-studio-generate-button]')!;
    expect(generate().textContent).toContain('3 images');

    fireEvent.click(await screen.findByRole('combobox', { name: /Wildcard picks/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Every combination' }));
    expect(generate().textContent).not.toContain('3 images');
    await screen.findByText('Limit of 16 images');
    expect(generate()).toHaveProperty('disabled', true);
    fireEvent.click(generate());
    expect(props.onGenerate).not.toHaveBeenCalled();

    vi.mocked(resolveWildcardPrompt).mockResolvedValueOnce({
      combinations: { count: 2, tooMany: false, limit: 16 },
      issues: [{ code: 'wildcard_invalid', reason: 'Wildcard lists call each other.' }],
    } as never);
    typePrompt(document.querySelector('[data-prompt-editor]')!, 'A {red|blue} @{cycle}');
    await screen.findByText(/Wildcard lists call each other/);
    expect(generate()).toHaveProperty('disabled', true);
    vi.mocked(resolveWildcardPrompt).mockResolvedValueOnce({
      combinations: { count: 6, tooMany: false, limit: 16 },
      issues: [],
    } as never);
    typePrompt(
      document.querySelector('[data-prompt-editor]')!,
      'A {red|blue} {big|small|old} boat',
    );
    await waitFor(() => expect(generate().textContent).toContain('6 images'));
    expect(generate()).toHaveProperty('disabled', false);
  });

  it('counts only the active instruction when the prompt has no tokens', async ({
    onTestFinished,
  }) => {
    const workflow = {
      ...manifest.code.contributes.workflows[0],
      instructionFields: ['items[selected]'],
      schema: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { type: 'string' } },
          selected: { type: 'integer', default: 1 },
        },
      },
    } as CodeExtensionListWorkflow;
    setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
    onTestFinished(() => setExtensionRecipes([]));
    vi.mocked(resolveWildcardPrompt).mockResolvedValueOnce({
      combinations: { count: 4, tooMany: false, limit: 16 },
      issues: [],
    } as never);
    renderToolbar({
      activeRecipe: workflow.recipeId,
      generationConfig: config({
        recipeId: workflow.recipeId,
        prompt: 'A lamp',
        recipeParams: { items: ['@{missing}', '__color__ {sun|moon}'] },
      }),
    });
    fireEvent.click(await screen.findByRole('combobox', { name: /Wildcard picks/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Every combination' }));
    await waitFor(() =>
      expect(document.querySelector('[data-studio-generate-button]')?.textContent).toContain(
        '4 images',
      ),
    );
    expect(resolveWildcardPrompt).toHaveBeenLastCalledWith(
      expect.objectContaining({ instructions: ['__color__ {sun|moon}'] }),
    );
  });

  it('keeps prompt edits debounced and discards a pending edit when a saved prompt is loaded', () => {
    vi.useFakeTimers();
    try {
      const updateConfig = vi.fn();
      const view = renderToolbar({ updateConfig });
      const prompt = screen.getByRole('textbox', { name: 'Prompt input' });
      typePrompt(prompt, 'Pending edit');
      expect(prompt.textContent).toBe('Pending edit');
      expect(updateConfig).not.toHaveBeenCalledWith('prompt', 'Pending edit');
      view.rerender(
        <Toolbar {...view.props} generationConfig={config({ prompt: 'Saved prompt' })} />,
      );
      expect(prompt.textContent).toBe('Saved prompt');
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(updateConfig).not.toHaveBeenCalledWith('prompt', 'Pending edit');
      typePrompt(prompt, 'New edit');
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(updateConfig).toHaveBeenCalledWith('prompt', 'New edit');
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a prompt restored from outside even when it matches an earlier typed prompt', () => {
    const updateConfig = vi.fn();
    const view = renderToolbar({ updateConfig });
    const prompt = screen.getByRole('textbox', { name: 'Prompt input' });
    typePrompt(prompt, 'A lighthouse keeper');
    fireEvent.blur(prompt);
    expect(updateConfig).toHaveBeenLastCalledWith('prompt', 'A lighthouse keeper');
    const show = (text: string) =>
      view.rerender(<Toolbar {...view.props} generationConfig={config({ prompt: text })} />);
    show('A lighthouse keeper');
    show('Style prompt');
    expect(prompt.textContent).toBe('Style prompt');
    show('A lighthouse keeper');
    expect(prompt.textContent).toBe('A lighthouse keeper');
  });

  it('opens a different workflow at the start of the tool rail', () => {
    const view = renderToolbar({ interactionScope: 'recipes:character-sheet' });
    const rail = view.container.querySelector<HTMLElement>('.create-tool-scroll')!;
    rail.scrollTop = 400;
    view.rerender(<Toolbar {...view.props} interactionScope="recipes:character-lab" />);
    expect(rail.scrollTop).toBe(0);
  });

  it('projects the active workflow background before the draft has a recipe id', async ({
    onTestFinished,
  }) => {
    const workflow = {
      ...manifest.code.contributes.workflows[0],
      schema: {
        type: 'object',
        properties: { cutout: { type: 'boolean', default: true } },
        additionalProperties: false,
      },
      output: {
        backgroundRules: [{ when: { cutout: true }, background: 'transparent', ifUnset: true }],
      },
    } as CodeExtensionListWorkflow;
    setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
    onTestFinished(() => setExtensionRecipes([]));
    const updateConfig = vi.fn();
    const view = renderToolbar({
      activeRecipe: workflow.recipeId,
      activeProviderId: 'chatgpt',
      generationConfig: config({ recipeId: null }),
      updateConfig,
    });
    fireEvent.click(railAction('Provider options'));
    const toggle = await screen.findByRole('switch', { name: 'Remove background' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(updateConfig).toHaveBeenCalledWith('outputBackground', 'workflow');
    view.unmount();
    renderToolbar({
      activeRecipe: workflow.recipeId,
      activeProviderId: 'chatgpt',
      generationConfig: config({ recipeId: null, outputBackground: 'workflow' }),
    });
    fireEvent.click(railAction('Provider options'));
    expect(
      (await screen.findByRole('switch', { name: 'Remove background' })).getAttribute(
        'aria-checked',
      ),
    ).toBe('false');
  });

  it('resets Remove background and hides it when the provider has no native transparency', async () => {
    const updateConfig = vi.fn();
    renderToolbar({
      activeProviderId: 'codex',
      generationConfig: config({ outputBackground: 'transparent' }),
      updateConfig,
    });
    expect(updateConfig).toHaveBeenCalledWith('outputBackground', 'workflow');
    fireEvent.click(railAction('Provider options'));
    expect(await screen.findByRole('combobox', { name: 'Reasoning' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Remove background' })).toBeNull();
  });

  it('submits GIF explicitly and hides Output format when the generation context cannot use GIF', async () => {
    const draft = config({ batchCount: 1 });
    const view = renderToolbar({
      activeProviderId: 'openai',
      providerDefaultImageModel: 'gpt-image-2.6-flare',
      generationConfig: draft,
    });
    // Image size is still available when the model or workflow cannot make GIFs.
    const expectSizeOnly = async () => {
      const options = railAction('Provider options');
      if (options.getAttribute('aria-expanded') !== 'true') fireEvent.click(options);
      expect(await screen.findByRole('combobox', { name: 'Size' })).toBeTruthy();
      expect(screen.queryByRole('combobox', { name: 'Output format' })).toBeNull();
      fireEvent.click(options);
    };
    const openFormat = async () => {
      fireEvent.click(railAction('Provider options'));
      return screen.findByRole('combobox', { name: 'Output format' });
    };
    const chooseGif = async () => {
      const format = await openFormat();
      fireEvent.click(format);
      fireEvent.click(await screen.findByRole('option', { name: 'Animated GIF' }));
    };
    const format = await openFormat();
    expect(format.textContent).toContain('Static image');
    fireEvent.click(format);
    fireEvent.click(await screen.findByRole('option', { name: 'Animated GIF' }));
    fireEvent.click(railAction('Generate 1 animated GIF'));
    expect(view.props.onGenerate).toHaveBeenCalledWith(
      'A lantern',
      expect.objectContaining({ outputMimeType: 'image/gif' }),
      { preventModal: true },
    );

    view.rerender(
      <Toolbar
        {...view.props}
        activeProviderId="openai"
        providerDefaultImageModel="gpt-image-2.6-sunburst"
      />,
    );
    await chooseGif();
    fireEvent.click(railAction('Generate 1 animated GIF'));
    expect(view.props.onGenerate).toHaveBeenLastCalledWith(
      'A lantern',
      expect.objectContaining({ outputMimeType: 'image/gif' }),
      { preventModal: true },
    );
    view.rerender(<Toolbar {...view.props} providerDefaultImageModel="gpt-image-2" />);
    await expectSizeOnly();
    view.rerender(
      <Toolbar
        {...view.props}
        providerDefaultImageModel="gpt-image-2.6-flare"
        generationConfig={draft}
      />,
    );
    await chooseGif();
    view.rerender(
      <Toolbar
        {...view.props}
        generationConfig={{
          ...draft,
          attachments: [{ id: 'source', name: 'Source', dataUrl: '/source.png', strength: 1 }],
        }}
      />,
    );
    await expectSizeOnly();
    view.rerender(
      <Toolbar {...view.props} generationConfig={{ ...draft, outputBackground: 'transparent' }} />,
    );
    await expectSizeOnly();
    view.rerender(<Toolbar {...view.props} activeProviderId="chatgpt" generationConfig={draft} />);
    fireEvent.click(railAction('Provider options'));
    expect(await screen.findByRole('switch', { name: 'Remove background' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Output format' })).toBeNull();
    view.rerender(<Toolbar {...view.props} activeProviderId="codex" generationConfig={draft} />);
    expect(screen.queryByRole('combobox', { name: 'Output format' })).toBeNull();
    view.rerender(
      <Toolbar
        {...view.props}
        activeProviderId="openai"
        activeRecipe="remaster"
        generationConfig={draft}
      />,
    );
    await expectSizeOnly();
  });

  it('blocks click and shortcut until the workflow has its required source', ({
    onTestFinished,
  }) => {
    const workflow = {
      ...manifest.code.contributes.workflows[0],
      schema: null,
      requires: { features: ['multi_reference'] },
      composer: { sourceRequired: { en: 'Add a source image to restore.' } },
    } as CodeExtensionListWorkflow;
    setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
    onTestFinished(() => setExtensionRecipes([]));
    const onGenerate = vi.fn();
    const view = renderToolbar({
      activeRecipe: workflow.recipeId,
      activeProviderId: 'chatgpt',
      codexTransport: 'subscription_http',
      codexAvailableTransports: ['subscription_http'],
      generationConfig: config({ recipeId: workflow.recipeId }),
      onGenerate,
    });
    fireEvent.click(screen.getByRole('button', { name: /generate 4 images/i }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt input' }), {
      key: 'Enter',
      ctrlKey: true,
    });
    expect(onGenerate).not.toHaveBeenCalled();
    expect(screen.getAllByText('Add a source image to restore.').length).toBeGreaterThan(0);
    view.rerender(
      <Toolbar
        {...view.props}
        generationConfig={config({
          recipeId: workflow.recipeId,
          attachments: [
            {
              id: 'source',
              name: 'original.png',
              dataUrl: 'data:image/png;base64,aaaa',
              strength: 1,
            },
          ],
        })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /generate 4 images/i }));
    expect(onGenerate).toHaveBeenCalledOnce();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt input' }), {
      key: 'Enter',
      ctrlKey: true,
    });
    expect(onGenerate).toHaveBeenCalledTimes(2);
    // A key cannot supply a missing feature. Offer a ready provider instead.
    view.rerender(
      <Toolbar
        {...view.props}
        activeProviderId="fal"
        activeProviderReadiness={{ canExecute: false, status: 'not_configured' }}
        commandCenter={{
          ...commandCenter,
          providerOptions: [
            { ...commandCenter.provider, canExecute: false },
            { ...commandCenter.provider, id: 'google', shortLabel: 'Google' },
          ],
        }}
      />,
    );
    const reason = screen.getByText('Incompatible provider');
    expect(reason.closest('[data-tooltip]')?.getAttribute('data-tooltip')).toContain(
      'Fixture Poster does not run on fal.ai',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use Google' }));
    expect(view.props.onSelectProvider).toHaveBeenCalledWith('google');
    // A saved workflow can outlive its owner. The keyboard shortcut must stop too.
    view.rerender(
      <Toolbar
        {...view.props}
        activeRecipe="example.studio/sketch"
        generationConfig={config({ recipeId: 'example.studio/sketch' })}
      />,
    );
    expect(screen.getByText('Workflow example.studio/sketch is not available')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt input' }), {
      key: 'Enter',
      ctrlKey: true,
    });
    expect(onGenerate).toHaveBeenCalledTimes(2);
  });

  it('uses the registered workflow prompt and action, including disabled and absent actions', () => {
    const onGenerate = vi.fn();
    const onPrepare = vi.fn();
    const onPrompt = vi.fn();
    const initial = renderToolbar({
      mode: 'context-only',
      generationConfig: config({ prompt: 'Generic prompt' }),
      onGenerate,
    });
    initial.unmount();
    const promptStore = createWorkflowPromptStore();
    promptStore.publish({
      value: 'Motion only',
      label: 'Motion prompt',
      placeholder: 'Motion',
      onChange: onPrompt,
    });
    const value = {
      controls: null,
      action: null,
      overlay: null,
      sidePanel: null,
      compare: null,
      setCompare: () => {},
      promptStore,
      primaryAction: { execute: onPrepare, disabled: false },
    };
    const view = render(
      <RecipeWorkbenchContext value={value}>
        <Toolbar {...initial.props} railAction={<button onClick={onPrepare}>Prepare Run</button>} />
      </RecipeWorkbenchContext>,
    );
    const input = screen.getByRole('textbox', { name: 'Motion prompt' });
    expect(input.textContent).toBe('Motion only');
    typePrompt(input, 'New motion');
    expect(onPrompt).toHaveBeenCalledWith('New motion');
    expect(screen.getAllByRole('button', { name: 'Prepare Run' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Prepare Run' }));
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    expect(onPrepare).toHaveBeenCalledTimes(2);
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    expect(onPrepare).toHaveBeenCalledTimes(2);
    dialog.remove();
    view.rerender(
      <RecipeWorkbenchContext
        value={{ ...value, primaryAction: { execute: onPrepare, disabled: true } }}
      >
        <Toolbar {...initial.props} railAction={<button disabled>Prepare Run</button>} />
      </RecipeWorkbenchContext>,
    );
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    expect(onPrepare).toHaveBeenCalledTimes(2);
    view.rerender(
      <RecipeWorkbenchContext value={{ ...value, primaryAction: null }}>
        <Toolbar {...initial.props} />
      </RecipeWorkbenchContext>,
    );
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    expect(screen.queryByRole('button', { name: 'Prepare Run' })).toBeNull();
    expect(onPrepare).toHaveBeenCalledTimes(2);
    expect(onGenerate).not.toHaveBeenCalled();
  });

  it('shows one generate requirement next to Generate and keeps the action usable', () => {
    const onGenerate = vi.fn();
    const { container, props, unmount } = renderToolbar({
      activeProviderId: 'chatgpt',
      codexTransport: 'subscription_http',
      codexAvailableTransports: ['subscription_http'],
      generationConfig: config({ prompt: '' }),
      onGenerate,
    });
    const requirement = container.querySelector('#generation-requirement');
    expect(requirement?.textContent).toBe('Add a prompt or image');
    expect(requirement?.parentElement?.dataset.tooltip).toBe('Add a prompt or image.');
    expect(container.querySelectorAll('#generation-requirement')).toHaveLength(1);
    const generate = screen.getByRole('button', { name: /generate 4 images/i });
    expect(generate.getAttribute('aria-disabled')).toBeNull();
    expect(generate).toHaveProperty('disabled', false);
    fireEvent.click(generate);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Prompt input' }));
    expect(container.querySelector('.create-prompt-error')?.textContent).toBe(
      'Add a prompt or image.',
    );
    expect(container.querySelectorAll('#generation-requirement')).toHaveLength(1);
    typePrompt(
      screen.getByRole('textbox', { name: 'Prompt input' }),
      'A lantern with no style preset',
    );
    fireEvent.click(generate);
    expect(onGenerate).toHaveBeenCalledWith(
      'A lantern with no style preset',
      {
        recipeId: null,
        codexTransport: 'subscription_http',
        imageSize: undefined,
        batchCount: 4,
        outputMimeType: 'image/png',
        codexImageModel: 'gpt-image-2.5-flare',
      },
      { preventModal: true },
    );
    unmount();

    const language = getLanguage();
    const recipeId = 'example.fixture/board';
    const workflow: CodeExtensionListWorkflow = {
      recipeId,
      labels: { en: { title: 'Board', description: 'Example' } },
      tasks: { default: 'image_generate', supported: ['image_generate'] },
      paramsVersion: 1,
      parameters: 'schema.json',
      schema: null,
      mcp: 'generate',
    };
    try {
      setLanguage('es');
      setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
      const view = renderToolbar({
        ...props,
        activeRecipe: recipeId,
        generationConfig: config({ recipeId, prompt: '' }),
      });
      const hint = () =>
        view.container.querySelector('#generation-requirement')?.parentElement?.dataset.tooltip;
      expect(hint()).toBe('Añade un prompt o una imagen.');

      const sourceRequired = { en: 'Choose the original.', es: 'Elige el original.' };
      setExtensionRecipes([
        {
          state: 'enabled',
          workflows: [
            {
              ...workflow,
              references: { max: 1 },
              composer: { dock: 'studio', sourceFirst: true, sourceRequired },
            },
          ],
        },
      ]);
      view.rerender(<Toolbar {...view.props} generationConfig={config({ recipeId })} />);
      expect(hint()).toBe(sourceRequired.es);
      view.unmount();
    } finally {
      setExtensionRecipes([]);
      setLanguage(language);
    }
  });

  it('groups provider and Codex execution in the same Create rail row', async () => {
    const { container } = renderToolbar();
    const row = container.querySelector('.create-tool-provider-row');
    const provider = screen.getByRole('button', { name: /change provider/i });
    const execution = screen.getByRole('button', { name: /codex task execution/i });
    const generate = screen.getByRole('button', { name: /generate 4 images/i });

    expect(row?.contains(provider)).toBe(true);
    expect(row?.contains(execution)).toBe(true);
    expect(screen.queryByRole('button', { name: /generation model/i })).toBeNull();
    expect(
      provider.compareDocumentPosition(execution) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      execution.compareDocumentPosition(generate) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const actionRow = container.querySelector('.create-tool-action-row');
    expect(actionRow?.querySelector('[aria-label="Provider options"]')).toBeTruthy();
    expect(actionRow?.querySelector('[data-studio-generate-button]')).toBe(generate);
    expect(generate.getAttribute('data-studio-generate-button')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Format: 1:1, Square' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aspect ratio: 1:1' })).toBeNull();
    expect(screen.queryByText('Model')).toBeNull();
    expect(screen.getByText('5.4 Codex')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Landscape' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Toggle negative prompt' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Negative prompt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Expand prompt editor' })).toBeNull();
    expect(screen.queryByText('Drop or paste an image into the prompt.')).toBeNull();
    expect(screen.getByRole('button', { name: 'References' })).toBeTruthy();
    const output = container.querySelector('.create-output-grid');
    expect(output?.parentElement).toBe(container.querySelector('.create-tool-footer'));
    expect(output?.nextElementSibling).toBe(container.querySelector('.create-tool-execution'));
    expect(output?.nextElementSibling?.nextElementSibling).toBe(actionRow);
    expect(container.querySelector('.create-provider-options')).toBeNull();
    expect(container.querySelector('.create-footer-meta')).toBeTruthy();
    expect(container.querySelector('.create-shortcut-hint')).toBeTruthy();
    // The count stepper loads on demand; wait for it instead of relying on an earlier test.
    expect(await screen.findByRole('button', { name: 'Increase image count' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('toggles a single-row negative prompt and keeps its value', () => {
    const updateConfig = vi.fn();
    renderToolbar({ updateConfig });
    fireEvent.click(screen.getByRole('button', { name: 'Toggle negative prompt' }));
    const input = screen.getByRole('textbox', { name: 'Negative prompt' });
    expect(input.hasAttribute('data-prompt-editor')).toBe(true);
    typePrompt(input, 'Blurry');
    expect(updateConfig).toHaveBeenCalledWith('negativePrompt', 'Blurry');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle negative prompt' }));
    expect(screen.queryByRole('textbox', { name: 'Negative prompt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add refine notes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add quality notes' })).toBeNull();
  });

  it('resolves a dragged original source only while its workspace remains active', async () => {
    const updateConfig = vi.fn();
    const view = renderToolbar({ updateConfig });
    const dropEvent = {
      dataTransfer: {
        types: ['application/x-cozy-catalog-image'],
        files: [],
        getData: () => 'image-42',
      },
    };
    fireEvent.drop(view.container.querySelector('[data-composer-input]')!, dropEvent);
    await waitFor(() =>
      expect(updateConfig).toHaveBeenCalledWith('attachments', [
        expect.objectContaining({
          localPath: 'X:/library/source.png',
          sourceUrl: expect.stringContaining('/library/source.png'),
        }),
      ]),
    );

    updateConfig.mockClear();
    const resolveEntry = vi.mocked(getCatalogImageDetail).getMockImplementation()!;
    let resolveDrop!: () => void;
    const pendingDrop = new Promise<void>((resolve) => {
      resolveDrop = resolve;
    });
    vi.mocked(getCatalogImageDetail).mockImplementationOnce(async (id) => {
      await pendingDrop;
      return resolveEntry(id);
    });
    fireEvent.drop(view.container.querySelector('[data-composer-input]')!, dropEvent);
    workspaceState.activeWorkspaceId = 'workspace-b';
    view.rerender(
      <Toolbar
        {...view.props}
        generationConfig={config({
          attachments: [
            { id: 'workspace-b-source', name: 'other.png', dataUrl: '/other.png', strength: 1 },
          ],
        })}
      />,
    );
    await act(async () => {
      resolveDrop();
      await pendingDrop;
    });
    expect(updateConfig).not.toHaveBeenCalled();
  });

  it('can remove a reference thumbnail from the Create rail', async () => {
    const onRemoveAttachment = vi.fn();
    renderToolbar({
      onRemoveAttachment,
      generationConfig: config({
        attachments: [
          {
            id: 'ref-1',
            name: 'hero.png',
            dataUrl: 'data:image/png;base64,aaaa',
            strength: 1,
          },
        ],
      }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Remove hero.png' }));
    expect(onRemoveAttachment).toHaveBeenCalledWith('ref-1');
  });

  it('hides Grok batch stepper and prompt tools while normalizing saved batchCount on rail', () => {
    const updateConfig = vi.fn();
    const view = renderToolbar({
      activeProviderId: 'grok',
      activeProviderReadiness: { canExecute: true },
      generationConfig: config({ batchCount: 4 }),
      updateConfig,
    });

    expect(screen.queryByRole('button', { name: 'Increase image count' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Decrease image count' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Toggle negative prompt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Provider options' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Analyze references' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add refine notes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add quality notes' })).toBeNull();
    view.unmount();
    const draft: ReturnType<typeof useGenerationDraft> = {
      generationConfig: config({ batchCount: 4 }),
      setGenerationConfig: vi.fn(),
      setRecipeDraft: vi.fn(),
      isDraftReady: true,
      draftScopeKey: 'workspace-a:studio',
      draftPersistenceError: null,
      retryDraftPersistence: vi.fn(),
      downloadDraftCopy: vi.fn(),
      referencePersistenceErrors: {},
      retryReferencePersistence: vi.fn(),
      updateGenerationConfig: updateConfig,
      updateAttachment: vi.fn(),
      handleFileSelect: vi.fn(),
      handlePastedFiles: vi.fn(),
      handleRemoveAttachment: vi.fn(),
      handleAddToContext: vi.fn(),
      handleUseAsSource: vi.fn(),
      maxAttachments: 4,
      codexModelCatalog: null,
      isLoadingCodexModelCatalog: false,
      codexModelCatalogError: null,
    };
    vi.mocked(useGenerationDraft).mockReturnValue(draft);
    const dockProps: StudioGenerationDockProps = {
      isModalOpen: false,
      isUiChromeSuppressed: false,
      currentView: 'recipes',
      activeRecipe: null,
      isDragging: false,
      layout: 'rail',
      toolbarArgs: {
        actions: { onGenerate: vi.fn(), isGenerating: false, generationStartTime: null },
        ui: {
          setPreviewRatio: vi.fn(),
          setIsInteracting: vi.fn(),
          isKeyPopoverOpen: false,
          setIsKeyPopoverOpen: vi.fn(),
        },
        editor: { openEditor: vi.fn(), openEditorRoute: vi.fn() },
        sync: { verifyCodexSession: vi.fn() },
        provider: { activeProviderId: 'grok', activeProviderReadiness: { canExecute: true } },
      },
    };
    const connected = render(<StudioGenerationDock {...dockProps} />);
    expect(updateConfig).toHaveBeenCalledWith('batchCount', 1);
    updateConfig.mockClear();
    // A provider change from any settings surface reaches the same draft owner.
    draft.generationConfig = config({ batchCount: 8 });
    const falProps = {
      ...dockProps,
      toolbarArgs: { ...dockProps.toolbarArgs, provider: { activeProviderId: 'fal' as const } },
    };
    connected.rerender(<StudioGenerationDock {...falProps} />);
    expect(updateConfig).toHaveBeenCalledWith('batchCount', 4);
    updateConfig.mockClear();
    // An externally restored draft is normalized even if the provider stays the same.
    draft.generationConfig = config({ batchCount: 9 });
    connected.rerender(<StudioGenerationDock {...falProps} railTools={<span />} />);
    expect(updateConfig).toHaveBeenCalledWith('batchCount', 4);
  });

  it('hides unreliable size controls while keeping ChatGPT model selection', async () => {
    const updateConfig = vi.fn();
    const view = renderToolbar({
      activeProviderId: 'chatgpt',
      providerDefaultImageModel: 'gpt-image-2.6-sunburst',
      codexTransport: 'subscription_http',
      codexAvailableTransports: ['codex_app_server', 'subscription_http'],
      generationConfig: config({
        aspectRatio: '16:9',
        imageSize: '1K',
        executionModel: 'gpt-5.5',
        executionReasoningEffort: 'provider_default',
        executionSpeed: 'standard',
        codexTransport: 'subscription_http',
      }),
      updateConfig,
    });

    expect(screen.queryByRole('button', { name: /Image size:/ })).toBeNull();
    expect(updateConfig).not.toHaveBeenCalled();
    const imageModelChip = () => screen.getByRole('button', { name: /chatgpt task execution/i });
    expect(imageModelChip().querySelector('.create-engine-name')?.textContent).toBe('2.6 Sunburst');

    fireEvent.click(screen.getByRole('button', { name: /chatgpt task execution/i }));
    expect(await screen.findByRole('heading', { name: 'Image model' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Connection' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Text model' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'GPT Image 2.6 Flare' }));
    expect(updateConfig).toHaveBeenCalledWith('codexImageModel', 'gpt-image-2.6-flare');
    view.rerender(
      <Toolbar
        {...view.props}
        generationConfig={config({ codexImageModel: 'gpt-image-2.6-flare' })}
      />,
    );
    expect(imageModelChip().querySelector('.create-engine-name')?.textContent).toBe('2.6 Flare');
    fireEvent.click(screen.getByRole('button', { name: 'Account default' }));
    expect(updateConfig).toHaveBeenCalledWith('codexImageModel', undefined);
    view.rerender(
      <Toolbar {...view.props} generationConfig={config({ codexImageModel: undefined })} />,
    );
    expect(screen.queryByRole('button', { name: 'Reasoning: Managed' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'ChatGPT image size' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Output size' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close generation settings' }));
    expect(screen.queryByRole('dialog', { name: 'Image generation settings' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Generate 4 images' }));
    expect(view.props.onGenerate).toHaveBeenCalledWith(
      'A lantern',
      expect.objectContaining({ codexImageModel: 'gpt-image-2.6-sunburst' }),
      { preventModal: true },
    );
  });

  it('keeps a saved ChatGPT size and sends 1K to other providers', () => {
    const updateConfig = vi.fn();
    const onGenerate = vi.fn();
    renderToolbar({
      activeProviderId: 'grok',
      activeProviderReadiness: { canExecute: true },
      generationConfig: config({ imageSize: '4K', batchCount: 1 }),
      updateConfig,
      onGenerate,
    });
    fireEvent.click(screen.getByRole('button', { name: /generate 1 image/i }));
    expect(updateConfig).not.toHaveBeenCalledWith('imageSize', expect.anything());
    expect(onGenerate).toHaveBeenCalledWith(
      'A lantern',
      expect.objectContaining({ imageSize: '1K' }),
      { preventModal: true },
    );
  });

  it('shows Nano Banana 3 native options in Provider options only for the selected Google model', async () => {
    const updateConfig = vi.fn();
    const view = renderToolbar({
      activeProviderId: 'google',
      activeProviderReadiness: { canExecute: true },
      generationConfig: config({ googleImageModel: 'gemini-nano-banana-2.1', imageSize: '1K' }),
      updateConfig,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Provider options' }));
    expect(await screen.findByRole('combobox', { name: 'Google image size: 1K' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Nano Banana 3 operation' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Remove background' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close provider options' }));
    fireEvent.click(screen.getByRole('button', { name: /google task execution/i }));
    const nanoBanana3 = await screen.findByRole('button', { name: 'Nano Banana 3' });
    expect(screen.queryByRole('heading', { name: 'Nano Banana 3 operation' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Output size' })).toBeNull();
    fireEvent.click(nanoBanana3);
    expect(updateConfig).toHaveBeenCalledWith('googleImageModel', 'gemini-nano-banana-3');
    view.rerender(
      <Toolbar
        {...view.props}
        generationConfig={config({ googleImageModel: 'gemini-nano-banana-3', imageSize: '1K' })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Provider options' }));
    expect(await screen.findByRole('group', { name: 'Nano Banana 3 operation' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Thinking level' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Remove background' })).toBeTruthy();
    fireEvent.click(screen.getByRole('combobox', { name: 'Google image size: 1K' }));
    fireEvent.click(await screen.findByRole('option', { name: '8K' }));
    expect(updateConfig).toHaveBeenCalledWith('imageSize', '8K');
    fireEvent.click(screen.getByRole('button', { name: 'Upscale' }));
    expect(updateConfig).toHaveBeenCalledWith('googleImageOptions', { operation: 'upscale' });
  });

  it('hides ChatGPT size choices on Codex app-server and surfaces Codex tuning controls inside Provider options', async () => {
    renderToolbar({
      activeProviderId: 'codex',
      codexTransport: 'codex_app_server',
      codexAvailableTransports: ['codex_app_server', 'subscription_http'],
    });
    expect(screen.queryByRole('button', { name: 'Image size: 1K' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Reasoning' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Provider options' }));
    expect(await screen.findByRole('combobox', { name: 'Reasoning' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Speed' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close provider options' }));
    fireEvent.click(screen.getByRole('button', { name: /codex task execution/i }));
    expect(await screen.findByRole('heading', { name: 'Codex model' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Reasoning' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Speed' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Image model' })).toBeNull();
  });
});
