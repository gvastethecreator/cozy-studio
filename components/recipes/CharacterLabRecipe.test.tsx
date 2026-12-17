/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GENERATION_CONFIG } from '../../constants';
import {
  activateCharacterLabView,
  getCharacterLabView,
  updateCharacterLabView,
} from '../../lib/characterLabDraft';
import { CharacterLabRecipe } from './CharacterLabRecipe';
import { RecipeWorkbenchContext, createWorkflowPromptStore } from './recipeWorkbenchContextState';

const draft = { setGenerationConfig: vi.fn() };
const session = { workspaceId: 'character-test', setConfig: draft.setGenerationConfig };

afterEach(cleanup);

describe('CharacterLabRecipe', () => {
  it('registers each alias instructions without overwriting another mode', () => {
    const promptStore = createWorkflowPromptStore();
    const config = updateCharacterLabView(
      activateCharacterLabView(DEFAULT_GENERATION_CONFIG, 'poses'),
      'poses',
      { prompt: 'Pose instructions' },
    );
    const context = {
      controls: null,
      action: null,
      overlay: null,
      sidePanel: null,
      compare: null,
      setCompare: () => {},
      promptStore,
    };
    const props = {
      ...session,
      config,
      updateConfig: vi.fn(),
      onGenerate: vi.fn(),
      isGenerating: false,
    };
    const view = render(
      <RecipeWorkbenchContext value={context}>
        <CharacterLabRecipe {...props} recipeAliasId="character-poses" />
      </RecipeWorkbenchContext>,
    );
    expect(screen.queryByRole('textbox', { name: 'Additional instructions' })).toBeNull();
    const posePrompt = promptStore.get()!;
    expect(posePrompt.value).toBe('Pose instructions');
    posePrompt.onChange('Revised pose');
    const changed = draft.setGenerationConfig.mock.calls.at(-1)![0](config);
    expect(getCharacterLabView(changed, 'poses').view.prompt).toBe('Revised pose');
    expect(changed.prompt).toBe('Revised pose');
    view.rerender(
      <RecipeWorkbenchContext value={context}>
        <CharacterLabRecipe {...props} config={changed} recipeAliasId="character-scenes" />
      </RecipeWorkbenchContext>,
    );
    const scenePrompt = promptStore.get()!;
    expect(scenePrompt.value).not.toBe('Revised pose');
    scenePrompt.onChange('Scene instructions');
    const sceneChanged = draft.setGenerationConfig.mock.calls.at(-1)![0](changed);
    expect(getCharacterLabView(sceneChanged, 'scenes').view.prompt).toBe('Scene instructions');
    expect(getCharacterLabView(sceneChanged, 'poses').view.prompt).toBe('Revised pose');
    view.unmount();
    expect(promptStore.get()).toBeNull();
  });
  it('explains unavailable actions before interaction and restores generation for an image action', () => {
    const onGenerate = vi.fn();
    const props = { ...session, updateConfig: vi.fn(), onGenerate, isGenerating: false };
    const { rerender } = render(
      <CharacterLabRecipe
        {...props}
        config={activateCharacterLabView(DEFAULT_GENERATION_CONFIG, 'motion')}
      />,
    );

    const unavailable = document.querySelector(
      '[data-character-lab-generate-button]',
    ) as HTMLButtonElement;
    expect(unavailable.disabled).toBe(true);
    expect(
      screen.getByText(
        'Video generation is not yet available. Choose an image action to generate.',
      ),
    ).toBeTruthy();
    fireEvent.click(unavailable);
    expect(onGenerate).not.toHaveBeenCalled();

    rerender(
      <CharacterLabRecipe
        {...props}
        config={activateCharacterLabView(DEFAULT_GENERATION_CONFIG, 'profile')}
      />,
    );
    expect(
      (document.querySelector('[data-character-lab-generate-button]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      screen.getByText(
        'Character analysis is not yet available. Choose an image action to generate.',
      ),
    ).toBeTruthy();

    rerender(
      <CharacterLabRecipe
        {...props}
        config={activateCharacterLabView(DEFAULT_GENERATION_CONFIG, 'poses')}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Generate Front View/ }));
    expect(onGenerate).toHaveBeenCalledOnce();

    const effects = activateCharacterLabView(DEFAULT_GENERATION_CONFIG, 'effects');
    rerender(<CharacterLabRecipe {...props} config={effects} />);
    expect(
      (screen.getByRole('button', { name: /^Generate Zoom Out/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText('Needs source', { selector: '.workflow-run-text' })).toBeTruthy();
    rerender(
      <CharacterLabRecipe
        {...props}
        config={{
          ...effects,
          attachments: [
            { id: 'source', name: 'a.png', dataUrl: 'data:image/png;base64,a', strength: 0.5 },
          ],
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Generate Zoom Out/ }));
    expect(onGenerate).toHaveBeenCalledTimes(2);
  });

  it('blocks Generate with the provider hint and badges run readiness', () => {
    const onGenerate = vi.fn();
    const block = 'Sign in to ChatGPT in Settings → Providers to generate.';
    const context = {
      controls: null,
      action: null,
      overlay: null,
      sidePanel: null,
      compare: null,
      setCompare: () => {},
      promptStore: createWorkflowPromptStore(),
      generateBlock: block,
    };
    const props = { ...session, updateConfig: vi.fn(), onGenerate, isGenerating: false };
    const { rerender } = render(
      <RecipeWorkbenchContext value={context}>
        <CharacterLabRecipe
          {...props}
          config={activateCharacterLabView(DEFAULT_GENERATION_CONFIG, 'poses')}
        />
      </RecipeWorkbenchContext>,
    );
    const button = screen.getByRole('button', { name: /^Generate Front View/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(block)).toBeTruthy();
    expect(screen.getByText('Not ready', { selector: 'span' })).toBeTruthy();
    fireEvent.click(button);
    expect(onGenerate).not.toHaveBeenCalled();

    rerender(
      <RecipeWorkbenchContext value={context}>
        <CharacterLabRecipe
          {...props}
          config={activateCharacterLabView(DEFAULT_GENERATION_CONFIG, 'effects')}
        />
      </RecipeWorkbenchContext>,
    );
    // The badge and the line under the button.
    expect(screen.getAllByText('Needs source', { selector: 'span' })).toHaveLength(2);
    expect(screen.queryByText('Ready', { selector: 'span' })).toBeNull();
  });

  it('queues one single-output job per action in a category batch', () => {
    const onGenerate = vi.fn();
    render(
      <RecipeWorkbenchContext
        value={{
          controls: null,
          action: null,
          overlay: null,
          sidePanel: document.body,
          compare: null,
          setCompare: () => {},
          promptStore: createWorkflowPromptStore(),
        }}
      >
        <CharacterLabRecipe
          {...session}
          updateConfig={vi.fn()}
          onGenerate={onGenerate}
          isGenerating={false}
          config={activateCharacterLabView(DEFAULT_GENERATION_CONFIG, 'poses')}
        />
      </RecipeWorkbenchContext>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Choose action' }));
    fireEvent.click(screen.getAllByRole('button', { name: /Batch/ })[0]!);
    const runs = onGenerate.mock.calls.map(([prompt, overrides]) => ({ prompt, overrides }));
    expect(runs.map(({ overrides }) => overrides.recipeParams.actionId)).toEqual([
      'poses:front',
      'poses:back',
      'poses:left',
      'poses:right',
      'poses:three_quarter',
    ]);
    for (const { prompt, overrides } of runs) {
      expect(overrides.batchCount).toBe(1);
      // Each job leads with its own action instruction.
      const [lead] = prompt.split('\n');
      expect(lead).toContain(overrides.recipeParams.actionPrompt.replace(/\.$/, ''));
      expect(prompt).not.toContain('Batch request');
    }
  });
});
