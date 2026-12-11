// The editor's own undo stack: programmatic edits (chips, paste) would break the browser's.

export interface PromptHistoryEntry {
  value: string;
  caret: number;
}

const MAX_ENTRIES = 200;
/** Typing within this pause joins one undo step. */
const GROUP_MS = 500;

export function createPromptHistory(now: () => number = Date.now) {
  let entries: PromptHistoryEntry[] = [];
  let index = -1;
  let lastTypingAt = 0;

  return {
    /** Starts again from this value (another writer replaced the prompt). */
    reset(value: string, caret = value.length) {
      entries = [{ value, caret }];
      index = 0;
      lastTypingAt = 0;
    },
    /** Records a new state; `typing` joins the previous typing step within 500 ms. */
    record(value: string, caret: number, kind: 'typing' | 'edit') {
      if (entries[index]?.value === value) return;
      const time = now();
      const joins = kind === 'typing' && lastTypingAt > 0 && time - lastTypingAt < GROUP_MS;
      entries = entries.slice(0, index + 1);
      if (joins && index > 0) entries[index] = { value, caret };
      else entries.push({ value, caret });
      if (entries.length > MAX_ENTRIES) entries = entries.slice(-MAX_ENTRIES);
      index = entries.length - 1;
      lastTypingAt = kind === 'typing' ? time : 0;
    },
    undo(): PromptHistoryEntry | null {
      if (index <= 0) return null;
      index -= 1;
      lastTypingAt = 0;
      return entries[index]!;
    },
    redo(): PromptHistoryEntry | null {
      if (index >= entries.length - 1) return null;
      index += 1;
      lastTypingAt = 0;
      return entries[index]!;
    },
  };
}

export type PromptHistory = ReturnType<typeof createPromptHistory>;
