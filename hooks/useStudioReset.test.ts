import { describe, expect, it } from 'vitest';

import { performStudioReset, resetStudioUi } from './useStudioReset';

describe('performStudioReset', () => {
  it('resets runtime state, clears storage, and refreshes diagnostics in order', async () => {
    const calls: string[] = [];

    const result = await performStudioReset({
      addToast: (message, type) => calls.push(`toast:${type}:${message}`),
      resetStudioState: () => calls.push('resetStudioState'),
      refreshRuntime: async () => {
        calls.push('refreshRuntime');
      },
      clearGenerationState: () => calls.push('clearGenerationState'),
      clearUiState: () => calls.push('clearUiState'),
      requestStudioReset: async () => {
        calls.push('requestStudioReset');
      },
      clearIndexedDb: async () => {
        calls.push('clearIndexedDb');
      },
      startTransition: (callback) => {
        calls.push('startTransition');
        callback();
      },
    });

    expect(result).toBe(true);
    expect(calls).toEqual([
      'requestStudioReset',
      'clearIndexedDb',
      'clearGenerationState',
      'startTransition',
      'resetStudioState',
      'clearUiState',
      'refreshRuntime',
      'toast:success:Studio reset complete. The Studio data folder, workspace cache, and database were rebuilt.',
    ]);
  });

  it('reports failures without running the rest of the reset choreography', async () => {
    const calls: string[] = [];

    const result = await performStudioReset({
      addToast: (message, type) => calls.push(`toast:${type}:${message}`),
      resetStudioState: () => calls.push('resetStudioState'),
      refreshRuntime: async () => {
        calls.push('refreshRuntime');
      },
      clearGenerationState: () => calls.push('clearGenerationState'),
      clearUiState: () => calls.push('clearUiState'),
      requestStudioReset: async () => {
        throw new Error('backend reset failed');
      },
      clearIndexedDb: async () => {
        calls.push('clearIndexedDb');
      },
      startTransition: (callback) => {
        calls.push('startTransition');
        callback();
      },
    });

    expect(result).toBe(false);
    expect(calls).toEqual(['toast:error:backend reset failed']);
  });

  it('still clears the screen when the server reset worked but IndexedDB fails', async () => {
    const calls: string[] = [];

    const result = await performStudioReset({
      addToast: (_message, type) => calls.push(`toast:${type}`),
      resetStudioState: () => calls.push('resetStudioState'),
      refreshRuntime: async () => {
        calls.push('refreshRuntime');
      },
      clearGenerationState: () => calls.push('clearGenerationState'),
      clearUiState: () => calls.push('clearUiState'),
      requestStudioReset: async () => {},
      clearIndexedDb: async () => {
        throw new Error('idb blocked');
      },
    });

    expect(result).toBe(true);
    expect(calls).toEqual([
      'clearGenerationState',
      'resetStudioState',
      'clearUiState',
      'refreshRuntime',
      'toast:success',
    ]);
  });
});

describe('resetStudioUi', () => {
  it('clears every cross-domain UI surface owned by reset', () => {
    const calls: string[] = [];
    resetStudioUi({
      setActiveRecipe: (value) => calls.push(`recipe:${value}`),
      setToolbarInteraction: (value) => calls.push(`toolbar:${value}`),
      setKeyPopoverOpen: (value) => calls.push(`key-popover:${value}`),
      closeModal: () => calls.push('modal'),
      navigateToStudio: () => calls.push('navigation'),
      clearSelectedJob: () => calls.push('activity'),
      resetViewState: () => calls.push('view-state'),
    });

    expect(calls).toEqual([
      'recipe:null',
      'toolbar:false',
      'key-popover:false',
      'modal',
      'navigation',
      'activity',
      'view-state',
    ]);
  });
});
