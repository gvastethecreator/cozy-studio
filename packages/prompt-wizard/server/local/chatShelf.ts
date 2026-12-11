// ADR 0020: chats, their turns and the saved prompts shelf, in the Wizard library (schema 5).
// The library owns the transaction and the revision; this file owns the rows and their checks.
import type { Database } from 'bun:sqlite';
import { CHAT_PROMPT_FORMATS, isChatScope, type ChatCard } from '../../domain/analysis/contracts';
import {
  CHAT_MESSAGE_MAX_CHARS,
  MAX_CHAT_CARD_CHARS,
  MAX_CHAT_CARDS,
  MAX_CHAT_TITLE_CHARS,
  MAX_CHAT_TURNS_STORED,
  MAX_PROMPT_TAGS,
  MAX_SAVED_PROMPT_CHARS,
  MAX_SAVED_PROMPTS_PER_WRITE,
} from '../../domain/analysis/limits';
import {
  SAVED_PROMPT_SOURCES,
  type SavedPrompt,
  type SavedPromptSourceKind,
  type WizardChat,
  type WizardChatTurn,
} from '../../types/chat';
import { LibraryError } from './errors';

export const CHAT_SCHEMA = `
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  updated_at INTEGER NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chats_by_update ON chats (updated_at);
CREATE TABLE IF NOT EXISTS chat_turns (
  chat_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (chat_id, position)
);
CREATE TABLE IF NOT EXISTS saved_prompts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  created_at INTEGER NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS saved_prompts_by_date ON saved_prompts (created_at);`;

type JsonRecord = Record<string, unknown>;
type Transaction = (work: () => boolean | void) => void;

const ID = /^[^\p{Cc}\\/]{1,200}$/u;
const AGENT_ID = /^[a-z0-9:-]{1,48}$/;
const MODEL = /^[A-Za-z0-9._:[\]/-]{1,100}$/;
const ERROR_CODE = /^[a-z0-9_]{1,64}$/;
const FORMAT = /^[a-z0-9_-]{1,32}$/;

const fail = (detail: string): never => {
  throw new LibraryError('invalid', 'payload', { detail });
};

const isRecord = (value: unknown): value is JsonRecord =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown, max: number, field: string, required = true): string => {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string') return fail(`${field} must be text.`);
  const trimmed = value.trim();
  if ((required && !trimmed) || trimmed.length > max || /\u0000/.test(trimmed))
    return fail(`${field} is empty or too long.`);
  return trimmed;
};

const id = (value: unknown, field: string): string =>
  typeof value === 'string' && ID.test(value) ? value : fail(`${field} is not a valid id.`);

const ids = (value: unknown, max: number, field: string): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) return fail(`${field} is not a valid list.`);
  return [...new Set(value.map((item) => id(item, field)))];
};

const workspaceId = (value: unknown): string | null =>
  value === null || value === undefined ? null : id(value, 'workspaceId');

const tags = (value: unknown): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_PROMPT_TAGS) return fail('tags are not valid.');
  return [...new Set(value.map((tag) => text(tag, 40, 'tag')))];
};

function chatCard(value: unknown): ChatCard {
  if (!isRecord(value)) return fail('A card is malformed.');
  const kind = value.kind === 'prompt' || value.kind === 'answer' ? value.kind : fail('card kind');
  const card: ChatCard = {
    kind,
    title: text(value.title, 160, 'card title'),
    text: text(value.text, MAX_CHAT_CARD_CHARS, 'card text'),
  };
  if (value.format !== undefined) {
    if (!(CHAT_PROMPT_FORMATS as readonly unknown[]).includes(value.format))
      return fail('card format');
    card.format = value.format as ChatCard['format'];
  }
  if (value.axis !== undefined) card.axis = text(value.axis, 160, 'card axis');
  return card;
}

