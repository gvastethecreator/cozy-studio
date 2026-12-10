import { portableParameter } from './libraryArchive';
import { isRecord, type CatalogImage } from './types';

/** ADR 0015: the versioned generation recipe Studio embeds in each generated image. */
export const COZY_RECIPE_FORMAT = 'cozy';
export const COZY_RECIPE_VERSION = 1;
/** PNG text keyword and XMP property that hold the JSON record. */
export const COZY_RECIPE_KEY = 'cozy';
export const COZY_RECIPE_XMP_NAMESPACE = 'http://ns.cozy.studio/recipe/1/';
/** A dropped image may be at most this large. */
export const COZY_RECIPE_INSPECT_MAX_BYTES = 64 * 1024 * 1024;

const MAX_REFERENCES = 32;
const MAX_STYLES = 16;
const MAX_TAGS = 100;
const MAX_TEXT = 65_536;
/** Draft keys copy whole style-pack presets; `styles` keeps only ids and the user's choices. */
const STYLE_DRAFT_KEYS = new Set(['selectedStyleDraft', 'selectedStyles']);

export type CozyReferenceRole = 'input' | 'reference' | 'mask' | 'control' | 'external_output';

export interface CozyRecipeReference {
  role: CozyReferenceRole;
  /** SHA-256 of the reference file, lowercase hex. Never a path, name, URL or bytes. */
  sha256: string;
  bytes: number;
}

export interface CozyRecipeStyle {
  presetId: string;
  packId: string | null;
  packVersion: string | null;
  presetName: string | null;
  strength: number | null;
  enabled: boolean;
  avoidRulesMode: string | null;
  fieldControls: Record<string, { enabled?: boolean; weight?: number }> | null;
}

export interface CozyRecipeV1 {
  format: typeof COZY_RECIPE_FORMAT;
  version: typeof COZY_RECIPE_VERSION;
  provider: string | null;
  model: string;
  reportedImageModel: string | null;
  /** The user's own prompt; Create restores this one. */
  prompt: string;
  /** The compiled text sent to the provider; other tools show this one. */
  providerPrompt: string | null;
  negativePrompt: string | null;
  recipeId: string | null;
  controls: Record<string, unknown>;
  styles: CozyRecipeStyle[];
  aspectRatio: string | null;
  imageSize: string | null;
  background: string | null;
  references: CozyRecipeReference[];
  seed: number | null;
  settings: Record<string, unknown>;
  workspace: string | null;
  tags: string[];
  collections: string[];
  batchId: string | null;
  generatedAt: string;
  studioVersion: string;
  libraryId: string | null;
  catalogId: string | null;
}

/** What callers pass to the writer; missing fields take their empty value. */
export type CozyRecipeInput = Partial<
  Omit<CozyRecipeV1, 'format' | 'version' | 'model' | 'generatedAt' | 'studioVersion'>
> & {
  prompt: string;
  model?: string | null;
  generatedAt?: string | null;
  studioVersion?: string | null;
};

export type ImageRecipeSource = 'cozy' | 'codex_legacy' | 'a1111' | 'comfyui';

/** The one shape the reader returns for every supported metadata format. */
export interface ImageRecipeMetadata extends Omit<
  CozyRecipeV1,
  'format' | 'version' | 'model' | 'generatedAt' | 'studioVersion'
> {
  source: ImageRecipeSource;
  model: string | null;
  generatedAt: string | null;
  studioVersion: string | null;
}

export interface ImageRecipeReferenceMatch extends CozyRecipeReference {
  catalogImage: CatalogImage | null;
}

export interface ImageRecipeInspection {
  recipe: ImageRecipeMetadata | null;
  references: ImageRecipeReferenceMatch[];
}

const REFERENCE_ROLES = new Set<CozyReferenceRole>([
  'input',
  'reference',
  'mask',
  'control',
  'external_output',
]);

function text(value: unknown, max = MAX_TEXT): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

function nonEmpty(value: unknown, max = 512): string | null {
  const result = text(value, max)?.trim();
  return result ? result : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function names(value: unknown, max = MAX_TAGS): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const name = nonEmpty(item, 256);
    if (name && !seen.has(name)) {
      seen.add(name);
      result.push(name);
    }
    if (result.length >= max) break;
  }
  return result;
}

/** Workflow controls without style-pack copies, paths, URLs or secret-like keys. */
export function portableRecipeControls(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) return {};
  const clean = portableParameter(
    Object.fromEntries(Object.entries(value).filter(([key]) => !STYLE_DRAFT_KEYS.has(key))),
  );
  return isRecord(clean) ? clean : {};
}

