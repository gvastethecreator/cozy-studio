// ADR 0020: the Wizard Chat's state in the browser. Chats and turns live in the Wizard
// library; a turn runs through `/visual/analyze` like every analysis, with the chat agent.
import { create } from 'zustand';
import { t } from '../../../lib/i18n';
import { StudioApiError } from '../../../services/studio-api/http';
import {
  AnalysisContractError,
  type AnalysisExecutionOptions,
  type ChatCard,
  type ChatPromptFormat,
  type ChatScope,
} from '../domain/analysis/contracts';
import { CHAT_MESSAGE_MAX_CHARS, CHAT_STYLE_NAMES_MAX } from '../domain/analysis/limits';
import {
  claudeTurnOptions,
  getProviderCapabilities,
  ollamaModelFor,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
  type AnalysisProviderId,
} from '../domain/analysis/providers';
import { runChatTurn } from '../services/ai/analysis';
import type { ChatHistoryTurn } from '../services/ai/analysisRequest';
import { callLibrary } from '../services/storage';
import { executeVisualAnalysis } from '../services/visualAnalysisClient';
import type {
  SavedPrompt,
  WizardChat,
  WizardChatContext,
  WizardChatIntent,
  WizardChatOpenRequest,
  WizardChatTurn,
} from '../types/chat';
import { describeAnalysisError } from './analysisError';
import { analysisProviderName } from './providerName';
import { useSettingsStore } from './settingsStore';

/** ChatGPT's usage state as the route returns it with a blocked turn. */
export interface ChatgptUsageNote {
  state: 'window' | 'credits' | 'exhausted' | 'unknown';
  windowPercentLeft: number | null;
  creditBalance: number | null;
  creditsUnlimited: boolean;
  resetsAt: number | null;
}

/** Failures only the user can clear: the mascot shows `needs-you`, not `error`. */
const NEEDS_YOU_CODES = new Set([
  'client_auth_required',
  'chatgpt_usage_exhausted',
  'chatgpt_credits_stopped',
]);

const UNKNOWN_USAGE: ChatgptUsageNote = {
  state: 'unknown',
  windowPercentLeft: null,
  creditBalance: null,
  creditsUnlimited: false,
  resetsAt: null,
};

interface PendingTurn {
  scope: ChatScope;
  text: string;
  /** Set when ChatGPT waits for the user to confirm credits for this one turn. */
  usage?: ChatgptUsageNote;
}

type Flash = 'done' | 'saved' | 'cancelled' | null;

interface ChatState {
  chats: WizardChat[];
  activeChatId: string | null;
  turns: WizardChatTurn[];
  context: WizardChatContext;
  intent: WizardChatIntent | null;
  /** The pending user turn: shown while it runs, or while ChatGPT asks to confirm credits. */
  pending: PendingTurn | null;
  running: boolean;
  /** The last turn failed; cleared by the next send. The mascot shows it. */
  lastFailed: boolean;
  /** The last failure needs the user (sign in, credits), so the mascot asks instead of erroring. */
  lastNeedsYou: boolean;
  error: string | null;
  flash: Flash;
  typing: boolean;
  lastRequestNonce: number;
  controller: AbortController | null;
}

const initial: ChatState = {
  chats: [],
  activeChatId: null,
  turns: [],
  context: {},
  intent: null,
  pending: null,
  running: false,
  lastFailed: false,
  lastNeedsYou: false,
  error: null,
  flash: null,
  typing: false,
  lastRequestNonce: 0,
  controller: null,
};

export const useChatStore = create<ChatState>(() => initial);

const set = (patch: Partial<ChatState>) => useChatStore.setState(patch);
const get = () => useChatStore.getState();

let flashTimer: ReturnType<typeof setTimeout> | undefined;
function flash(value: Flash) {
  clearTimeout(flashTimer);
  set({ flash: value });
  // One-shots last at most 1.2 s.
  flashTimer = setTimeout(() => set({ flash: null }), 1_200);
}

/** The chat's agent: the chat setting, else the default agent. Never the manual exchange. */
export function chatAgentId(): AnalysisProviderId {
  const settings = useSettingsStore.getState().globalSettings;
  const chosen = settings.chatProviderId ?? settings.analysisProviderId;
  const id = selectedAnalysisProviderId(chosen);
  return id === 'manual' ? 'claude-code' : id;
}