/** A turn as the browser sends it; the library adds the id and the date. */
export function validateChatTurn(value: unknown): Omit<WizardChatTurn, 'id' | 'createdAt'> {
  if (!isRecord(value)) return fail('The turn is malformed.');
  const role = value.role === 'user' || value.role === 'wizard' ? value.role : fail('turn role');
  const turn: Omit<WizardChatTurn, 'id' | 'createdAt'> = {
    role,
    // A blocked Wizard turn may have no text; it keeps its error code instead.
    text: text(value.text, CHAT_MESSAGE_MAX_CHARS, 'turn text', role === 'user'),
  };
  if (value.scope !== undefined) {
    if (!isChatScope(value.scope)) return fail('turn scope');
    turn.scope = value.scope;
  }
  const imageIds = ids(value.imageIds, 8, 'imageIds');
  if (imageIds.length) turn.imageIds = imageIds;
  const styleIds = ids(value.styleIds, 16, 'styleIds');
  if (styleIds.length) turn.styleIds = styleIds;
  if (value.cards !== undefined) {
    if (role !== 'wizard' || !Array.isArray(value.cards) || value.cards.length > MAX_CHAT_CARDS)
      return fail('turn cards');
    turn.cards = value.cards.map(chatCard);
  }
  if (value.agent !== undefined) {
    const agent = value.agent;
    if (!isRecord(agent) || typeof agent.id !== 'string' || !AGENT_ID.test(agent.id))
      return fail('turn agent');
    turn.agent = { id: agent.id };
    if (agent.model !== undefined) {
      if (typeof agent.model !== 'string' || !MODEL.test(agent.model)) return fail('turn model');
      turn.agent.model = agent.model;
    }
    if (agent.spend !== undefined) {
      if (agent.spend !== 'window' && agent.spend !== 'credits') return fail('turn spend');
      turn.agent.spend = agent.spend;
    }
  }
  if (value.errorCode !== undefined) {
    if (typeof value.errorCode !== 'string' || !ERROR_CODE.test(value.errorCode))
      return fail('turn errorCode');
    turn.errorCode = value.errorCode;
  }
  if (role === 'wizard' && !turn.text && !turn.errorCode && !turn.cards?.length)
    return fail('A Wizard turn needs text, cards or an error code.');
  return turn;
}

/** A saved prompt as a caller sends it; missing fields take their defaults. */
export function validateSavedPrompt(value: unknown, now: number): SavedPrompt {
  if (!isRecord(value)) return fail('The saved prompt is malformed.');
  const body = text(value.text, MAX_SAVED_PROMPT_CHARS, 'prompt text');
  const source = isRecord(value.source) ? value.source : fail('prompt source');
  if (!(SAVED_PROMPT_SOURCES as readonly unknown[]).includes(source.kind))
    return fail('prompt source kind');
  const format =
    value.format === undefined
      ? 'natural'
      : typeof value.format === 'string' && FORMAT.test(value.format)
        ? value.format
        : fail('prompt format');
  const createdAt =
    typeof value.createdAt === 'number' && Number.isSafeInteger(value.createdAt)
      ? value.createdAt
      : now;
  const lastUsedAt =
    typeof value.lastUsedAt === 'number' && Number.isSafeInteger(value.lastUsedAt)
      ? value.lastUsedAt
      : null;
  return {
    id: value.id === undefined ? crypto.randomUUID() : id(value.id, 'prompt id'),
    workspaceId: workspaceId(value.workspaceId),
    title:
      value.title === undefined || value.title === ''
        ? body.slice(0, 60)
        : text(value.title, 160, 'prompt title'),
    text: body,
    format,
    styleIds: ids(value.styleIds, 16, 'styleIds'),
    tags: tags(value.tags),
    isFavorite: value.isFavorite === true,
    source: {
      kind: source.kind as SavedPromptSourceKind,
      ...(source.id === undefined ? {} : { id: id(source.id, 'prompt source id') }),
    },
    createdAt,
    lastUsedAt,
  };
}

const parse = (body: string): JsonRecord => {
  try {
    const value = JSON.parse(body) as unknown;
    if (isRecord(value)) return value;
  } catch {
    /* Reported below. */
  }
  throw new LibraryError('invalid', 'recordCorrupt');
};