function portableSettings(value: unknown): Record<string, unknown> {
  const clean = portableParameter(value);
  return isRecord(clean) ? clean : {};
}

function parseFieldControls(value: unknown): CozyRecipeStyle['fieldControls'] {
  if (!isRecord(value)) return null;
  const result: NonNullable<CozyRecipeStyle['fieldControls']> = {};
  for (const [key, control] of Object.entries(value).slice(0, 32)) {
    if (!isRecord(control) || !/^[A-Za-z][\w-]{0,63}$/.test(key)) continue;
    result[key] = {
      ...(typeof control.enabled === 'boolean' ? { enabled: control.enabled } : {}),
      ...(finiteNumber(control.weight) !== null ? { weight: control.weight as number } : {}),
    };
  }
  return Object.keys(result).length ? result : null;
}

function parseStyle(value: unknown): CozyRecipeStyle | null {
  if (!isRecord(value)) return null;
  const presetId = nonEmpty(value.presetId, 200);
  if (!presetId) return null;
  return {
    presetId,
    packId: nonEmpty(value.packId, 200),
    packVersion: nonEmpty(value.packVersion, 64),
    presetName: nonEmpty(value.presetName, 512),
    strength: finiteNumber(value.strength),
    enabled: value.enabled !== false,
    avoidRulesMode: nonEmpty(value.avoidRulesMode, 32),
    fieldControls: parseFieldControls(value.fieldControls),
  };
}

function parseStyles(value: unknown): CozyRecipeStyle[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_STYLES)
    .map(parseStyle)
    .filter((style): style is CozyRecipeStyle => style !== null);
}

function parseReference(value: unknown): CozyRecipeReference | null {
  if (!isRecord(value)) return null;
  const sha256 = typeof value.sha256 === 'string' ? value.sha256.toLowerCase() : '';
  const bytes = finiteNumber(value.bytes);
  if (!/^[a-f\d]{64}$/.test(sha256) || bytes === null || bytes < 0 || !Number.isInteger(bytes))
    return null;
  const role = REFERENCE_ROLES.has(value.role as CozyReferenceRole)
    ? (value.role as CozyReferenceRole)
    : 'reference';
  return { role, sha256, bytes };
}

function parseReferences(value: unknown): CozyRecipeReference[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_REFERENCES)
    .map(parseReference)
    .filter((reference): reference is CozyRecipeReference => reference !== null);
}

/** Build a clean v1 record. Every field passes the same filter the reader applies. */
export function createCozyRecipe(input: CozyRecipeInput): CozyRecipeV1 {
  return {
    format: COZY_RECIPE_FORMAT,
    version: COZY_RECIPE_VERSION,
    provider: nonEmpty(input.provider, 64),
    model: nonEmpty(input.model) ?? 'unknown',
    reportedImageModel: nonEmpty(input.reportedImageModel),
    prompt: text(input.prompt) ?? '',
    providerPrompt: text(input.providerPrompt),
    negativePrompt: text(input.negativePrompt) || null,
    recipeId: nonEmpty(input.recipeId, 128),
    controls: portableRecipeControls(input.controls),
    styles: parseStyles(input.styles),
    aspectRatio: nonEmpty(input.aspectRatio, 32),
    imageSize: nonEmpty(input.imageSize, 32),
    background: nonEmpty(input.background, 32),
    references: parseReferences(input.references),
    seed: finiteNumber(input.seed),
    settings: portableSettings(input.settings),
    workspace: nonEmpty(input.workspace, 256),
    tags: names(input.tags),
    collections: names(input.collections),
    batchId: nonEmpty(input.batchId, 256),
    generatedAt: nonEmpty(input.generatedAt, 64) ?? new Date().toISOString(),
    studioVersion: nonEmpty(input.studioVersion, 64) ?? 'unknown',
    libraryId: nonEmpty(input.libraryId, 256),
    catalogId: nonEmpty(input.catalogId, 256),
  };
}

/** Read a v1 record. Another format or an unknown version is not a Cozy recipe. */
export function parseCozyRecipe(value: unknown): CozyRecipeV1 | null {
  if (!isRecord(value)) return null;
  if (value.format !== COZY_RECIPE_FORMAT || value.version !== COZY_RECIPE_VERSION) return null;
  if (typeof value.prompt !== 'string') return null;
  return createCozyRecipe({
    ...(value as Partial<CozyRecipeV1>),
    prompt: value.prompt,
    model: typeof value.model === 'string' ? value.model : null,
    generatedAt: typeof value.generatedAt === 'string' ? value.generatedAt : null,
    studioVersion: typeof value.studioVersion === 'string' ? value.studioVersion : null,
  });
}

