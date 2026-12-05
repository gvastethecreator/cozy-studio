import type {
  AnalysisProviderId,
  VisualAnalysisRequestOptions,
} from '../../domain/analysis/contracts';
import { parseAnalysisProviderId } from '../../domain/analysis/providers';
import { normalizeVisualAnalysisOutput } from '../../domain/analysis/validation';
import { buildVisualAnalysisRequest } from '../../services/ai/analysisRequest';
import { applyAnalysisResult } from '../../domain/analysis/applyResult';
import { createDefaultSession } from '../../domain/session/createDefaultSession';
import type { VideoTargetSettings } from '../../types/ai';
import { MediaType } from '../../types/core';
import type { Session } from '../../types/session';
import { readSessionImage, sha256Hex, type CozyCatalogAccess } from './cozyCatalog';
import { LibraryError } from './errors';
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

const isRecord = (value: unknown): value is Record_ =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const summaries = (library: LocalLibrary) =>
  library.listWorkspaces().map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    description: workspace.description,
    color: workspace.color,
    updatedAt: workspace.updatedAt,
    version: workspace.version,
    ...(workspace.inbox ? { inbox: true } : {}),
    sessions: Array.isArray(workspace.sessions)
      ? workspace.sessions.map((value) => {
          const session = value as Record_;
          const media = session.media as
            | { imageId?: unknown; catalogImageId?: unknown }
            | undefined;
          return {
            id: session.id,
            name: session.name,
            version: session.version,
            updatedAt: session.updatedAt,
            isAnalyzed: session.isAnalyzed,
            hasMedia:
              typeof media?.catalogImageId === 'string' || typeof media?.imageId === 'string',
          };
        })
      : [],
  }));

/** The session's video target. `resolveVideoTarget` drops anything that is not a known value. */
const inspectorVideo = (inspector: Record_): Partial<VideoTargetSettings> | undefined => {
  const video = inspector.video;
  return isRecord(video) ? (video as Partial<VideoTargetSettings>) : undefined;
};

/**
 * The image of a session, read by its id (the Cozy catalog, or the bytes a v3 session
 * kept), with the SHA-256 that binds a report to it. Fails when the session has none.
 */
async function sessionImage(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  session: Record_,
) {
  const media = session.media as { type?: unknown } | undefined;
  const image =
    media?.type === MediaType.IMAGE ? await readSessionImage(library, catalog, media) : null;
  if (!image)
    throw new LibraryError(
      'invalid',
      'La sesión no tiene una imagen adjunta, o ya no está en la biblioteca de Cozy.',
    );
  return { ...image, sha256: sha256Hex(image.bytes) };
}

/** The schema options the report was asked with, as `wizard_compose_request` returned them. */
function requestOptions(value: unknown): VisualAnalysisRequestOptions {
  if (!isRecord(value)) throw new LibraryError('invalid', 'Faltan las opciones de la solicitud.');
  const count = value.expectedPromptCount;
  if (
    typeof value.generateTechnicalReport !== 'boolean' ||
    typeof value.generateGeneralPrompts !== 'boolean' ||
    (count !== undefined && (!Number.isInteger(count) || Number(count) < 1)) ||
    (value.video !== undefined && !isRecord(value.video))
  ) {
    throw new LibraryError('invalid', 'Las opciones de la solicitud no son válidas.');
  }
  return {
    generateTechnicalReport: value.generateTechnicalReport,
    generateGeneralPrompts: value.generateGeneralPrompts,
    ...(count !== undefined ? { expectedPromptCount: Number(count) } : {}),
    ...(value.video !== undefined ? { video: value.video as Partial<VideoTargetSettings> } : {}),
  };
}

/**
 * The Wizard MCP tools over the same library the UI uses. Access (read or organize) is checked by
 * the caller; every write goes through the library's validated operations, which bump the revision.
 * Images are Cozy catalog ids: an agent imports one with `studio_import_reference` first.
 */