/**
 * One owner of the chat and shelf rows. Every write runs in the library's transaction, which bumps
 * the revision that `prompt_wizard.library_changed` carries.
 */
export class ChatShelf {
  constructor(
    private readonly db: Database,
    private readonly transaction: Transaction,
  ) {}

  createSchema(): void {
    this.db.exec(CHAT_SCHEMA);
  }

  // --- Chats --------------------------------------------------------------------------------

  listChats(filter: { workspaceId?: string | null } = {}): WizardChat[] {
    const rows = this.db.prepare('SELECT body FROM chats ORDER BY updated_at DESC').all() as {
      body: string;
    }[];
    const chats = rows.map((row) => parse(row.body) as unknown as WizardChat);
    return filter.workspaceId === undefined
      ? chats
      : chats.filter((chat) => chat.workspaceId === filter.workspaceId);
  }

  readChat(chatId: string): { chat: WizardChat; turns: WizardChatTurn[] } {
    const chat = this.chat(chatId);
    const turns = (
      this.db
        .prepare('SELECT body FROM chat_turns WHERE chat_id = ? ORDER BY position')
        .all(chatId) as { body: string }[]
    ).map((row) => parse(row.body) as unknown as WizardChatTurn);
    return { chat, turns };
  }

  createChat(input: JsonRecord): WizardChat {
    const now = Date.now();
    const chat: WizardChat = {
      id: crypto.randomUUID(),
      workspaceId: workspaceId(input.workspaceId),
      title: text(input.title, MAX_CHAT_TITLE_CHARS, 'chat title'),
      createdAt: now,
      updatedAt: now,
      turnCount: 0,
    };
    this.transaction(() => this.putChat(chat));
    return chat;
  }

  updateChat(input: JsonRecord): WizardChat {
    let next!: WizardChat;
    this.transaction(() => {
      const chat = this.chat(id(input.id, 'chat id'));
      next = {
        ...chat,
        ...(input.title === undefined
          ? {}
          : { title: text(input.title, MAX_CHAT_TITLE_CHARS, 'chat title') }),
        ...(input.workspaceId === undefined ? {} : { workspaceId: workspaceId(input.workspaceId) }),
        updatedAt: Date.now(),
      };
      this.putChat(next);
    });
    return next;
  }

  deleteChat(chatId: string): void {
    this.transaction(() => {
      this.chat(chatId);
      this.db.prepare('DELETE FROM chat_turns WHERE chat_id = ?').run(chatId);
      this.db.prepare('DELETE FROM chats WHERE id = ?').run(chatId);
    });
  }

  /** Appends turns in order. A full chat drops its oldest turns, never the new ones. */
  appendTurns(chatId: string, values: unknown): { chat: WizardChat; turns: WizardChatTurn[] } {
    if (!Array.isArray(values) || values.length < 1 || values.length > 2)
      return fail('Append one or two turns.');
    const validated = values.map(validateChatTurn);
    let chat!: WizardChat;
    const added: WizardChatTurn[] = [];
    this.transaction(() => {
      const stored = this.chat(chatId);
      const last = this.db
        .prepare('SELECT MAX(position) AS p FROM chat_turns WHERE chat_id = ?')
        .get(chatId) as { p: number | null };
      let position = (last.p ?? -1) + 1;
      const now = Date.now();
      for (const turn of validated) {
        const full: WizardChatTurn = { id: crypto.randomUUID(), createdAt: now, ...turn };
        this.db
          .prepare('INSERT INTO chat_turns (chat_id, position, body) VALUES (?, ?, ?)')
          .run(chatId, position++, JSON.stringify(full));
        added.push(full);
      }
      this.db
        .prepare(
          `DELETE FROM chat_turns WHERE chat_id = ? AND position NOT IN
             (SELECT position FROM chat_turns WHERE chat_id = ? ORDER BY position DESC LIMIT ?)`,
        )
        .run(chatId, chatId, MAX_CHAT_TURNS_STORED);
      const count = this.db
        .prepare('SELECT COUNT(*) AS n FROM chat_turns WHERE chat_id = ?')
        .get(chatId) as { n: number };
      chat = { ...stored, turnCount: Number(count.n), updatedAt: now };
      this.putChat(chat);
    });
    return { chat, turns: added };
  }

