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
export type InstructionPaths = readonly string[] | 'styles';
type Visit = (path: string, text: string) => string;
export function mapInstructions(
  params: Params,
  paths: InstructionPaths,
  visit: Visit,
  prompt = '',
  resolvedPrompt = prompt,
  negative?: string | null,
): Params {
  if (paths === 'styles')
    return mapStyleInstructions(params, visit, prompt, resolvedPrompt, negative);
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
  paths: InstructionPaths | undefined,
  params?: Params | null,
  negative?: string | null,
  prompt?: string,
) {
  const texts: string[] = [];
  if (paths?.length) {
    if (negative) texts.push(negative);
    if (params)
      mapInstructions(
        params,
        paths,
        (_, text) => {
          texts.push(text);
          return text;
        },
        prompt,
      );
  }
  return texts;
}

export function mayHaveWildcards(text: string) {
  return hasWildcardSyntax(text) || /__[^_\n].*?__|<(?:wildcard|wc):/.test(text);
}

export const STYLE_TEXT = [
  'roleInstruction',
  'compositionRule',
  'styleEmphasis',
  'aesthetic',
  'subjectTreatment',
  'colorTone',
  'lightingShadow',
  'textureMaterial',
  'cameraComposition',
  'atmosphereMood',
  'renderingQuality',
];

// Catalog layers carry authored text, including literal wildcard examples. Only manual
// controls, active labels and the user's inputs to a compiled plan are instructions.
function mapStyleInstructions(
  params: Params,
  visit: Visit,
  prompt: string,
  resolvedPrompt: string,
  negative?: string | null,
) {
  const compiled =
    typeof params.compilerVersion === 'string' &&
    params.compilerVersion.startsWith('intentional-styles/') &&
    params.styleRequestHash;
  const catalog = Array.isArray(params.selectedStyleDraft) && params.selectedStyleDraft.length > 0;
  const result = mapInstructions(params, compiled || catalog ? [] : STYLE_TEXT, visit);
  if (compiled && typeof params.effectivePrompt === 'string') {
    const targets = isRecord(params.styleTargets) ? { ...params.styleTargets } : {};
    for (const key of ['materialTarget', 'accent']) {
      const text = targets[key];
      if (typeof text === 'string') targets[key] = visit('styleTargets.' + key, text);
    }
    if (params.styleTargets) result.styleTargets = targets;
    function compose(plan: string, ranges: unknown) {
      if (!Array.isArray(ranges)) {
        // A standalone manual brief can start with the user's prompt and add instructions.
        const source = prompt.trim();
        const embeds = source && plan.startsWith(source);
        const extra = embeds ? plan.slice(source.length) : plan;
        return (embeds ? resolvedPrompt : '') + (catalog ? extra : visit('effectivePrompt', extra));
      }
      const avoids =
        negative
          ?.split(',')
          .map((value) => value.trim())
          .filter(Boolean) ?? [];
      let cursor = 0;
      const parts: string[] = [];
      for (const range of ranges) {
        if (!isRecord(range)) continue;
        const { input, start, end } = range;
        if (
          typeof start !== 'number' ||
          typeof end !== 'number' ||
          start < cursor ||
          end < start ||
          end > plan.length
        )
          continue;
        const value =
          input === 'prompt'
            ? resolvedPrompt
            : typeof input === 'number'
              ? avoids[input]
              : input === 'accent' || input === 'materialTarget'
                ? targets[input]
                : null;
        if (typeof value !== 'string') continue;
        parts.push(plan.slice(cursor, start), value);
        cursor = end;
      }
      return parts.join('') + plan.slice(cursor);
    }
    result.effectivePrompt = compose(params.effectivePrompt, params.inputRanges);
    const described = params.describedStyle;
    if (isRecord(described) && typeof described.effectivePrompt === 'string')
      result.describedStyle = {
        ...described,
        effectivePrompt: Array.isArray(described.inputRanges)
          ? compose(described.effectivePrompt, described.inputRanges)
          : result.effectivePrompt,
      };
  } else if (!catalog && Array.isArray(params.selectedStyles)) {
    result.selectedStyles = params.selectedStyles.map((layer, index) => {
      if (!isRecord(layer) || !layer.presetName || layer.enabled === false) return layer;
      const prefix = 'selectedStyles[' + index + '].';
      const copy = { ...layer };
      if (typeof layer.aesthetic === 'string')
        copy.aesthetic = visit(prefix + 'aesthetic', layer.aesthetic);
      if (isRecord(layer.fields)) {
        const fields = { ...layer.fields };
        for (const [key, field] of Object.entries(fields)) {
          if (isRecord(field) && field.enabled !== false && typeof field.label === 'string')
            fields[key] = {
              ...field,
              label: visit(prefix + 'fields.' + key + '.label', field.label),
            };
        }
        copy.fields = fields;
      }
      return copy;
    });
  }
  return result;
}
