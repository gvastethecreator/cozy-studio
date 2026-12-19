import { Schema } from 'effect';
import { WORKSPACE_ACCENTS } from './workspaceContracts';

const StudioWorkspaceSortOrderSchema = Schema.Union([
  Schema.Literal('newest'),
  Schema.Literal('oldest'),
  Schema.Literal('favorite'),
]);

const StudioWorkspaceAccentSchema = Schema.Union(
  WORKSPACE_ACCENTS.map((accent) => Schema.Literal(accent)),
);

export const WorkspaceStyleRefSchema = Schema.Struct({
  packId: Schema.String,
  category: Schema.optional(Schema.String),
  presetId: Schema.optional(Schema.String),
});

export const StudioWorkspaceSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  filter: Schema.Record(Schema.String, Schema.Unknown),
  sortOrder: StudioWorkspaceSortOrderSchema,
  accent: Schema.optional(Schema.NullOr(StudioWorkspaceAccentSchema)),
  emoji: Schema.optional(Schema.NullOr(Schema.String)),
  styleScope: Schema.Array(WorkspaceStyleRefSchema),
  displayOrder: Schema.optional(Schema.Number),
  folderName: Schema.optional(Schema.String),
  collectionFolders: Schema.optional(Schema.Boolean),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

export const CreateStudioWorkspaceRequestSchema = Schema.Struct({
  id: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  filter: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  sortOrder: Schema.optional(StudioWorkspaceSortOrderSchema),
  accent: Schema.optional(Schema.NullOr(StudioWorkspaceAccentSchema)),
  emoji: Schema.optional(Schema.NullOr(Schema.String)),
});

export const UpdateStudioWorkspaceRequestSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  filter: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  sortOrder: Schema.optional(StudioWorkspaceSortOrderSchema),
  accent: Schema.optional(Schema.NullOr(StudioWorkspaceAccentSchema)),
  emoji: Schema.optional(Schema.NullOr(Schema.String)),
  styleScope: Schema.optional(Schema.Array(WorkspaceStyleRefSchema)),
  collectionFolders: Schema.optional(Schema.Boolean),
});

export const ReorderStudioWorkspacesRequestSchema = Schema.Struct({
  ids: Schema.Array(Schema.String),
});

export const CreateJobRequestBoundarySchema = Schema.Struct({
  expectedProviderApprovalId: Schema.optional(Schema.String),
  workspaceId: Schema.optional(Schema.String),
  kind: Schema.Union([
    Schema.Literal('dry_run'),
    Schema.Literal('codex_imagegen'),
    Schema.Literal('image_generate'),
    Schema.Literal('image_edit'),
    Schema.Literal('style_preset_card'),
    Schema.Literal('sprite_sheet'),
    Schema.Literal('texture_generate'),
    Schema.Literal('model_generate'),
  ]),
  providerId: Schema.optional(Schema.NullOr(Schema.String)),
  sourceSpec: Schema.optional(Schema.Unknown),
  prompt: Schema.optional(Schema.String),
  execution: Schema.optional(Schema.Unknown),
  references: Schema.optional(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        dataUrl: Schema.String,
        strength: Schema.Number,
      }),
    ),
  ),
  confirmCreditSpend: Schema.optional(Schema.Boolean),
  wildcards: Schema.optional(
    Schema.Struct({
      seed: Schema.optional(Schema.Number),
      mode: Schema.optional(Schema.Literals(['perImage', 'perBatch', 'everyCombination'])),
      confirmJobs: Schema.optional(Schema.Number),
    }),
  ),
});

export type CreateJobRequestBoundary = typeof CreateJobRequestBoundarySchema.Type;