  // --- Saved prompts ------------------------------------------------------------------------

  listPrompts(
    filter: { workspaceId?: string | null; query?: string; sourceKind?: string } = {},
  ): SavedPrompt[] {
    const query = filter.query?.trim().toLowerCase();
    return (
      this.db.prepare('SELECT body FROM saved_prompts ORDER BY created_at DESC').all() as {
        body: string;
      }[]
    )
      .map((row) => parse(row.body) as unknown as SavedPrompt)
      .filter(
        (prompt) =>
          (filter.workspaceId === undefined || prompt.workspaceId === filter.workspaceId) &&
          (filter.sourceKind === undefined || prompt.source.kind === filter.sourceKind) &&
          (!query ||
            prompt.text.toLowerCase().includes(query) ||
            prompt.title.toLowerCase().includes(query) ||
            prompt.tags.some((tag) => tag.toLowerCase().includes(query))),
      );
  }

  /** Saves new prompts or replaces stored ones by id, in one write. */
  savePrompts(values: unknown): SavedPrompt[] {
    if (!Array.isArray(values) || values.length < 1 || values.length > MAX_SAVED_PROMPTS_PER_WRITE)
      return fail(`Save between 1 and ${MAX_SAVED_PROMPTS_PER_WRITE} prompts.`);
    const now = Date.now();
    const prompts = values.map((value) => validateSavedPrompt(value, now));
    this.transaction(() => {
      for (const prompt of prompts) this.putPrompt(prompt);
    });
    return prompts;
  }

