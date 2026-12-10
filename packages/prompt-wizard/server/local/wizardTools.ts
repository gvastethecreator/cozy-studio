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
import {
  applyOrganizerPlan,
  getOrganizerPlan,
  proposeOrganizerPlan,
  undoOrganizerRun,
} from './organizer';

export const WIZARD_TOOL_NAMES = [
  'wizard_status',
  'wizard_projects',
  'wizard_create_project',
  'wizard_create_session',
  'wizard_attach_image',
  'wizard_compose_request',
  'wizard_save_report',
  'organizer_propose_plan',
  'organizer_get_plan',
  'organizer_apply_plan',
  'organizer_undo_run',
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
    case 'organizer_propose_plan':
      return proposeOrganizerPlan(library, catalog, input);
    case 'organizer_get_plan':
      // Without planId: the 20 newest plans as summaries, so an agent can find a plan it did not make.
      if (input.planId === undefined)
        return {
          plans: library.listOrganizerPlans(20).map((plan) => ({
            planId: plan.id,
            status: plan.status,
            source: plan.source,
            agentLabel: plan.agentLabel,
            workspaceIds: plan.workspaceIds,
            totalImages: plan.totalImages,
            groupCount: plan.groups.length,
            createdAt: plan.createdAt,
            updatedAt: plan.updatedAt,
          })),
        };
      return getOrganizerPlan(library, input);
    case 'organizer_apply_plan':
      return applyOrganizerPlan(library, catalog, text(input.planId, 'planId'), 'agent');
    case 'organizer_undo_run':
      return undoOrganizerRun(library, catalog, text(input.planId, 'planId'));
  }
}
