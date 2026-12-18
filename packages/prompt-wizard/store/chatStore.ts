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

/** What one running turn uses. Later chip edits or chat reads never rewrite it. */
interface TurnSnapshot {
  scope: ChatScope;
  text: string;
  context: WizardChatContext;
  turns: WizardChatTurn[];
  activeChatId: string | null;
  intent: WizardChatIntent | null;
}

type ChatTurnState =
  | { kind: 'idle' }
  | { kind: 'running'; snapshot: TurnSnapshot; controller: AbortController }
  | { kind: 'awaiting_credits'; snapshot: TurnSnapshot; usage: ChatgptUsageNote };

type Flash = 'done' | 'saved' | 'cancelled' | null;

interface ChatState {
  chats: WizardChat[];
  activeChatId: string | null;
  turns: WizardChatTurn[];
  context: WizardChatContext;
  intent: WizardChatIntent | null;
  /** The one owner of the turn phase. `pending`, `running` and `controller` are its projections. */
  turn: ChatTurnState;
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
  turn: { kind: 'idle' },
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

function turnProjection(turn: ChatTurnState) {
  if (turn.kind === 'running') {
    return {
      turn,
      pending: { scope: turn.snapshot.scope, text: turn.snapshot.text },
      running: true,
      controller: turn.controller,
    };
  }
  if (turn.kind === 'awaiting_credits') {
    return {
      turn,
      pending: { scope: turn.snapshot.scope, text: turn.snapshot.text, usage: turn.usage },
      running: false,
      controller: null,
    };
  }
  return { turn, pending: null, running: false, controller: null };
}

/** The only writer of the turn phase; the thread and composer read its projections. */
function transitionTurn(turn: ChatTurnState, patch: Partial<ChatState> = {}) {
  set({ ...patch, ...turnProjection(turn) });
}

function snapshotContext(context: WizardChatContext): WizardChatContext {
  return {
    ...context,
    ...(context.imageIds ? { imageIds: [...context.imageIds] } : {}),
    ...(context.styles ? { styles: context.styles.map((style) => ({ ...style })) } : {}),
  };
}

let chatLoadSeq = 0;
const deletingChatIds = new Set<string>();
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

export async function openChat(chatId: string): Promise<boolean> {
  if (get().turn.kind !== 'idle') return false;
  const loadSeq = ++chatLoadSeq;
  const { turns } = await callLibrary<{ chat: WizardChat; turns: WizardChatTurn[] }>('chat.read', {
    id: chatId,
  });
  // A turn that started meanwhile wins: this read must not move its reply to another chat.
  if (loadSeq !== chatLoadSeq || get().turn.kind !== 'idle') return false;
  set({
    activeChatId: chatId,
    turns,
    error: null,
    lastFailed: false,
    lastNeedsYou: false,
  });
  return true;
}

export function newChat(): boolean {
  if (get().turn.kind !== 'idle') return false;
  chatLoadSeq += 1;
  set({
    activeChatId: null,
    turns: [],
    error: null,
    lastFailed: false,
    lastNeedsYou: false,
  });
  return true;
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
  if (!text) return 'refused';
  const awaiting = state.turn.kind === 'awaiting_credits' ? state.turn : null;
  const confirming = confirmCredits && awaiting?.snapshot.text === text;
  if (confirmCredits && !confirming) return 'refused';
  if (!confirming && state.turn.kind !== 'idle') return 'refused';
  if (!confirming && state.activeChatId && deletingChatIds.has(state.activeChatId))
    return 'refused';
  const refuse = (errorText: string): SendOutcome => {
    // A refused confirmation ends the credit wait: the card closes, the error shows and the
    // composer hands the words back.
    if (confirming) transitionTurn({ kind: 'idle' });
    set({ error: errorText });
    return 'refused';
  };
  const baseContext = confirming && awaiting ? awaiting.snapshot.context : state.context;
  const imageId = baseContext.imageIds?.[0];
  const requestedScope =
    confirming && awaiting ? awaiting.snapshot.scope : scopeFor(state.intent, Boolean(imageId));
  if (!confirming && requestedScope !== 'compose' && !imageId)
    return refuse(t('promptWizard.chat.needsImage'));
  const agentId = chatAgentId();
  let execution: AnalysisExecutionOptions;
  try {
    execution = executionFor(agentId, Boolean(imageId));
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error));
  }
  if (confirmCredits) execution.confirmCredits = true;
  const snapshot: TurnSnapshot =
    confirming && awaiting
      ? {
          ...awaiting.snapshot,
          context: snapshotContext(awaiting.snapshot.context),
          turns: [...awaiting.snapshot.turns],
        }
      : {
          scope: requestedScope,
          text,
          context: snapshotContext(state.context),
          turns: [...state.turns],
          activeChatId: state.activeChatId,
          intent: state.intent,
        };
  const controller = new AbortController();
  const runningTurn: ChatTurnState = { kind: 'running', snapshot, controller };
  // Invalidate a chat read that started before this turn; it must not replace the turn's target.
  chatLoadSeq += 1;
  transitionTurn(runningTurn, { error: null, lastFailed: false, lastNeedsYou: false });
  try {
    const format: ChatPromptFormat = snapshot.intent === 'video' ? 'video' : 'natural';
    // Variations start from what the image was made with, read from the Library when the chips
    // do not carry it.
    const source =
      snapshot.scope === 'variations' && imageId && !snapshot.context.prompt
        ? await readImageSource(imageId)
        : null;
    const sourcePrompt =
      snapshot.scope === 'question' ? undefined : (snapshot.context.prompt ?? source?.prompt);
    const styleNames = snapshot.context.styles?.length
      ? snapshot.context.styles.map((style) => style.name)
      : (source?.styleNames ?? []);
    const reply = await runChatTurn(
      snapshot.scope,
      {
        message: snapshot.text,
        history: historyOf(snapshot.turns),
        format,
        ...(styleNames.length ? { styleNames: styleNames.slice(0, CHAT_STYLE_NAMES_MAX) } : {}),
        ...(sourcePrompt ? { sourcePrompt } : {}),
      },
      imageId ? { catalogImageId: imageId } : undefined,
      execution,
      controller.signal,
    );
    await storeTurns(snapshot, {
      role: 'wizard',
      text: reply.say,
      scope: snapshot.scope,
      cards: reply.cards,
      agent: { id: agentId, ...(execution.model ? { model: execution.model } : {}) },
    });
    flash('done');
    return 'sent';
  } catch (error) {
    const code = codeOf(error);
    if (code === 'analysis_cancelled') {
      flash('cancelled');
      return 'cancelled';
    }
    // ChatGPT waits for a per-turn confirmation; nothing ran and nothing is stored yet.
    if (code === 'chatgpt_credits_confirmation_required' && error instanceof StudioApiError) {
      const usage = error.payload?.usage as ChatgptUsageNote | undefined;
      if (get().turn === runningTurn) {
        transitionTurn({ kind: 'awaiting_credits', snapshot, usage: usage ?? UNKNOWN_USAGE });
      }
      return 'credits';
    }
    // The failure reads in the thread, as the Wizard's turn; the words stay with it.
    const messageText = describeAnalysisError(
      error,
      analysisProviderName(agentId, getProviderCapabilities()),
    ).message;
    set({ lastFailed: true, lastNeedsYou: NEEDS_YOU_CODES.has(code) });
    await storeTurns(snapshot, {
      role: 'wizard',
      text: messageText.slice(0, CHAT_MESSAGE_MAX_CHARS),
      scope: snapshot.scope,
      errorCode: code,
      agent: { id: agentId },
    }).catch((storeError: unknown) =>
      set({ error: storeError instanceof Error ? storeError.message : messageText }),
    );
    return 'failed';
  } finally {
    if (get().turn === runningTurn) transitionTurn({ kind: 'idle' });
  }
}