export function setChatAgent(id: AnalysisProviderId) {
  useSettingsStore.getState().updateGlobalSettings({ chatProviderId: id });
}

/** The scope a turn runs with: the quick chip decides; free text asks the image, or composes. */
export function scopeFor(intent: WizardChatIntent | null, hasImage: boolean): ChatScope {
  if (intent === 'variations') return 'variations';
  if (intent === 'prompts' || intent === 'video') return 'compose';
  if (intent === 'ask') return 'question';
  return hasImage ? 'question' : 'compose';
}

/** The model and effort a turn uses: the chat model rule, per agent. */
function executionFor(agentId: AnalysisProviderId, hasImage: boolean): AnalysisExecutionOptions {
  const settings = useSettingsStore.getState().globalSettings;
  const capabilities = getProviderCapabilities();
  if (!providerReadyForAnalysis(agentId, capabilities))
    throw new Error(t('promptWizard.analysis.toast.agentNotReady'));
  const execution: AnalysisExecutionOptions = {
    providerId: agentId,
    execute: executeVisualAnalysis,
  };
  if (agentId === 'claude-code') Object.assign(execution, claudeTurnOptions(settings, hasImage));
  if (agentId === 'ollama') {
    const model = ollamaModelFor(
      settings.ollamaModel,
      capabilities.find((item) => item.id === 'ollama'),
    );
    if (!model) throw new Error(t('promptWizard.analysis.toast.modelMissing'));
    execution.model = model;
  }
  return execution;
}

/** A Wizard turn as history: its words and the titles of its cards, never whole prompts. */
function historyOf(turns: WizardChatTurn[]): ChatHistoryTurn[] {
  return turns
    .filter((turn) => !turn.errorCode)
    .map((turn) => ({
      role: turn.role,
      text:
        turn.role === 'wizard' && turn.cards?.length
          ? `${turn.text} [${turn.cards.map((card) => card.title).join('; ')}]`
          : turn.text,
    }));
}

const codeOf = (error: unknown): string =>
  error instanceof StudioApiError && error.code
    ? error.code
    : error instanceof AnalysisContractError
      ? error.code
      : error instanceof DOMException && error.name === 'AbortError'
        ? 'analysis_cancelled'
        : 'analysis_failed';

/** What a Library image was made with (prompt, style names), from the Wizard's Library route. */
interface ImageSource {
  prompt: string | null;
  styleNames: string[];
}

async function readImageSource(catalogImageId: string): Promise<ImageSource | null> {
  try {
    const [source] = await callLibrary<(ImageSource | null)[]>('catalog.source', {
      catalogImageIds: [catalogImageId],
    });
    return source ?? null;
  } catch {
    // Without the stored prompt the agent still sees the image.
    return null;
  }
}

export async function loadChats(): Promise<void> {
  try {
    set({ chats: await callLibrary<WizardChat[]>('chat.list', {}), error: null });
  } catch (error) {
    set({ error: error instanceof Error ? error.message : String(error) });
  }
}

export async function openChat(chatId: string): Promise<void> {
  if (get().running) return;
  const { turns } = await callLibrary<{ chat: WizardChat; turns: WizardChatTurn[] }>('chat.read', {
    id: chatId,
  });
  set({ activeChatId: chatId, turns, pending: null, error: null });
}

export function newChat() {
  if (get().running) return;
  set({ activeChatId: null, turns: [], pending: null, error: null });
}

/** Applies an entry point's request once: its context replaces the chips. */
export function applyOpenRequest(request: (WizardChatOpenRequest & { nonce: number }) | null) {
  if (!request || request.nonce === get().lastRequestNonce) return;
  set({
    lastRequestNonce: request.nonce,
    context: {
      ...request.context,
      imageIds: request.context.imageIds?.slice(0, 8),
      styles: request.context.styles?.slice(0, CHAT_STYLE_NAMES_MAX),
    },
    intent: request.intent ?? null,
  });
}

export function setIntent(intent: WizardChatIntent | null) {
  set({ intent: get().intent === intent ? null : intent });
}

