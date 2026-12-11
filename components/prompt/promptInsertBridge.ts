// The open Create prompt registers here, so a page tool can put a chip at its caret.

type InsertText = (text: string) => void;

let target: InsertText | null = null;

/** The Create prompt editor registers while it is mounted; the return value unregisters it. */
export function registerPromptInsertTarget(insert: InsertText) {
  target = insert;
  return () => {
    if (target === insert) target = null;
  };
}

/** Inserts text at the Create prompt's caret (or its end). False when no Create prompt is open. */
export function insertIntoCreatePrompt(text: string): boolean {
  if (!target) return false;
  target(text);
  return true;
}
