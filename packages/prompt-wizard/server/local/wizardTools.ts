import {
  isChatScope,
  type AnalysisProviderId,
  type ChatPromptFormat,
  type ChatScope,
  type VisualAnalysisRequestOptions,
} from '../../domain/analysis/contracts';
import { ANALYSIS_IMAGE_MAX_EDGE } from '../../domain/analysis/limits';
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
import { catalogSources } from './operations';

export const WIZARD_TOOL_NAMES = [
  'wizard_status',
  'wizard_projects',
  'wizard_create_project',
  'wizard_create_session',
  'wizard_attach_image',
  'wizard_compose_request',
  'wizard_save_report',
  'wizard_variation_context',
  'wizard_prompts',
  'wizard_save_prompts',
  'wizard_chats',
] as const;
export type WizardToolName = (typeof WIZARD_TOOL_NAMES)[number];

type Record_ = Record<string, unknown>;

const text = (value: unknown, label: string): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > 8_000) {
    throw new LibraryError('invalid', 'payload', { detail: `${label} is not valid.` });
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
  if (!image) throw new LibraryError('invalid', 'sessionImageGone');
  return { ...image, sha256: sha256Hex(image.bytes) };
}

/** The schema options the report was asked with, as `wizard_compose_request` returned them. */
function requestOptions(value: unknown): VisualAnalysisRequestOptions {
  if (!isRecord(value))
    throw new LibraryError('invalid', 'payload', { detail: 'The request options are missing.' });
  const count = value.expectedPromptCount;
  if (
    typeof value.generateTechnicalReport !== 'boolean' ||
    typeof value.generateGeneralPrompts !== 'boolean' ||
    (count !== undefined && (!Number.isInteger(count) || Number(count) < 1)) ||
    (value.video !== undefined && !isRecord(value.video))
  ) {
    throw new LibraryError('invalid', 'payload', { detail: 'The request options are not valid.' });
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
    throw new LibraryError('invalid', 'payload', {
      detail: 'Pass the libraryId that wizard_status returned for this library.',
    });
  }
  switch (name) {
    case 'wizard_projects': {
      if (input.action === 'list') return { projects: summaries(library) };
      const project = library.readWorkspace(text(input.id, 'The project'));
      if (!project) throw new LibraryError('not_found', 'projectNotFound');
      return { project };
    }
    case 'wizard_create_project':
      return {
        project: library.saveWorkspace({
          id: `ws-${now}-${crypto.randomUUID().slice(0, 8)}`,
          name: text(input.name, 'The project name'),
          description: typeof input.description === 'string' ? input.description : '',
          color: typeof input.color === 'string' && input.color ? input.color : '#3b82f6',
          version: 1,
          createdAt: now,
          updatedAt: now,
        }),
      };
    case 'wizard_create_session': {
      const workspaceId = text(input.workspaceId, 'The project');
      const session = createDefaultSession(
        typeof input.name === 'string' && input.name.trim() ? input.name.trim() : 'New session',
        now,
      );
      return library.saveSession(workspaceId, session);
    }
    case 'wizard_attach_image': {
      const workspaceId = text(input.workspaceId, 'The project');
      const session = library.readSession(workspaceId, text(input.sessionId, 'The session'));
      const catalogImageId = text(input.catalogImageId, 'The catalog image');
      if (!catalog) throw new LibraryError('invalid', 'cozyLibraryUnavailable');
      const image = await catalog.readImage(catalogImageId);
      if (!image)
        throw new LibraryError('not_found', 'payload', {
          detail: "The image is not in Cozy's library.",
        });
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
        throw new LibraryError('invalid', 'payload', {
          detail: 'Name the analysis client. A provider is not inferred.',
        });
      }
      if (input.scope !== undefined && input.scope !== 'report') {
        if (!isChatScope(input.scope))
          throw new LibraryError('invalid', 'payload', { detail: 'The scope is not valid.' });
        return { request: await chatRequest(providerId, input.scope, input, catalog) };
      }
      const workspaceId = text(input.workspaceId, 'The project');
      const session = library.readSession(workspaceId, text(input.sessionId, 'The session'));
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
          language: input.language === 'es' ? 'es' : 'en',
          video: inspectorVideo(inspector),
        });
      } catch (error) {
        throw new LibraryError('invalid', 'payload', {
          detail: error instanceof Error ? error.message : 'The request could not be composed.',
        });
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
      const workspaceId = text(input.workspaceId, 'The project');
      const session = library.readSession(workspaceId, text(input.sessionId, 'The session'));
      if (
        Array.isArray(input.report) ||
        (isRecord(input.report) && 'op' in input.report && 'path' in input.report)
      ) {
        throw new LibraryError('invalid', 'payload', {
          detail: 'The report must be the complete JSON, not a patch.',
        });
      }
      const providerId = parseAnalysisProviderId(input.providerId);
      if (!providerId)
        throw new LibraryError('invalid', 'payload', {
          detail: 'The request client is not valid.',
        });
      const options = requestOptions(input.options);
      const image = await sessionImage(library, catalog, session);
      if (image.sha256 !== input.imageSha256) {
        throw new LibraryError('invalid', 'payload', {
          detail: 'The report image does not match the session.',
        });
      }
      if (input.sessionVersion !== session.version) {
        throw new LibraryError('conflict', 'payload', {
          detail:
            'The session changed after the analysis was prepared. Get a new request before saving the report.',
        });
      }
      let result: ReturnType<typeof normalizeVisualAnalysisOutput>;
      try {
        result = normalizeVisualAnalysisOutput(input.report, {
          providerId: providerId as AnalysisProviderId,
          ...options,
        });
      } catch (error) {
        throw new LibraryError('invalid', 'payload', {
          detail: error instanceof Error ? error.message.slice(0, 500) : 'The report is not valid.',
        });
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
    case 'wizard_variation_context':
      return { sources: catalogSources(catalog, input.catalogImageIds) };
    case 'wizard_prompts': {
      const tag = typeof input.tag === 'string' ? input.tag.trim().toLowerCase() : '';
      const limit =
        typeof input.limit === 'number' && Number.isInteger(input.limit)
          ? Math.min(Math.max(input.limit, 1), 200)
          : 50;
      const prompts = library.shelf
        .listPrompts({
          ...(input.workspaceId === undefined
            ? {}
            : {
                workspaceId:
                  input.workspaceId === null ? null : text(input.workspaceId, 'The project'),
              }),
          ...(typeof input.query === 'string' ? { query: input.query.slice(0, 200) } : {}),
          ...(typeof input.sourceKind === 'string' ? { sourceKind: input.sourceKind } : {}),
        })
        .filter((prompt) => !tag || prompt.tags.includes(tag));
      return { prompts: prompts.slice(0, limit), total: prompts.length };
    }
    case 'wizard_save_prompts': {
      const workspaceId =
        input.workspaceId === undefined || input.workspaceId === null
          ? null
          : text(input.workspaceId, 'The project');
      if (workspaceId && !library.readWorkspace(workspaceId))
        throw new LibraryError('not_found', 'projectNotFound');
      const kind = input.sourceKind ?? 'manual';
      if (!Array.isArray(input.prompts))
        throw new LibraryError('invalid', 'payload', { detail: 'Send prompts as a list.' });
      // New prompts only: an outside agent never replaces a stored one by id.
      const saved = library.shelf.savePrompts(
        input.prompts.map((value) => {
          const {
            id: _id,
            source: _source,
            workspaceId: _ws,
            ...prompt
          } = isRecord(value) ? value : {};
          return { ...prompt, workspaceId, source: { kind } };
        }),
      );
      return { saved: saved.map(({ id, title }) => ({ id, title })) };
    }
    case 'wizard_chats': {
      if (input.action === 'read') return library.shelf.readChat(text(input.id, 'The chat'));
      return {
        chats: library.shelf.listChats(
          input.workspaceId === undefined
            ? {}
            : {
                workspaceId:
                  input.workspaceId === null ? null : text(input.workspaceId, 'The project'),
              },
        ),
      };
    }
  }
}