/** A chat style id: `<packId>:<presetId>` (the Library refuses `/` in ids). */
export const chatStyleId = (packId: string, presetId: string) => `${packId}:${presetId}`;

export function parseChatStyleId(id: string): { packId: string; presetId: string } | null {
  const at = id.indexOf(':');
  return at > 0 && at < id.length - 1
    ? { packId: id.slice(0, at), presetId: id.slice(at + 1) }
    : null;
}

/** Adds a picked style as a chip, up to `CHAT_STYLE_NAMES_MAX`. Its text never enters the chat. */
export function addContextStyle(style: { packId: string; presetId: string; name: string }) {
  const { context } = get();
  const id = chatStyleId(style.packId, style.presetId);
  const styles = context.styles ?? [];
  if (styles.some((item) => item.id === id) || styles.length >= CHAT_STYLE_NAMES_MAX) return;
  set({ context: { ...context, styles: [...styles, { id, name: style.name }] } });
}

export function setTyping(typing: boolean) {
  if (get().typing !== typing) set({ typing });
}

export function removeContext(kind: 'image' | 'prompt' | 'style', id?: string) {
  const { context } = get();
  if (kind === 'prompt') set({ context: { ...context, prompt: undefined } });
  if (kind === 'image')
    set({ context: { ...context, imageIds: context.imageIds?.filter((item) => item !== id) } });
  if (kind === 'style')
    set({ context: { ...context, styles: context.styles?.filter((item) => item.id !== id) } });
}

/**
 * How a send ended. `refused`: it never started (no image for the scope, no ready agent);
 * `cancelled`: the user stopped it; `credits`: ChatGPT waits for the credit confirmation. In these
 * three nothing is stored, so the words go back to the input. `failed` stores an error turn.
 */
export type SendOutcome = 'sent' | 'refused' | 'cancelled' | 'credits' | 'failed';

/**
 * Sends one turn. With `confirmCredits` it is the same turn again, after the user confirmed that
 * ChatGPT may spend credits for it.
 */
export async function sendTurn(message: string, confirmCredits = false): Promise<SendOutcome> {
  const state = get();
  const text = message.trim().slice(0, CHAT_MESSAGE_MAX_CHARS);
  if (state.running || !text) return 'refused';
  const imageId = state.context.imageIds?.[0];
  const scope = scopeFor(state.intent, Boolean(imageId));
  if (scope !== 'compose' && !imageId) {
    set({ error: t('promptWizard.chat.needsImage') });
    return 'refused';
  }
  const agentId = chatAgentId();
  let execution: AnalysisExecutionOptions;
  try {
    execution = executionFor(agentId, Boolean(imageId));
  } catch (error) {
    set({ error: error instanceof Error ? error.message : String(error) });
    return 'refused';
  }
  if (confirmCredits) execution.confirmCredits = true;
  const controller = new AbortController();
  set({
    running: true,
    pending: { scope, text },
    error: null,
    lastFailed: false,
    lastNeedsYou: false,
    controller,
  });
  try {
    const format: ChatPromptFormat = state.intent === 'video' ? 'video' : 'natural';
    // Variations start from what the image was made with, read from the Library when the chips
    // do not carry it.
    const source =
      scope === 'variations' && imageId && !state.context.prompt
        ? await readImageSource(imageId)
        : null;
    const sourcePrompt =
      scope === 'question' ? undefined : (state.context.prompt ?? source?.prompt);
    const styleNames = state.context.styles?.length
      ? state.context.styles.map((style) => style.name)
      : (source?.styleNames ?? []);
    const reply = await runChatTurn(
      scope,
      {
        message: text,
        history: historyOf(state.turns),
        format,
        ...(styleNames.length ? { styleNames: styleNames.slice(0, CHAT_STYLE_NAMES_MAX) } : {}),
        ...(sourcePrompt ? { sourcePrompt } : {}),
      },
      imageId ? { catalogImageId: imageId } : undefined,
      execution,
      controller.signal,
    );
    await storeTurns(text, scope, {
      role: 'wizard',
      text: reply.say,
      scope,
      cards: reply.cards,
      agent: { id: agentId, ...(execution.model ? { model: execution.model } : {}) },
    });
    set({ pending: null });
    flash('done');
    return 'sent';
  } catch (error) {
    const code = codeOf(error);
    if (code === 'analysis_cancelled') {
      set({ pending: null });
      flash('cancelled');
      return 'cancelled';
    }
    // ChatGPT waits for a per-turn confirmation; nothing ran and nothing is stored yet.
    if (code === 'chatgpt_credits_confirmation_required' && error instanceof StudioApiError) {
      const usage = error.payload?.usage as ChatgptUsageNote | undefined;
      set({ pending: { scope, text, usage: usage ?? UNKNOWN_USAGE } });
      return 'credits';
    }
    // The failure reads in the thread, as the Wizard's turn; the words stay with it.
    const messageText = describeAnalysisError(
      error,
      analysisProviderName(agentId, getProviderCapabilities()),
    ).message;
    set({ pending: null, lastFailed: true, lastNeedsYou: NEEDS_YOU_CODES.has(code) });
    await storeTurns(text, scope, {
      role: 'wizard',
      text: messageText.slice(0, CHAT_MESSAGE_MAX_CHARS),
      scope,
      errorCode: code,
      agent: { id: agentId },
    }).catch((storeError: unknown) =>
      set({ error: storeError instanceof Error ? storeError.message : messageText }),
    );
    return 'failed';
  } finally {
    set({ running: false, controller: null });
  }
}