export async function runWizardTool(
  library: LocalLibrary,
  name: WizardToolName,
  input: Record_,
  catalog?: CozyCatalogAccess,
  now = Date.now(),
): Promise<unknown> {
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
    case 'wizard_projects': {
      if (input.action === 'list') return { projects: summaries(library) };
      const project = library.readWorkspace(text(input.id, 'El proyecto'));
      if (!project) throw new LibraryError('not_found', 'No se encontró el proyecto.');
      return { project };
    }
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
        }),
      };
    case 'wizard_create_session': {
      const workspaceId = text(input.workspaceId, 'El proyecto');
      const session = createDefaultSession(
        typeof input.name === 'string' && input.name.trim() ? input.name.trim() : 'New session',
        now,
      );
      return library.saveSession(workspaceId, session);
    }
    case 'wizard_attach_image': {
      const workspaceId = text(input.workspaceId, 'El proyecto');
      const session = library.readSession(workspaceId, text(input.sessionId, 'La sesión'));
      const catalogImageId = text(input.catalogImageId, 'La imagen del catálogo');
      if (!catalog) throw new LibraryError('invalid', 'La biblioteca de Cozy no está disponible.');
      const image = await catalog.readImage(catalogImageId);
      if (!image)
        throw new LibraryError('not_found', 'La imagen no está en la biblioteca de Cozy.');
      const fileName =
        typeof input.name === 'string' && input.name.trim() ? input.name.trim() : 'reference';
      const saved = library.patchSession(workspaceId, session.id, {
        set: {
          media: {
            name: fileName,
            catalogImageId,
            mimeType: image.mimeType,
            type: MediaType.IMAGE,
            width: image.width,
            height: image.height,
          },
          measured: null,
          updatedAt: now,
        },
      });
      return {
        workspaceId,
        sessionId: session.id,
        sessionVersion: saved.version,
        imageSha256: sha256Hex(image.bytes),
        mimeType: image.mimeType,
        byteLength: image.bytes.length,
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
      const workspaceId = text(input.workspaceId, 'El proyecto');
      const session = library.readSession(workspaceId, text(input.sessionId, 'La sesión'));
      const image = await sessionImage(library, catalog, session);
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
          image: {
            mimeType: image.mimeType,
            base64: Buffer.from(image.bytes).toString('base64'),
          },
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
          workspaceId,
          sessionId: session.id,
        },
        sessionVersion: session.version,
        // The SHA-256 of the bytes sent; wizard_save_report checks the image still has it.
        imageSha256: image.sha256,
      };
    }
    case 'wizard_save_report': {
      const workspaceId = text(input.workspaceId, 'El proyecto');
      const session = library.readSession(workspaceId, text(input.sessionId, 'La sesión'));
      if (
        Array.isArray(input.report) ||
        (isRecord(input.report) && 'op' in input.report && 'path' in input.report)
      ) {
        throw new LibraryError('invalid', 'El informe debe ser el JSON completo, no un parche.');
      }
      const providerId = parseAnalysisProviderId(input.providerId);
      if (!providerId)
        throw new LibraryError('invalid', 'El cliente de la solicitud no es válido.');
      const options = requestOptions(input.options);
      const image = await sessionImage(library, catalog, session);
      if (image.sha256 !== input.imageSha256) {
        throw new LibraryError('invalid', 'La imagen del informe no coincide con la sesión.');
      }
      if (input.sessionVersion !== session.version) {
        throw new LibraryError(
          'conflict',
          'La sesión cambió desde que se preparó el análisis. Obtén una solicitud nueva antes de guardar el informe.',
        );
      }
      let result: ReturnType<typeof normalizeVisualAnalysisOutput>;
      try {
        result = normalizeVisualAnalysisOutput(input.report, {
          providerId: providerId as AnalysisProviderId,
          ...options,
        });
      } catch (error) {
        throw new LibraryError(
          'invalid',
          error instanceof Error ? error.message.slice(0, 500) : 'El informe no es válido.',
        );
      }
      // `session.save` checks the version again inside its transaction.
      const saved = library.saveSession(
        workspaceId,
        applyAnalysisResult(session as unknown as Session, result, now),
      );
      return {
        workspaceId,
        sessionId: session.id,
        sessionVersion: saved.version,
        analyzedAt: result.provenance.analyzedAt,
      };
    }
  }
}
