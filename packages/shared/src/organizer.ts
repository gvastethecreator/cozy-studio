export type OrganizerPlanStatus =
  | 'analyzing'
  | 'pending_review'
  | 'confirmed'
  | 'applying'
  | 'applied'
  | 'undone'
  /** Run undo reversed only part of the run; `undoMissingOperationIds` names the rest. */
  | 'partially_undone'
  | 'failed'
  | 'cancelled';

export interface OrganizerPlanGroup {
  id: string;
  workspaceId: string;
  collection: string;
  /** Tags every image of the group gets. */
  tags: string[];
  imageIds: string[];
  /**
   * Extra tags for single images, on top of `tags`. An image gets only its own extras, so a word
   * one image matched never lands on the whole group. Absent means no extras.
   */
  imageTags?: Record<string, string[]>;
  reason: string;
  included: boolean;
}

/** How the plan was made: an agent looked at the images, or the free text heuristic. */
export type OrganizerPlanEngine = 'agent' | 'suggest';

export interface OrganizerPlanProgress {
  /** Batches the agent has answered. */
  done: number;
  /** All batches of the run. */
  total: number;
}

export interface OrganizerPlan {
  id: string;
  source: 'ui' | 'agent';
  /** In-app plans only: `agent` (vision run) or `suggest` (zero-cost heuristic). */
  engine?: OrganizerPlanEngine;
  agentLabel: string | null;
  status: OrganizerPlanStatus;
  workspaceIds: string[];
  mode: 'unorganized' | 'full' | 'selection';
  guidance: string | null;
  totalImages: number;
  /** The scope had more images than one run reads; only the first `totalImages` were reviewed. */
  truncated?: boolean;
  groups: OrganizerPlanGroup[];
  unchangedIds: string[];
  operationIds: string[];
  /** Units already written (`group|part|image`), so a failed run finishes only the rest. */
  appliedBatches?: string[];
  skippedImageIds: string[];
  /** Run undo: operations whose history was gone, so nothing was reverted for them. */
  undoMissingOperationIds?: string[];
  /** While `analyzing`: the agent's batch progress. */
  progress?: OrganizerPlanProgress | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  appliedAt: string | null;
  undoneAt: string | null;
}

export interface ProposeOrganizerPlanInput {
  libraryId: string;
  workspaceIds?: string[];
  agentLabel?: string;
  guidance?: string;
  groups: Array<{
    workspaceId: string;
    collection: string;
    tags: string[];
    imageIds: string[];
    reason: string;
  }>;
  unchangedIds?: string[];
}

/** `prompt_wizard.organizer_progress`: a running in-app Organizer run moved on. */
export interface OrganizerProgressEventPayload {
  planId: string;
  phase: 'reading' | 'analyzing' | 'merging' | 'done' | 'failed' | 'cancelled';
  done: number;
  total: number;
  elapsedMs: number;
}
