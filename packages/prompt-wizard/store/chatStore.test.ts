// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WizardChat, WizardChatTurn } from '../types/chat';

const mocks = vi.hoisted(() => ({
  callLibrary: vi.fn(),
  readLibrarySettings: vi.fn(),
  saveLibrarySettings: vi.fn(),
  runChatTurn: vi.fn(),
}));

vi.mock('../services/storage', () => ({
  callLibrary: mocks.callLibrary,
  readLibrarySettings: mocks.readLibrarySettings,
  saveLibrarySettings: mocks.saveLibrarySettings,
}));

vi.mock('../services/ai/analysis', () => ({
  runChatTurn: mocks.runChatTurn,
}));

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const chat = (id: string): WizardChat => ({
  id,
  workspaceId: null,
  title: id,
  createdAt: 1,
  updatedAt: 1,
  turnCount: 0,
});

const turn = (id: string, role: 'user' | 'wizard', text = id): WizardChatTurn => ({
  id,
  role,
  text,
  createdAt: 2,
});

async function loadStore() {
  vi.resetModules();
  const providers = await import('../domain/analysis/providers');
  const settings = await import('./settingsStore');
  const store = await import('./chatStore');
  const http = await import('../../../services/studio-api/http');
  providers.replaceProviderCapabilities([
    {
      id: 'chatgpt',
      label: 'ChatGPT',
      transport: 'studio-http',
      automaticAnalysis: true,
      manualTransfer: false,
      availability: 'detected',
      authentication: 'succeeded',
      image: 'supported',
      text: 'supported',
      structuredReport: 'supported',
      protocol: 'v1',
    },
  ]);
  const current = settings.useSettingsStore.getState().globalSettings;
  settings.useSettingsStore.setState({
    globalSettings: { ...current, chatProviderId: 'chatgpt' },
  });
  return { ...store, providers, StudioApiError: http.StudioApiError };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Wizard chat turn lifecycle', () => {
  it('clears the credit wait when the agent is no longer ready at confirmation', async () => {
    const store = await loadStore();
    store.useChatStore.setState({ context: { imageIds: ['image-a'] }, intent: 'ask' });
    mocks.runChatTurn.mockRejectedValueOnce(
      new store.StudioApiError('Confirm credits.', {
        status: 409,
        code: 'chatgpt_credits_confirmation_required',
        payload: {
          usage: {
            state: 'credits',
            windowPercentLeft: 0,
            creditBalance: 4,
            creditsUnlimited: false,
            resetsAt: null,
          },
        },
      }),
    );

    await expect(store.sendTurn('What is here?')).resolves.toBe('credits');
    expect(store.useChatStore.getState().pending?.usage).toMatchObject({ state: 'credits' });

    store.providers.replaceProviderCapabilities([]);
    await expect(store.sendTurn('What is here?', true)).resolves.toBe('refused');
    expect(store.useChatStore.getState().pending).toBeNull();
    expect(store.useChatStore.getState().error).toBeTruthy();
    expect(mocks.runChatTurn).toHaveBeenCalledTimes(1);
  });

  it('spends a confirmed credit turn with the snapshot that asked', async () => {
    const store = await loadStore();
    const existing = chat('chat-a');
    const appendInputs: { turns: { imageIds?: string[]; styleIds?: string[] }[] }[] = [];
    store.useChatStore.setState({
      activeChatId: existing.id,
      chats: [existing],
      context: {
        imageIds: ['image-a'],
        styles: [{ id: 'pack:style', name: 'Style' }],
      },
      intent: 'ask',
    });
    mocks.runChatTurn
      .mockRejectedValueOnce(
        new store.StudioApiError('Confirm credits.', {
          status: 409,
          code: 'chatgpt_credits_confirmation_required',
          payload: {
            usage: {
              state: 'credits',
              windowPercentLeft: 0,
              creditBalance: 4,
              creditsUnlimited: false,
              resetsAt: null,
            },
          },
        }),
      )
      .mockResolvedValueOnce({ say: 'answer', cards: [] });
    mocks.callLibrary.mockImplementation(async (operation: string, input: unknown) => {
      if (operation === 'chat.appendTurns') {
        appendInputs.push(input as { turns: { imageIds?: string[]; styleIds?: string[] }[] });
        return { chat: existing, turns: [turn('user-1', 'user'), turn('wizard-1', 'wizard')] };
      }
      throw new Error(`Unexpected library operation ${operation}`);
    });

    await expect(store.sendTurn('What is here?')).resolves.toBe('credits');
    store.applyOpenRequest({
      nonce: 1,
      context: { imageIds: ['image-b'] },
      intent: 'video',
    });

    await expect(store.sendTurn('What is here?', true)).resolves.toBe('sent');
    expect(mocks.runChatTurn).toHaveBeenCalledTimes(2);
    const confirmed = mocks.runChatTurn.mock.calls[1];
    expect(confirmed?.[0]).toBe('question');
    expect(confirmed?.[1]).toMatchObject({
      message: 'What is here?',
      format: 'natural',
      styleNames: ['Style'],
    });
    expect(confirmed?.[2]).toEqual({ catalogImageId: 'image-a' });
    expect(confirmed?.[3]).toMatchObject({ confirmCredits: true });
    expect(appendInputs[0]?.turns[0]).toMatchObject({
      imageIds: ['image-a'],
      styleIds: ['pack:style'],
    });
  });

  it('stores the reply in the chat that was active when the turn started', async () => {
    const store = await loadStore();
    const read = deferred<{ chat: WizardChat; turns: WizardChatTurn[] }>();
    const reply = deferred<{ say: string; cards: [] }>();
    const created = chat('chat-new');
    const appendInputs: { chatId: string }[] = [];
    mocks.runChatTurn.mockReturnValueOnce(reply.promise);
    mocks.callLibrary.mockImplementation(async (operation: string, input: unknown) => {
      if (operation === 'chat.read') return read.promise;
      if (operation === 'chat.create') return created;
      if (operation === 'chat.appendTurns') {
        appendInputs.push(input as { chatId: string });
        return { chat: created, turns: [turn('user-1', 'user'), turn('wizard-1', 'wizard')] };
      }
      throw new Error(`Unexpected library operation ${operation}`);
    });

    const opening = store.openChat('chat-other');
    const sending = store.sendTurn('Write one prompt');
    await vi.waitFor(() => expect(mocks.runChatTurn).toHaveBeenCalledTimes(1));
    read.resolve({ chat: chat('chat-other'), turns: [] });
    await opening;
    reply.resolve({ say: 'answer', cards: [] });

    await expect(sending).resolves.toBe('sent');
    expect(appendInputs.map((input) => input.chatId)).toEqual(['chat-new']);
    expect(store.useChatStore.getState().activeChatId).toBe('chat-new');
  });

  it('does not delete a chat while its turn is running', async () => {
    const store = await loadStore();
    const existing = chat('chat-a');
    const reply = deferred<{ say: string; cards: [] }>();
    store.useChatStore.setState({ activeChatId: existing.id, chats: [existing] });
    mocks.runChatTurn.mockReturnValueOnce(reply.promise);
    mocks.callLibrary.mockImplementation(async (operation: string) => {
      if (operation === 'chat.delete') return { deleted: true };
      if (operation === 'chat.create') return chat('chat-phantom');
      if (operation === 'chat.appendTurns') {
        return { chat: existing, turns: [turn('user-1', 'user'), turn('wizard-1', 'wizard')] };
      }
      throw new Error(`Unexpected library operation ${operation}`);
    });

    const sending = store.sendTurn('Write one prompt');
    await vi.waitFor(() => expect(mocks.runChatTurn).toHaveBeenCalledTimes(1));
    await store.deleteChat(existing.id);
    reply.resolve({ say: 'answer', cards: [] });
    await expect(sending).resolves.toBe('sent');

    const operations = mocks.callLibrary.mock.calls.map(([operation]) => operation);
    expect(operations).not.toContain('chat.delete');
    expect(operations).not.toContain('chat.create');
  });

  it('refuses a send while the active chat is being deleted', async () => {
    const store = await loadStore();
    const existing = chat('chat-a');
    const deletion = deferred<{ deleted: boolean }>();
    store.useChatStore.setState({ activeChatId: existing.id, chats: [existing] });
    mocks.runChatTurn.mockResolvedValueOnce({ say: 'answer', cards: [] });
    mocks.callLibrary.mockImplementation(async (operation: string) => {
      if (operation === 'chat.delete') return deletion.promise;
      if (operation === 'chat.appendTurns') {
        return { chat: existing, turns: [turn('user-1', 'user'), turn('wizard-1', 'wizard')] };
      }
      throw new Error(`Unexpected library operation ${operation}`);
    });

    const deleting = store.deleteChat(existing.id);
    await vi.waitFor(() =>
      expect(mocks.callLibrary.mock.calls.some(([operation]) => operation === 'chat.delete')).toBe(
        true,
      ),
    );
    await expect(store.sendTurn('Write one prompt')).resolves.toBe('refused');
    expect(mocks.runChatTurn).not.toHaveBeenCalled();

    deletion.resolve({ deleted: true });
    await deleting;
  });

  it('stores the context captured when the turn started', async () => {
    const store = await loadStore();
    const existing = chat('chat-a');
    const reply = deferred<{ say: string; cards: [] }>();
    const appendInputs: { turns: { imageIds?: string[]; styleIds?: string[] }[] }[] = [];
    store.useChatStore.setState({
      activeChatId: existing.id,
      chats: [existing],
      context: {
        imageIds: ['image-a'],
        styles: [{ id: 'pack:style', name: 'Style' }],
      },
    });
    mocks.runChatTurn.mockReturnValueOnce(reply.promise);
    mocks.callLibrary.mockImplementation(async (operation: string, input: unknown) => {
      if (operation === 'chat.appendTurns') {
        appendInputs.push(input as { turns: { imageIds?: string[]; styleIds?: string[] }[] });
        return { chat: existing, turns: [turn('user-1', 'user'), turn('wizard-1', 'wizard')] };
      }
      throw new Error(`Unexpected library operation ${operation}`);
    });

    const sending = store.sendTurn('What is here?');
    await vi.waitFor(() => expect(mocks.runChatTurn).toHaveBeenCalledTimes(1));
    store.removeContext('image', 'image-a');
    store.removeContext('style', 'pack:style');
    reply.resolve({ say: 'answer', cards: [] });
    await expect(sending).resolves.toBe('sent');

    expect(appendInputs[0]?.turns[0]).toMatchObject({
      imageIds: ['image-a'],
      styleIds: ['pack:style'],
    });
  });

  it('clears the failure mascot state when opening or starting a chat', async () => {
    const store = await loadStore();
    mocks.callLibrary.mockImplementation(async (operation: string) => {
      if (operation === 'chat.read') return { chat: chat('chat-a'), turns: [] };
      throw new Error(`Unexpected library operation ${operation}`);
    });

    store.useChatStore.setState({ lastFailed: true, lastNeedsYou: true });
    await store.openChat('chat-a');
    expect(store.useChatStore.getState()).toMatchObject({
      lastFailed: false,
      lastNeedsYou: false,
    });

    store.useChatStore.setState({ lastFailed: true, lastNeedsYou: true });
    store.newChat();
    expect(store.useChatStore.getState()).toMatchObject({
      lastFailed: false,
      lastNeedsYou: false,
    });
  });
});
