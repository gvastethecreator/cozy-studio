import {
  AnalysisPreset,
  PromptDetailLevel,
  PromptFormat,
  type InspectorState,
} from '../../types/ai';
import { SessionMode } from '../../types/core';
import type { Session } from '../../types/session';

export const createDefaultInspectorState = (): InspectorState => ({
  preset: AnalysisPreset.GENERAL,
  formats: [PromptFormat.NATURAL],
  styles: [],
  detailLevel: PromptDetailLevel.BALANCED,
  customInstructions: '',
  promptCount: 3,
  includeSemanticTags: true,
  generateTechnicalReport: true,
  generateGeneralPrompts: true,
  selectedVariants: [],
});

/**
 * The one new session, for the browser and the `wizard_*` tools. The caller gives the name
 * (translated in the browser). `version` is the library's: the first `session.save` stores 1.
 */
export const createDefaultSession = (name: string, now = Date.now()): Session => ({
  id: `sess-${now}-${globalThis.crypto.randomUUID().slice(0, 8)}`,
  name,
  timestamp: now,
  mode: SessionMode.ANALYZER,
  results: [],
  batches: [],
  version: 1,
  isAnalyzed: false,
  createdAt: now,
  updatedAt: now,
  technicalAnalysis: null,
  inspectorState: createDefaultInspectorState(),
});

const MAX_NAME_LENGTH = 80;
const UUID_LIKE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const ID_LIKE = /^[0-9a-f_-]{16,}$/i;
const IMAGE_FILE_NAME = /^\S+\.(?:png|jpe?g|webp|gif|avif|bmp|tiff?)$/i;

/** The first sentence of a prompt, cut at a word to fit a session name. Empty when there is none. */
export function firstSentence(text: string | null | undefined): string {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const sentence = flat.split(/(?<=[.!?;])\s|\n/)[0]!.replace(/[.;:,!?\s]+$/, '');
  if (sentence.length <= MAX_NAME_LENGTH) return sentence;
  const cut = sentence.slice(0, MAX_NAME_LENGTH);
  const space = cut.lastIndexOf(' ');
  return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[.;:,\s]+$/, '')}…`;
}

/** A file name without its folder and extension, unless it is only an id (a UUID or a hash). */
export function nameFromFile(fileName: string | null | undefined): string {
  const base = (fileName ?? '')
    .split(/[\\/]/)
    .pop()!
    .replace(/\.[^.]+$/, '')
    .trim();
  if (!base || UUID_LIKE.test(base) || ID_LIKE.test(base)) return '';
  return base.length <= MAX_NAME_LENGTH ? base : `${base.slice(0, MAX_NAME_LENGTH)}…`;
}

/**
 * A session is named by the first sentence of its Cozy prompt, else by its file name.
 * Never by an id. Empty means "keep the current name".
 */
export function sessionNameFor(source: {
  prompt?: string | null;
  fileName?: string | null;
}): string {
  // An imported reference keeps its original file name as the prompt.
  const prompt = source.prompt?.trim() ?? '';
  if (IMAGE_FILE_NAME.test(prompt)) return nameFromFile(prompt) || nameFromFile(source.fileName);
  return firstSentence(prompt) || nameFromFile(source.fileName);
}