  /** Changes title, tags, favorite, project or last use; the text stays as saved. */
  patchPrompt(input: JsonRecord): SavedPrompt {
    let next!: SavedPrompt;
    this.transaction(() => {
      const promptId = id(input.id, 'prompt id');
      const row = this.db.prepare('SELECT body FROM saved_prompts WHERE id = ?').get(promptId) as
        | { body: string }
        | undefined;
      if (!row) throw new LibraryError('not_found', 'savedPromptNotFound');
      const stored = parse(row.body) as unknown as SavedPrompt;
      next = validateSavedPrompt(
        {
          ...stored,
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.tags === undefined ? {} : { tags: input.tags }),
          ...(input.isFavorite === undefined ? {} : { isFavorite: input.isFavorite === true }),
          ...(input.workspaceId === undefined ? {} : { workspaceId: input.workspaceId }),
          ...(input.used === true ? { lastUsedAt: Date.now() } : {}),
        },
        stored.createdAt,
      );
      this.putPrompt(next);
    });
    return next;
  }

  deletePrompt(promptId: string): void {
    this.transaction(() => {
      const result = this.db.prepare('DELETE FROM saved_prompts WHERE id = ?').run(promptId);
      if (result.changes === 0) throw new LibraryError('not_found', 'savedPromptNotFound');
    });
  }

  /**
   * Schema 5: copies each session's prompt archive to the shelf. Sessions keep their archive. Runs
   * inside the cleanup transaction; the fixed ids make a repeated run a no-op.
   */
  copyPromptArchives(sessions: Iterable<{ workspaceId: string; session: JsonRecord }>): number {
    let copied = 0;
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO saved_prompts (id, workspace_id, created_at, body) VALUES (?, ?, ?, ?)',
    );
    for (const { workspaceId: projectId, session } of sessions) {
      if (typeof session.id !== 'string' || !Array.isArray(session.promptArchive)) continue;
      for (const entry of session.promptArchive) {
        if (!isRecord(entry) || typeof entry.id !== 'string') continue;
        let prompt: SavedPrompt;
        try {
          prompt = validateSavedPrompt(
            {
              id: `archive:${session.id}:${entry.id}`.slice(0, 200),
              workspaceId: projectId,
              title: typeof entry.title === 'string' ? entry.title.slice(0, 160) : undefined,
              text: entry.text,
              format:
                entry.kind === 'video'
                  ? 'video'
                  : typeof entry.format === 'string'
                    ? entry.format
                    : 'natural',
              tags: Array.isArray(entry.tags) ? entry.tags.slice(0, MAX_PROMPT_TAGS) : [],
              isFavorite: entry.isFavorite === true,
              source: { kind: 'session', id: session.id },
              createdAt: entry.createdAt,
            },
            Date.now(),
          );
        } catch {
          continue; // A damaged entry stays in its session; it is not copied.
        }
        const result = insert.run(
          prompt.id,
          prompt.workspaceId,
          prompt.createdAt,
          JSON.stringify(prompt),
        );
        copied += result.changes;
      }
    }
    return copied;
  }

  exportAll(): { chats: JsonRecord[]; savedPrompts: SavedPrompt[] } {
    return {
      chats: this.listChats().map((chat) => ({ ...chat, turns: this.readChat(chat.id).turns })),
      savedPrompts: this.listPrompts(),
    };
  }

  /** A version 5 backup replaces chats and the shelf. Runs inside the import transaction. */
  replaceAll(chats: unknown, savedPrompts: unknown): void {
    if (!Array.isArray(chats) || !Array.isArray(savedPrompts)) return fail('backup chats');
    this.db.exec('DELETE FROM chat_turns; DELETE FROM chats; DELETE FROM saved_prompts;');
    for (const value of chats) {
      if (!isRecord(value) || !Array.isArray(value.turns)) return fail('backup chat');
      const turns = value.turns.slice(-MAX_CHAT_TURNS_STORED).map((turn) => {
        const record = isRecord(turn) ? turn : fail('backup turn');
        return {
          ...validateChatTurn(record),
          id: id(record.id, 'turn id'),
          createdAt: Number.isSafeInteger(record.createdAt) ? Number(record.createdAt) : 0,
        };
      });
      const chat: WizardChat = {
        id: id(value.id, 'chat id'),
        workspaceId: workspaceId(value.workspaceId),
        title: text(value.title, MAX_CHAT_TITLE_CHARS, 'chat title'),
        createdAt: Number.isSafeInteger(value.createdAt) ? Number(value.createdAt) : 0,
        updatedAt: Number.isSafeInteger(value.updatedAt) ? Number(value.updatedAt) : 0,
        turnCount: turns.length,
      };
      if (this.db.prepare('SELECT 1 FROM chats WHERE id = ?').get(chat.id))
        throw new LibraryError('invalid', 'backupDuplicateIds');
      this.putChat(chat);
      turns.forEach((turn, position) =>
        this.db
          .prepare('INSERT INTO chat_turns (chat_id, position, body) VALUES (?, ?, ?)')
          .run(chat.id, position, JSON.stringify(turn)),
      );
    }
    for (const value of savedPrompts) {
      const prompt = validateSavedPrompt(value, Date.now());
      if (this.db.prepare('SELECT 1 FROM saved_prompts WHERE id = ?').get(prompt.id))
        throw new LibraryError('invalid', 'backupDuplicateIds');
      this.putPrompt(prompt);
    }
  }

  // --- Rows ---------------------------------------------------------------------------------

  private chat(chatId: string): WizardChat {
    const row = this.db.prepare('SELECT body FROM chats WHERE id = ?').get(chatId) as
      | { body: string }
      | undefined;
    if (!row) throw new LibraryError('not_found', 'chatNotFound');
    return parse(row.body) as unknown as WizardChat;
  }

  private putChat(chat: WizardChat): void {
    this.db
      .prepare(
        'INSERT OR REPLACE INTO chats (id, workspace_id, updated_at, body) VALUES (?, ?, ?, ?)',
      )
      .run(chat.id, chat.workspaceId, chat.updatedAt, JSON.stringify(chat));
  }

  private putPrompt(prompt: SavedPrompt): void {
    this.db
      .prepare(
        'INSERT OR REPLACE INTO saved_prompts (id, workspace_id, created_at, body) VALUES (?, ?, ?, ?)',
      )
      .run(prompt.id, prompt.workspaceId, prompt.createdAt, JSON.stringify(prompt));
  }
}
