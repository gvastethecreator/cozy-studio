export class DuplicateJsonKeyError extends SyntaxError {
  constructor() {
    super('JSON object keys must be unique.');
    this.name = 'DuplicateJsonKeyError';
  }
}

/**
 * JSON.parse intentionally accepts duplicate object keys and keeps the last
 * value. The companion boundary rejects those ambiguous payloads first.
 */
export const parseStrictJson = (text: string): unknown => {
  const parsed = JSON.parse(text) as unknown;
  let cursor = 0;

  const skipWhitespace = () => {
    while (/\s/.test(text[cursor] ?? '')) cursor += 1;
  };

  const readString = (): string => {
    const start = cursor;
    cursor += 1;
    while (cursor < text.length) {
      if (text[cursor] === '\\') {
        cursor += 2;
        continue;
      }
      if (text[cursor] === '"') {
        cursor += 1;
        return JSON.parse(text.slice(start, cursor)) as string;
      }
      cursor += 1;
    }
    throw new SyntaxError('Unterminated JSON string.');
  };

  const readScalar = () => {
    while (cursor < text.length && !/[\s,\]}]/.test(text[cursor])) cursor += 1;
  };

  const visitValue = () => {
    skipWhitespace();
    if (text[cursor] === '{') {
      cursor += 1;
      skipWhitespace();
      const keys = new Set<string>();
      if (text[cursor] === '}') {
        cursor += 1;
        return;
      }
      while (cursor < text.length) {
        skipWhitespace();
        const key = readString();
        if (keys.has(key)) throw new DuplicateJsonKeyError();
        keys.add(key);
        skipWhitespace();
        cursor += 1; // JSON.parse already proved this character is a colon.
        visitValue();
        skipWhitespace();
        if (text[cursor] === '}') {
          cursor += 1;
          return;
        }
        cursor += 1; // JSON.parse already proved this character is a comma.
      }
      return;
    }
    if (text[cursor] === '[') {
      cursor += 1;
      skipWhitespace();
      if (text[cursor] === ']') {
        cursor += 1;
        return;
      }
      while (cursor < text.length) {
        visitValue();
        skipWhitespace();
        if (text[cursor] === ']') {
          cursor += 1;
          return;
        }
        cursor += 1;
      }
      return;
    }
    if (text[cursor] === '"') {
      readString();
      return;
    }
    readScalar();
  };

  visitValue();
  return parsed;
};
