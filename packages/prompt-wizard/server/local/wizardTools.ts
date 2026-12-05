import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { AnalysisProviderId } from '../../domain/analysis/contracts';
import { parseAnalysisProviderId } from '../../domain/analysis/providers';
import { createAnalysisOutputSchema } from '../../domain/analysis/schema';
import { normalizeVisualAnalysisOutput } from '../../domain/analysis/validation';
import { buildVisualAnalysisRequest } from '../../services/ai/analysisRequest';
import { applyAnalysisResult } from '../../domain/analysis/applyResult';
import { resolveVideoTarget } from '../../domain/video/generators';
import {
  AnalysisPreset,
  PromptDetailLevel,
  PromptFormat,
  type VideoTargetSettings,
} from '../../types/ai';
import { MediaType, SessionMode } from '../../types/core';
import type { Session } from '../../types/session';
import { LibraryError } from './errors';
import { assertImageEdge, decodeBase64 } from './images';
import type { LocalLibrary } from './library';

export const WIZARD_TOOL_NAMES = [
  'wizard_status',
  'wizard_projects',
  'wizard_create_project',
  'wizard_create_session',
  'wizard_attach_image',
  'wizard_compose_request',
  'wizard_save_report',
] as const;
export type WizardToolName = (typeof WIZARD_TOOL_NAMES)[number];

type Record_ = Record<string, unknown>;

const text = (value: unknown, label: string): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > 8_000) {
    throw new LibraryError('invalid', `${label} no es válido.`);
  }
  return value;
};

const workspaceOf = (library: LocalLibrary, id: unknown): Record_ => {
  const workspace = library.readWorkspace(text(id, 'El proyecto'));
  if (!workspace || !Array.isArray(workspace.sessions)) {
    throw new LibraryError('not_found', 'No se encontró el proyecto.');
  }
  return workspace;
};

const sessionOf = (workspace: Record_, id: unknown): Record_ => {
  const session = (workspace.sessions as Record_[]).find((item) => item.id === id);
  if (!session) throw new LibraryError('not_found', 'No se encontró la sesión.');
  return session;
};

const digestOf = (base64: string) =>
  createHash('sha256').update(decodeBase64(base64)).digest('hex');

const defaultSession = (name: string, now: number): Record_ => ({
  id: `sess-${now}-${crypto.randomUUID().slice(0, 8)}`,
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
  inspectorState: {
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
  },
});

const summaries = (library: LocalLibrary) =>
  library.listWorkspaces().map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    description: workspace.description,
    color: workspace.color,
    updatedAt: workspace.updatedAt,
    version: workspace.version,
    sessions: Array.isArray(workspace.sessions)
      ? workspace.sessions.map((value) => {
          const session = value as Record_;
          const media = session.media as { data?: unknown } | undefined;
          return {
            id: session.id,
            name: session.name,
            updatedAt: session.updatedAt,
            isAnalyzed: session.isAnalyzed,
            hasMedia: typeof media?.data === 'string' && media.data.length > 0,
          };
        })
      : [],
  }));

/** The session's video target. `resolveVideoTarget` drops anything that is not a known value. */
const inspectorVideo = (inspector: Record_): Partial<VideoTargetSettings> | undefined => {
  const video = inspector.video;
  return video && typeof video === 'object' && !Array.isArray(video)
    ? (video as Partial<VideoTargetSettings>)
    : undefined;
};

function assertCanonicalRequest(request: Record_, video?: Partial<VideoTargetSettings>): void {
  if (!parseAnalysisProviderId(request.providerId)) {
    throw new LibraryError('invalid', 'El cliente de la solicitud no es válido.');
  }
  const schema = request.outputSchema;
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new LibraryError(
      'invalid',
      'La solicitud no contiene el esquema visual de Prompt Wizard.',
    );
  }
  const record = schema as {
    required?: unknown;
    properties?: { prompts?: { minItems?: unknown; maxItems?: unknown } };
  };
  if (!Array.isArray(record.required) || !record.properties?.prompts) {
    throw new LibraryError('invalid', 'Falta el contrato del informe.');
  }
  const count = record.properties.prompts.minItems;
  const options = {
    generateTechnicalReport: record.required.includes('technicalAnalysis'),
    generateGeneralPrompts: record.required.includes('prompts'),
    ...(typeof count === 'number' && record.properties.prompts.maxItems === count
      ? { expectedPromptCount: count }
      : {}),
    videoFamily: resolveVideoTarget(video).generator.family,
  };
  if (!isDeepStrictEqual(schema, createAnalysisOutputSchema(options))) {
    throw new LibraryError(
      'invalid',
      'El esquema no coincide con la versión de Prompt Wizard instalada.',
    );
  }
}

