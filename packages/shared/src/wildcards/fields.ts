import { hasWildcardSyntax } from './syntax';
import { isRecord } from '../types';

// An opt-in instruction is a string, a selected item or a list of strings/records.
// Only an explicit :json list may be decoded. Never interpret arbitrary JSON or keys.
const FIELD = /^([a-zA-Z]\w*)(?:(:json)?\[(\*|\w+|\w+\*)\](?:\.([a-zA-Z]\w*))?)?$/;

export function validInstructionFields(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 32 &&
    new Set(value).size === value.length &&
    value.every((path) => typeof path === 'string' && path.length <= 128 && FIELD.test(path))
  );
}

type Params = Record<string, unknown>;
export function mapInstructions(
  params: Params,
  paths: readonly string[],
  visit: (path: string, text: string) => string,
) {
  const result = { ...params };
  for (const path of paths) {
    const match = FIELD.exec(path);
    if (!match) continue;
    const [, key, json, selector, leaf] = match;
    if (!key || !Object.hasOwn(params, key)) continue;
    let value = params[key];
    if (!selector) {
      if (typeof value === 'string') result[key] = visit(key, value);
      continue;
    }
    if (json) {
      if (typeof value !== 'string' || !value.trim()) continue;
      try {
        value = JSON.parse(value);
      } catch {
        continue;
      }
    }
    if (!Array.isArray(value) && !isRecord(value)) continue;
    const entries = Object.entries(value);
    // A grid selector bounds sparse numeric keys by the visible columns and rows.
    const size =
      selector.endsWith('*') && selector !== '*'
        ? String(params[selector.slice(0, -1)]).match(/^(\d+)x(\d+)(?: .*)?$/)
        : null;
    const limit = size ? Number(size[1]) * Number(size[2]) : Infinity;
    const copy: Record<number, unknown> = Array.isArray(value) ? [...value] : { ...value };
    let changed = false;
    for (const [i, entry] of entries) {
      if (!/^(0|[1-9]\d*)$/.test(i) || Number(i) >= limit) continue;
      if (selector !== '*' && !size && params[selector] !== Number(i)) continue;
      const text: unknown = leaf ? isRecord(entry) && entry[leaf] : entry;
      if (typeof text !== 'string') continue;
      const next = visit(key + '[' + i + ']' + (leaf ? '.' + leaf : ''), text);
      if (next === text) continue;
      copy[Number(i)] = leaf && isRecord(entry) ? { ...entry, [leaf]: next } : next;
      changed = true;
    }
    if (changed) result[key] = json ? JSON.stringify(copy) : copy;
  }
  return result;
}

export function instructionTexts(
  paths: readonly string[] | undefined,
  params?: Params | null,
  negative?: string | null,
) {
  const texts: string[] = [];
  if (paths?.length) {
    if (negative) texts.push(negative);
    if (params)
      mapInstructions(params, paths, (_, text) => {
        texts.push(text);
        return text;
      });
  }
  return texts;
}

export function mayHaveWildcards(text: string) {
  return hasWildcardSyntax(text) || /__[^_\n].*?__|<(?:wildcard|wc):/.test(text);
}
