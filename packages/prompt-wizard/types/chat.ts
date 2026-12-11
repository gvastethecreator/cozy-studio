// ADR 0020: Wizard Chat and Saved Prompt, as the library stores them and the browser reads them.
import type { ChatCard, ChatScope } from '../domain/analysis/contracts';

/** A chat inside a project; `workspaceId` null is the panel's chat outside any project. */
export interface WizardChat {
  id: string;
  workspaceId: string | null;
  title: string;
  createdAt: number;
  updatedAt: number;
  turnCount: number;
}

/** One turn. The user's turn holds the words; the Wizard's turn holds the reply and the agent. */
export interface WizardChatTurn {
  id: string;
  role: 'user' | 'wizard';
  text: string;
  createdAt: number;
  scope?: ChatScope;
  /** Catalog image ids the turn was about (context chips), at most 8. */
  imageIds?: string[];
  /** Style ids the turn used (Create's styles or the chips). */
  styleIds?: string[];
  cards?: ChatCard[];
  /** The agent and model that answered, for the footer ("Claude Code · haiku"). */
  agent?: { id: string; model?: string; spend?: 'window' | 'credits' };
  /** A failed or blocked Wizard turn keeps its route code; it has no cards. */
  errorCode?: string;
}

/** What is on screen when the chat opens; each item shows as a removable chip. */
export interface WizardChatContext {
  /** Catalog image ids: the Library selection or the open image, at most 8. */
  imageIds?: string[];
  /** Create's prompt, or the stored prompt of the image a variation starts from. */
  prompt?: string;
  /** Applied styles: ids for Use in Create, names for the instruction. */
  styles?: { id: string; name: string }[];
  /** The Wizard project a chat opened from the Wizard page belongs to. */
  workspaceId?: string | null;
}

/** The quick chip an entry point starts with; it only fills the request. */
export type WizardChatIntent = 'ask' | 'prompts' | 'variations' | 'video';

export interface WizardChatOpenRequest {
  context: WizardChatContext;
  intent?: WizardChatIntent;
}

export const SAVED_PROMPT_SOURCES = ['chat', 'library', 'session', 'workflow', 'manual'] as const;
export type SavedPromptSourceKind = (typeof SAVED_PROMPT_SOURCES)[number];

/** A prompt on the shelf. Text keeps wildcard tokens as written. */
export interface SavedPrompt {
  id: string;
  workspaceId: string | null;
  title: string;
  text: string;
  /** `natural`, `midjourney`, `video` or a Wizard `PromptFormat` value from older archives. */
  format: string;
  styleIds: string[];
  tags: string[];
  isFavorite: boolean;
  /** Where it came from: a chat id, a Library image id, a session id or `workflow:<recipeId>`. */
  source: { kind: SavedPromptSourceKind; id?: string };
  createdAt: number;
  lastUsedAt: number | null;
}
