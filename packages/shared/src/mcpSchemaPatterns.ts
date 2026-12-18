// Go MCP clients compile every advertised `pattern` with RE2 and reject the whole tool list when
// one fails. RE2 has no lookaround, backreferences, atomic groups, possessive quantifiers or
// conditionals, and it reads some ECMAScript escapes differently. Studio advertises a copy of each
// tool schema without such patterns; the tool still receives the call unchanged.

// Escapes both languages read alike. RE2 also knows \a, \A, \z and \Q…\E, which ECMAScript
// reads as other characters.
const ESCAPES_OUTSIDE_CLASS = new Set('fnrtvxdDsSwWbBpP');
const ESCAPES_IN_CLASS = new Set('fnrtvxdDsSwWpP');
const CLASS_ESCAPES = new Set('dDsSwWpP');
const MAX_REPEAT = 1000;

/** Reads `{n}`, `{n,}` or `{n,m}` at `start`; null when the brace is a literal there. */
function readRepeat(pattern: string, start: number) {
  const match = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(start));
  if (!match) return null;
  const counts = [match[1], match[3]].filter(Boolean).map(Number);
  return { length: match[0].length, tooLarge: counts.some((count) => count > MAX_REPEAT) };
}

/** True when RE2 (Go `regexp`) cannot compile the pattern, or reads it as another language. */
export function isRe2UnsupportedPattern(pattern: string): boolean {
  let inClass = false;
  let classStart = false;
  // After a quantifier (and its lazy `?`), another quantifier is a nested or possessive repeat.
  let afterQuantifier = false;
  let lazy = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === '\\') {
      const next = pattern[i + 1];
      if (next === undefined) return true;
      if (/[1-9]/.test(next)) return true;
      if (/[A-Za-z]/.test(next)) {
        if (!(inClass ? ESCAPES_IN_CLASS : ESCAPES_OUTSIDE_CLASS).has(next)) return true;
        if (inClass && CLASS_ESCAPES.has(next) && pattern[i - 1] === '-' && !classStart) {
          // A range that ends in a class escape, such as [a-\d].
          if (!['[', '^', '\\'].includes(pattern[i - 2]) && pattern[i - 3] !== '\\') return true;
        }
        if ((next === 'p' || next === 'P') && pattern[i + 2] === '{') {
          const end = pattern.indexOf('}', i + 3);
          if (end < 0 || pattern.slice(i + 3, end).includes('=')) return true;
          i = end;
        } else i += 1;
      } else if (next.charCodeAt(0) > 0x7f) return true;
      else i += 1;
      afterQuantifier = false;
      classStart = false;
      continue;
    }
    if (inClass) {
      if (classStart && char === ']') return true; // [] and [^] match nothing, or anything, in ECMAScript.
      if (classStart && char === '^' && pattern[i - 1] === '[') continue;
      classStart = false;
      if (char === ']') inClass = false;
      continue;
    }
    if (char === '[') {
      inClass = true;
      classStart = true;
      afterQuantifier = false;
      continue;
    }
    if (char === '*' || char === '+' || char === '?' || char === '{') {
      const repeat = char === '{' ? readRepeat(pattern, i) : null;
      if (char === '{' && !repeat) {
        afterQuantifier = false;
        continue;
      }
      if (repeat?.tooLarge) return true;
      if (afterQuantifier) {
        if (char === '?' && !lazy) {
          lazy = true;
          continue;
        }
        return true;
      }
      if (repeat) i += repeat.length - 1;
      afterQuantifier = true;
      lazy = false;
      continue;
    }
    afterQuantifier = false;
    if (char === '(' && pattern[i + 1] === '?') {
      const rest = pattern.slice(i + 2);
      if (rest.startsWith(':') || rest.startsWith('P<')) continue;
      if (rest.startsWith('<')) {
        if (!/^<[A-Za-z_]\w*>/.test(rest)) return true; // Lookbehind, or not a group name.
        continue;
      }
      if (/^[imsU-]*[:)]/.test(rest) && !/^-?[:)]/.test(rest)) continue;
      return true; // Lookahead, atomic group, conditional, comment, or a flag RE2 lacks.
    }
  }
  return inClass;
}

export interface DroppedSchemaPattern {
  /** JSON Pointer to the removed keyword in the original schema. */
  path: string;
  pattern: string;
}

const SCHEMA_MAPS = new Set(['properties', '$defs', 'definitions', 'dependentSchemas']);
const DATA_KEYWORDS = new Set(['const', 'default', 'enum', 'examples']);
const pointer = (key: string) => key.replace(/~/g, '~0').replace(/\//g, '~1');

/**
 * Returns the schema to advertise: a copy without the patterns, and `patternProperties` keys, that
 * RE2 cannot read. Removing a `patternProperties` key also removes that object's
 * `additionalProperties`, so the copy accepts every call the original accepts. Never changes the
 * schema it is given.
 */
export function advertisedMcpSchema<T>(schema: T): {
  schema: T;
  dropped: DroppedSchemaPattern[];
} {
  const dropped: DroppedSchemaPattern[] = [];
  const visit = (node: unknown, path: string): unknown => {
    if (Array.isArray(node)) return node.map((item, index) => visit(item, `${path}/${index}`));
    if (!node || typeof node !== 'object') return node;
    const copy: Record<string, unknown> = {};
    let droppedKey = false;
    for (const [key, value] of Object.entries(node)) {
      const at = `${path}/${pointer(key)}`;
      if (key === 'pattern' && typeof value === 'string') {
        if (isRe2UnsupportedPattern(value)) dropped.push({ path: at, pattern: value });
        else copy[key] = value;
      } else if (key === 'patternProperties' && value && typeof value === 'object') {
        const kept: Record<string, unknown> = {};
        for (const [source, subschema] of Object.entries(value)) {
          const subPath = `${at}/${pointer(source)}`;
          if (isRe2UnsupportedPattern(source)) {
            dropped.push({ path: subPath, pattern: source });
            droppedKey = true;
          } else kept[source] = visit(subschema, subPath);
        }
        copy[key] = kept;
      } else if (
        SCHEMA_MAPS.has(key) &&
        value &&
        typeof value === 'object' &&
        !Array.isArray(value)
      ) {
        copy[key] = Object.fromEntries(
          Object.entries(value).map(([name, subschema]) => [
            name,
            visit(subschema, `${at}/${pointer(name)}`),
          ]),
        );
      } else copy[key] = DATA_KEYWORDS.has(key) ? value : visit(value, at);
    }
    if (droppedKey) delete copy.additionalProperties;
    return copy;
  };
  const advertised = visit(schema, '') as T;
  return { schema: dropped.length ? advertised : schema, dropped };
}