/** The user declined the credit spend: the turn is dropped and its words go back to the input. */
export function declineCredits(): string {
  const text = get().pending?.text ?? '';
  set({ pending: null });
  return text;
}

export function cancelTurn() {
  get().controller?.abort();
}

async function storeTurns(
  text: string,
  scope: ChatScope,
  wizardTurn: Omit<WizardChatTurn, 'id' | 'createdAt'>,
): Promise<void> {
  const state = get();
  let chatId = state.activeChatId;
  if (!chatId) {
    const chat = await callLibrary<WizardChat>('chat.create', {
      title: text.slice(0, 60),
      workspaceId: state.context.workspaceId ?? null,
    });
    chatId = chat.id;
    set({ activeChatId: chatId, chats: [chat, ...state.chats] });
  }
  const userTurn: Omit<WizardChatTurn, 'id' | 'createdAt'> = {
    role: 'user',
    text,
    scope,
    ...(state.context.imageIds?.length ? { imageIds: state.context.imageIds } : {}),
    ...(state.context.styles?.length
      ? { styleIds: state.context.styles.map((style) => style.id) }
      : {}),
  };
  const { chat, turns } = await callLibrary<{ chat: WizardChat; turns: WizardChatTurn[] }>(
    'chat.appendTurns',
    { chatId, turns: [userTurn, wizardTurn] },
  );
  set({
    turns: [...get().turns, ...turns],
    chats: [chat, ...get().chats.filter((item) => item.id !== chat.id)],
  });
}

const savedListeners = new Set<() => void>();

/** Runs after the chat saved a prompt in this tab, so an open shelf can read it. */
export function onPromptSaved(listener: () => void): () => void {
  savedListeners.add(listener);
  return () => savedListeners.delete(listener);
}

/** Saves a prompt card to the shelf, with the chat as its source and the styles it was asked with. */
export async function savePromptCard(
  card: ChatCard,
  styleIds: readonly string[] = [],
): Promise<SavedPrompt | null> {
  const { activeChatId, context } = get();
  try {
    const [saved] = await callLibrary<SavedPrompt[]>('prompt.save', {
      prompts: [
        {
          title: card.title,
          text: card.text,
          format: card.format ?? 'natural',
          styleIds,
          workspaceId: context.workspaceId ?? null,
          source: { kind: 'chat', ...(activeChatId ? { id: activeChatId } : {}) },
        },
      ],
    });
    flash('saved');
    for (const listener of savedListeners) listener();
    return saved ?? null;
  } catch (error) {
    set({ error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export function noteCopied() {
  flash('saved');
}

export async function deleteChat(chatId: string): Promise<void> {
  await callLibrary('chat.delete', { id: chatId });
  const state = get();
  set({
    chats: state.chats.filter((chat) => chat.id !== chatId),
    ...(state.activeChatId === chatId ? { activeChatId: null, turns: [] } : {}),
  });
}