/** An empty normalized record, for readers that know only some fields. */
export function emptyImageRecipe(source: ImageRecipeSource): ImageRecipeMetadata {
  return {
    source,
    provider: null,
    model: null,
    reportedImageModel: null,
    prompt: '',
    providerPrompt: null,
    negativePrompt: null,
    recipeId: null,
    controls: {},
    styles: [],
    aspectRatio: null,
    imageSize: null,
    background: null,
    references: [],
    seed: null,
    settings: {},
    workspace: null,
    tags: [],
    collections: [],
    batchId: null,
    generatedAt: null,
    studioVersion: null,
    libraryId: null,
    catalogId: null,
  };
}

export function cozyRecipeToImageRecipe(recipe: CozyRecipeV1): ImageRecipeMetadata {
  const { format: _format, version: _version, ...fields } = recipe;
  return { ...fields, source: 'cozy' };
}

function a1111Value(value: string) {
  const flat = value.replace(/\s+/g, ' ').trim();
  return /[,:"]/.test(flat) ? JSON.stringify(flat) : flat;
}

/** A1111-style `parameters` text, so other image tools show the prompt. */
export function formatA1111Parameters(recipe: CozyRecipeV1): string {
  const lines = [recipe.providerPrompt ?? recipe.prompt];
  if (recipe.negativePrompt) lines.push(`Negative prompt: ${recipe.negativePrompt}`);
  const fields: [string, string | number | null][] = [
    ['Seed', recipe.seed],
    ['Size', recipe.imageSize],
    ['Aspect ratio', recipe.aspectRatio],
    ['Model', recipe.model],
    ['Workflow', recipe.recipeId],
    ['Style', recipe.styles.map((style) => style.presetId).join(' + ') || null],
    ['Cozy Studio', recipe.studioVersion],
  ];
  const settings = fields
    .filter((entry): entry is [string, string | number] => entry[1] !== null && entry[1] !== '')
    .map(([key, value]) => `${key}: ${a1111Value(String(value))}`)
    .join(', ');
  if (settings) lines.push(settings);
  return lines.join('\n');
}

function parseA1111Settings(line: string): Map<string, string> | null {
  const fields = new Map<string, string>();
  const pattern = /\s*([A-Za-z][\w ()/-]*?):\s*("(?:\\.|[^"\\])*"|[^,]*)(?:,|$)/gy;
  let match: RegExpExecArray | null;
  let consumed = 0;
  while (consumed < line.length && (match = pattern.exec(line))) {
    let value = match[2].trim();
    if (value.startsWith('"')) {
      try {
        value = JSON.parse(value) as string;
      } catch {
        return null;
      }
    }
    fields.set(match[1].trim(), value);
    consumed = pattern.lastIndex;
    if (match[0].length === 0) break;
  }
  const known = ['Steps', 'Seed', 'Size', 'Model', 'Sampler', 'CFG scale', 'Cozy Studio'];
  return consumed >= line.trimEnd().length && known.some((key) => fields.has(key)) ? fields : null;
}

/** Read A1111 `parameters` text: prompt lines, a `Negative prompt:` line and a settings line. */
export function parseA1111Parameters(value: string): ImageRecipeMetadata | null {
  if (!value.trim() || value.length > MAX_TEXT * 4) return null;
  const lines = value.replace(/\r\n?/g, '\n').split('\n');
  const last = lines.at(-1) ?? '';
  const settings =
    lines.length > 1 && /^\s*Steps:|:\s/.test(last) ? parseA1111Settings(last) : null;
  if (settings) lines.pop();
  const negativeIndex = lines.findIndex((line) => line.startsWith('Negative prompt:'));
  const promptLines = negativeIndex === -1 ? lines : lines.slice(0, negativeIndex);
  const negative =
    negativeIndex === -1
      ? null
      : lines.slice(negativeIndex).join('\n').slice('Negative prompt:'.length).trim() || null;
  const prompt = promptLines.join('\n').trim();
  if (!prompt && !negative && !settings) return null;
  const seed = Number(settings?.get('Seed'));
  return {
    ...emptyImageRecipe('a1111'),
    prompt,
    providerPrompt: prompt || null,
    negativePrompt: negative,
    model: settings?.get('Model') || null,
    imageSize: settings?.get('Size') || null,
    aspectRatio: settings?.get('Aspect ratio') || null,
    recipeId: settings?.get('Workflow') || null,
    seed: Number.isFinite(seed) && settings?.has('Seed') ? seed : null,
    studioVersion: settings?.get('Cozy Studio') || null,
  };
}