/**
 * The Wizard MCP tools over the same library the UI uses. Access (read or organize) is checked by
 * the caller; every write goes through `saveWorkspace`, which validates and bumps the revision.
 */
export function runWizardTool(
  library: LocalLibrary,
  name: WizardToolName,
  input: Record_,
  now = Date.now(),
): unknown {
  if (name === 'wizard_status') {
    const status = library.status();
    return {
      libraryId: status.libraryId,
      revision: status.revision,
      location: status.location,
      workspaceCount: status.workspaceCount,
      trashCount: status.trashCount,
    };
  }
  if (input.libraryId !== library.status().libraryId) {
    throw new LibraryError(
      'invalid',
      'Indica el libraryId devuelto por wizard_status para esta biblioteca.',
    );
  }
  switch (name) {
    case 'wizard_projects':
      return input.action === 'list'
        ? { projects: summaries(library) }
        : { project: workspaceOf(library, input.id) };
    case 'wizard_create_project':
      return {
        project: library.saveWorkspace({
          id: `ws-${now}-${crypto.randomUUID().slice(0, 8)}`,
          name: text(input.name, 'El nombre del proyecto'),
          description: typeof input.description === 'string' ? input.description : '',
          color: typeof input.color === 'string' && input.color ? input.color : '#3b82f6',
          version: 1,
          createdAt: now,
          updatedAt: now,
          sessions: [],
        }),
      };
    case 'wizard_create_session': {
      const workspace = workspaceOf(library, input.workspaceId);
      const session = defaultSession(
        typeof input.name === 'string' && input.name.trim() ? input.name : 'Nueva sesión',
        now,
      );
      (workspace.sessions as unknown[]).push(session);
      workspace.updatedAt = now;
      return { session, project: library.saveWorkspace(workspace) };
    }
    case 'wizard_attach_image': {
      const workspace = workspaceOf(library, input.workspaceId);
      const session = sessionOf(workspace, input.sessionId);
      if (typeof input.bytes !== 'string' || typeof input.mimeType !== 'string') {
        throw new LibraryError('invalid', 'Adjunta los bytes y el tipo de la imagen.');
      }
      const bytes = decodeBase64(input.bytes);
      assertImageEdge(bytes, input.mimeType);
      session.media = {
        name: typeof input.name === 'string' && input.name.trim() ? input.name : 'referencia.png',
        data: input.bytes,
        mimeType: input.mimeType,
        type: MediaType.IMAGE,
        previewUrl: `data:${input.mimeType};base64,${input.bytes}`,
      };
      session.updatedAt = now;
      workspace.updatedAt = now;
      library.saveWorkspace(workspace);
      return {
        workspaceId: workspace.id,
        sessionId: session.id,
        mimeType: input.mimeType,
        byteLength: bytes.length,
      };
    }
    case 'wizard_compose_request': {
      const providerId = parseAnalysisProviderId(input.providerId);
      if (!providerId) {
        throw new LibraryError(
          'invalid',
          'Indica el cliente de análisis. No se infiere un proveedor.',
        );
      }
      const workspace = workspaceOf(library, input.workspaceId);
      const session = sessionOf(workspace, input.sessionId);
      const media = session.media as
        | { mimeType?: unknown; data?: unknown; type?: unknown }
        | undefined;
      if (
        !media ||
        media.type !== MediaType.IMAGE ||
        typeof media.data !== 'string' ||
        typeof media.mimeType !== 'string'
      ) {
        throw new LibraryError('invalid', 'La sesión no tiene una imagen adjunta.');
      }
      const preferences = library.readSettings();
      const inspector = (session.inspectorState ?? {}) as Record_;
      const pick = <T>(own: unknown, fallback: unknown, guard: (v: unknown) => boolean) =>
        (guard(own) ? own : fallback) as T | undefined;
      const isString = (v: unknown) => typeof v === 'string';
      const isBool = (v: unknown) => typeof v === 'boolean';
      const isArray = (v: unknown) => Array.isArray(v);
      let request: ReturnType<typeof buildVisualAnalysisRequest>;
      try {
        request = buildVisualAnalysisRequest({
          providerId: providerId as AnalysisProviderId,
          image: { mimeType: media.mimeType, base64: media.data },
          count: pick(input.count, inspector.promptCount, (v) => typeof v === 'number'),
          formats: pick(input.formats, inspector.formats, isArray),
          styles: pick(input.styles, inspector.styles, isArray),
          detailLevel: pick(input.detailLevel, inspector.detailLevel, isString),
          customInstructions: pick(
            input.customInstructions,
            inspector.customInstructions,
            isString,
          ),
          enableHighFidelity: isBool(input.enableHighFidelity)
            ? (input.enableHighFidelity as boolean)
            : preferences?.enableHighFidelity !== false,
          aspectRatio: isString(input.aspectRatio) ? (input.aspectRatio as string) : undefined,
          preset: pick(input.preset, inspector.preset, isString),
          selectedVariants: pick(input.selectedVariants, inspector.selectedVariants, isArray),
          generateTechnicalReport: pick(
            input.generateTechnicalReport,
            inspector.generateTechnicalReport,
            isBool,
          ),
          generateGeneralPrompts: pick(
            input.generateGeneralPrompts,
            inspector.generateGeneralPrompts,
            isBool,
          ),
          video: inspectorVideo(inspector),
        });
      } catch (error) {
        throw new LibraryError(
          'invalid',
          error instanceof Error ? error.message : 'No se pudo componer la solicitud.',
        );
      }
      return {
        request: {
          ...request,
          libraryId: library.status().libraryId,
          workspaceId: workspace.id,
          workspaceVersion: workspace.version,
          sessionId: session.id,
        },
        imageSha256: digestOf(media.data),
      };
    }
    case 'wizard_save_report': {
      const workspace = workspaceOf(library, input.workspaceId);
      const session = sessionOf(workspace, input.sessionId);
      const request = input.request as Record_ | null;
      if (!request || typeof request !== 'object' || Array.isArray(request)) {
        throw new LibraryError('invalid', 'Falta la solicitud original.');
      }
      if (
        Array.isArray(input.report) ||
        (input.report &&
          typeof input.report === 'object' &&
          'op' in input.report &&
          'path' in input.report)
      ) {
        throw new LibraryError('invalid', 'El informe debe ser el JSON completo, no un parche.');
      }
      if (
        request.sessionId !== session.id ||
        request.workspaceId !== workspace.id ||
        request.libraryId !== input.libraryId
      ) {
        throw new LibraryError('invalid', 'El informe no corresponde a la sesión original.');
      }
      assertCanonicalRequest(request, inspectorVideo((session.inspectorState ?? {}) as Record_));
      const image = request.image as { base64?: unknown } | undefined;
      const media = session.media as { data?: unknown; type?: unknown } | undefined;
      if (
        !image ||
        typeof image.base64 !== 'string' ||
        !media ||
        media.type !== MediaType.IMAGE ||
        typeof media.data !== 'string'
      ) {
        throw new LibraryError('invalid', 'La sesión no tiene la imagen de esta solicitud.');
      }
      if (digestOf(image.base64) !== digestOf(media.data)) {
        throw new LibraryError('invalid', 'La imagen del informe no coincide con la sesión.');
      }
      if (request.workspaceVersion !== workspace.version) {
        throw new LibraryError(
          'conflict',
          'El proyecto cambió desde que se preparó el análisis. Obtén una solicitud nueva antes de guardar el informe.',
        );
      }
      const schema = request.outputSchema as {
        required?: string[];
        properties?: { prompts?: { minItems?: number; maxItems?: number } };
      };
      const count = schema.properties?.prompts?.minItems;
      let result: ReturnType<typeof normalizeVisualAnalysisOutput>;
      try {
        result = normalizeVisualAnalysisOutput(input.report, {
          providerId: request.providerId as AnalysisProviderId,
          generateTechnicalReport: schema.required?.includes('technicalAnalysis') ?? true,
          generateGeneralPrompts: schema.required?.includes('prompts') ?? true,
          expectedPromptCount:
            typeof count === 'number' && schema.properties?.prompts?.maxItems === count
              ? count
              : undefined,
          // The workspace version check above guarantees the inspector is the one compose used.
          video: inspectorVideo((session.inspectorState ?? {}) as Record_),
        });
      } catch (error) {
        throw new LibraryError(
          'invalid',
          error instanceof Error ? error.message.slice(0, 500) : 'El informe no es válido.',
        );
      }
      // `session` was read through validateWorkspace, so its lists are well-formed.
      Object.assign(session, applyAnalysisResult(session as unknown as Session, result, now));
      workspace.updatedAt = now;
      library.saveWorkspace(workspace);
      return {
        workspaceId: workspace.id,
        sessionId: session.id,
        analyzedAt: result.provenance.analyzedAt,
      };
    }
  }
}
