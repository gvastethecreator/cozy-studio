export type OrganizerPlanStatus =
  | 'analyzing'
  | 'pending_review'
  | 'confirmed'
  | 'applying'
  | 'applied'
  | 'undone'
  | 'failed'
  | 'cancelled';

export interface OrganizerPlanGroup {
  id: string;
  workspaceId: string;
  collection: string;
  tags: string[];
  imageIds: string[];
  reason: string;
  included: boolean;
}

export interface OrganizerDuplicateGroup {
  id: string;
  workspaceId: string;
  label: string;
  bestImageId: string | null;
  imageIds: string[];
}

export interface OrganizerPlan {
  id: string;
  source: 'ui' | 'agent';
  agentLabel: string | null;
  status: OrganizerPlanStatus;
  workspaceIds: string[];
  mode: 'unorganized' | 'full' | 'selection';
  guidance: string | null;
  totalImages: number;
  groups: OrganizerPlanGroup[];
  duplicates: OrganizerDuplicateGroup[];
  unchangedIds: string[];
  operationIds: string[];
  skippedImageIds: string[];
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