/** The user declined the credit spend: the turn is dropped and its words go back to the input. */
export function declineCredits(): string {
  const turn = get().turn;
  if (turn.kind !== 'awaiting_credits') return '';
  transitionTurn({ kind: 'idle' });
  return turn.snapshot.text;
}

export function cancelTurn() {
  const turn = get().turn;
  if (turn.kind === 'running') turn.controller.abort();
}

async function storeTurns(
  snapshot: TurnSnapshot,
  wizardTurn: Omit<WizardChatTurn, 'id' | 'createdAt'>,
): Promise<void> {
  let chatId = snapshot.activeChatId;
  if (!chatId) {
    const chat = await callLibrary<WizardChat>('chat.create', {
      title: snapshot.text.slice(0, 60),
      workspaceId: snapshot.context.workspaceId ?? null,
    });
    chatId = chat.id;
    set({ activeChatId: chatId, chats: [chat, ...get().chats] });
  }
  const userTurn: Omit<WizardChatTurn, 'id' | 'createdAt'> = {
    role: 'user',
    text: snapshot.text,
    scope: snapshot.scope,
    ...(snapshot.context.imageIds?.length ? { imageIds: snapshot.context.imageIds } : {}),
    ...(snapshot.context.styles?.length
      ? { styleIds: snapshot.context.styles.map((style) => style.id) }
      : {}),
  };
  const { chat, turns } = await callLibrary<{ chat: WizardChat; turns: WizardChatTurn[] }>(
    'chat.appendTurns',
    { chatId, turns: [userTurn, wizardTurn] },
  );
  const current = get();
  set({
    ...(current.activeChatId === chatId ? { turns: [...current.turns, ...turns] } : {}),
    chats: [chat, ...current.chats.filter((item) => item.id !== chat.id)],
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
  // A chat with a live turn owns that turn until the reply or failure is stored.
  if (get().turn.kind !== 'idle' || deletingChatIds.has(chatId)) return;
  deletingChatIds.add(chatId);
  try {
    await callLibrary('chat.delete', { id: chatId });
  } finally {
    deletingChatIds.delete(chatId);
  }
  const state = get();
  set({
    chats: state.chats.filter((chat) => chat.id !== chatId),
    ...(state.activeChatId === chatId ? { activeChatId: null, turns: [] } : {}),
  });
}