/**
 * The request of one Wizard Chat turn, the same instruction and schema the in-app chat
 * sends. A variation without `prompt` starts from what the Library knows of the image.
 */
async function chatRequest(
  providerId: AnalysisProviderId,
  scope: ChatScope,
  input: Record_,
  catalog: CozyCatalogAccess | undefined,
) {
  const catalogImageId =
    input.catalogImageId === undefined ? undefined : text(input.catalogImageId, 'The image');
  let image: { mimeType: string; base64: string } | undefined;
  if (catalogImageId) {
    if (!catalog) throw new LibraryError('invalid', 'cozyLibraryUnavailable');
    const found = await catalog.readImage(catalogImageId);
    if (!found)
      throw new LibraryError('not_found', 'payload', {
        detail: "The image is not in Cozy's library.",
      });
    const copy = await catalog.analysisCopy(found, ANALYSIS_IMAGE_MAX_EDGE).catch(() => found);
    image = { mimeType: copy.mimeType, base64: Buffer.from(copy.bytes).toString('base64') };
  }
  const source =
    scope === 'variations' && catalogImageId && input.prompt === undefined
      ? (catalog?.readImageSource?.(catalogImageId) ?? null)
      : null;
  const sourcePrompt =
    typeof input.prompt === 'string' ? input.prompt : (source?.prompt ?? undefined);
  const styleNames = Array.isArray(input.styleNames)
    ? (input.styleNames as string[])
    : (source?.styleNames ?? []);
  try {
    return buildVisualAnalysisRequest({
      providerId,
      scope,
      language: input.language === 'es' ? 'es' : 'en',
      ...(image ? { image } : {}),
      chat: {
        message: text(input.message, 'The message'),
        ...(typeof input.format === 'string' ? { format: input.format as ChatPromptFormat } : {}),
        ...(typeof input.count === 'number' ? { count: input.count } : {}),
        ...(styleNames.length ? { styleNames } : {}),
        ...(sourcePrompt ? { sourcePrompt } : {}),
      },
    });
  } catch (error) {
    throw new LibraryError('invalid', 'payload', {
      detail: error instanceof Error ? error.message : 'The request could not be composed.',
    });
  }
}
