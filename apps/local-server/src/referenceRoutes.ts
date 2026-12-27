import { errorServerText, serverText } from '../../../packages/shared/src/serverMessages';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { Exit, Schema } from 'effect';
import { isDraftInputRegistration } from './draftInputs';
import type {
  ContentDuplicateNote,
  ReferenceHandoffResponse,
  DraftInputRegistration,
} from '../../../packages/shared/src';
import type {
  ProcessedReference,
  RawReference,
  ReferenceProcessingError,
} from './referenceManager';

interface ReferenceRoutesDependencies {
  registerDraftInputs: (input: DraftInputRegistration) => boolean;
  createHandoffId: () => string;
  processReferences: (
    prompt: string,
    references: RawReference[],
    libraryDir: string,
  ) => Promise<{ persistedRefs: ProcessedReference[] }>;
  readLibraryDir: () => string;
  toPublicAssetUrl: (filePath: string) => string;
  isReferenceProcessingError: (error: unknown) => error is ReferenceProcessingError;
  /** Files a saved reference as an Input Catalog Entry; null when the workspace is unknown. */
  registerReferenceInput: (input: {
    filePath: string;
    name: string;
    mimeType: string;
    fileSizeBytes: number;
    width: number | null;
    height: number | null;
    workspaceId: string;
    contentSha256?: string;
    sourceSha256?: string;
    sourceByteLength?: number;
    restoreFile: () => Promise<unknown>;
  }) => Promise<({ id: string } & ContentDuplicateNote) | null>;
}

const ReferenceHandoffRequestSchema = Schema.Struct({
  references: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      dataUrl: Schema.String,
      strength: Schema.Number,
    }),
  ),
  workspaceId: Schema.optional(Schema.String),
});

function decodeReferenceHandoffRequest(body: unknown) {
  return Schema.decodeUnknownExit(ReferenceHandoffRequestSchema)(body);
}

export function createReferenceRoutes({
  createHandoffId,
  processReferences,
  readLibraryDir,
  toPublicAssetUrl,
  isReferenceProcessingError,
  registerReferenceInput,
  registerDraftInputs,
}: ReferenceRoutesDependencies) {
  const routes = new Hono();

  routes.post('/drafts', bodyLimit({ maxSize: 1024 * 1024 }), async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (!isDraftInputRegistration(body))
      return c.json({ error: 'Invalid draft input registration.' }, 400);
    if (!registerDraftInputs(body)) return c.json({ error: 'Stale draft revision.' }, 409);
    return c.body(null, 204);
  });

  routes.post('/handoff', async (c) => {
    const rawBody = await c.req
      .json<Record<string, unknown>>()
      .catch(() => ({ __invalidJson: true }) as { __invalidJson: true });

    if ('__invalidJson' in rawBody) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_json',
          reason: 'Request body must be valid JSON.',
        },
        400,
      );
    }

    const decodedBody = decodeReferenceHandoffRequest(rawBody);
    if (Exit.isFailure(decodedBody)) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_request_body',
          reason: 'Reference handoff payload does not match the boundary schema.',
        },
        400,
      );
    }

    const handoffId = createHandoffId();

    try {
      const processed = await processReferences(
        'Reference handoff.',
        [...decodedBody.value.references],
        readLibraryDir(),
      );

      const { workspaceId } = decodedBody.value;
      const response: ReferenceHandoffResponse = {
        handoffId,
        references: [],
      };
      for (const [index, reference] of processed.persistedRefs.entries()) {
        // The entry points at the same stored file that jobs read, so nothing is copied. Bytes
        // the workspace already holds link to that entry instead (`duplicateOf`).
        const entry = workspaceId
          ? await registerReferenceInput({
              filePath: reference.path,
              name: reference.name,
              mimeType: reference.mimeType,
              fileSizeBytes: reference.fileSizeBytes,
              width: reference.width,
              height: reference.height,
              workspaceId,
              contentSha256: reference.sha256,
              sourceSha256: reference.sourceSha256,
              sourceByteLength: reference.sourceByteLength,
              restoreFile: () =>
                processReferences(
                  'Reference handoff.',
                  [decodedBody.value.references[index]!],
                  readLibraryDir(),
                ),
            })
          : null;
        response.references.push({
          name: reference.name,
          localPath: reference.path,
          publicUrl: toPublicAssetUrl(reference.path),
          strength: reference.strength,
          mimeType: reference.mimeType,
          fileSizeBytes: reference.fileSizeBytes,
          width: reference.width,
          height: reference.height,
          ...(entry && { catalogImageId: entry.id }),
          ...(entry?.duplicateOf && {
            duplicateOf: entry.duplicateOf,
            duplicateIn: entry.duplicateIn,
          }),
        });
      }

      return c.json(response, 201);
    } catch (error) {
      if (isReferenceProcessingError(error)) {
        return c.json(
          {
            error: error.message,
            errorText: errorServerText(error),
            referenceName: error.referenceName,
            reason: error.reason,
          },
          400,
        );
      }
      throw error;
    }
  });

  return routes;
}
