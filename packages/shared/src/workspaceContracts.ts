export const DEFAULT_WORKSPACE_ID = 'default';

export type StudioWorkspaceSortOrder = 'newest' | 'oldest' | 'favorite';

export const WORKSPACE_ACCENTS = [
  'rose',
  'red',
  'orange',
  'amber',
  'lime',
  'green',
  'teal',
  'cyan',
  'blue',
  'indigo',
  'violet',
  'fuchsia',
] as const;

export type WorkspaceAccent = (typeof WORKSPACE_ACCENTS)[number];

export interface WorkspaceAccentSpec {
  id: WorkspaceAccent;
  label: string;
  /** Light appearance OKLCH [L, C, H], tuned for Warm Paper and light surface themes. */
  light: readonly [l: number, c: number, h: number];
  /** Dark appearance OKLCH [L, C, H], tuned for neutral gray dark and cool dark themes. */
  dark: readonly [l: number, c: number, h: number];
}

export const WORKSPACE_ACCENT_SPECS: readonly WorkspaceAccentSpec[] = [
  { id: 'rose', label: 'Rose', light: [0.55, 0.175, 355], dark: [0.72, 0.155, 355] },
  { id: 'red', label: 'Red', light: [0.54, 0.195, 25], dark: [0.71, 0.165, 25] },
  { id: 'orange', label: 'Orange', light: [0.57, 0.165, 50], dark: [0.75, 0.145, 52] },
  { id: 'amber', label: 'Amber', light: [0.58, 0.145, 76], dark: [0.78, 0.135, 80] },
  { id: 'lime', label: 'Lime', light: [0.55, 0.155, 125], dark: [0.77, 0.15, 125] },
  { id: 'green', label: 'Green', light: [0.53, 0.165, 148], dark: [0.75, 0.15, 148] },
  { id: 'teal', label: 'Teal', light: [0.53, 0.125, 178], dark: [0.75, 0.12, 178] },
  { id: 'cyan', label: 'Cyan', light: [0.54, 0.125, 208], dark: [0.76, 0.12, 208] },
  { id: 'blue', label: 'Blue', light: [0.53, 0.175, 252], dark: [0.72, 0.145, 252] },
  { id: 'indigo', label: 'Indigo', light: [0.51, 0.185, 276], dark: [0.71, 0.155, 276] },
  { id: 'violet', label: 'Violet', light: [0.53, 0.195, 302], dark: [0.73, 0.165, 302] },
  { id: 'fuchsia', label: 'Fuchsia', light: [0.54, 0.19, 330], dark: [0.73, 0.165, 330] },
] as const;

const WORKSPACE_ACCENT_SET = new Set<string>(WORKSPACE_ACCENTS);
const WORKSPACE_EMOJI_SEGMENTER = new Intl.Segmenter();
const MAX_WORKSPACE_EMOJI_LENGTH = 16;

export function isWorkspaceAccent(value: unknown): value is WorkspaceAccent {
  return typeof value === 'string' && WORKSPACE_ACCENT_SET.has(value);
}

export function normalizeWorkspaceAccent(value: unknown): WorkspaceAccent | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return isWorkspaceAccent(trimmed) ? trimmed : null;
}

export function normalizeWorkspaceEmoji(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_WORKSPACE_EMOJI_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/u.test(trimmed)) return null;
  if ([...WORKSPACE_EMOJI_SEGMENTER.segment(trimmed)].length !== 1) return null;
  if (!/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(trimmed)) return null;
  return trimmed;
}

export function validateWorkspaceEmoji(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const normalized = normalizeWorkspaceEmoji(value);
  if (!normalized) {
    throw new Error('Choose one emoji.');
  }
  return normalized;
}

export function pickNextWorkspaceAccent(
  existingAccents: readonly (WorkspaceAccent | null | undefined)[],
): WorkspaceAccent {
  const counts = new Map<WorkspaceAccent, number>(WORKSPACE_ACCENTS.map((accent) => [accent, 0]));
  for (const accent of existingAccents) {
    if (accent && counts.has(accent)) {
      counts.set(accent, (counts.get(accent) ?? 0) + 1);
    }
  }
  let best: WorkspaceAccent = WORKSPACE_ACCENTS[0];
  let bestCount = Number.POSITIVE_INFINITY;
  for (const accent of WORKSPACE_ACCENTS) {
    const count = counts.get(accent) ?? 0;
    if (count < bestCount) {
      best = accent;
      bestCount = count;
      if (count === 0) break;
    }
  }
  return best;
}

/**
 * One link in a Workspace Style Scope: a whole style pack, one category of it (by category name,
 * as presets carry it), or one preset. Pack ids are portable; workspace ids are not.
 */
export interface WorkspaceStyleRef {
  packId: string;
  category?: string;
  presetId?: string;
}

export const MAX_WORKSPACE_STYLE_REFS = 200;

export interface StudioWorkspace {
  id: string;
  name: string;
  filter: Record<string, unknown>;
  sortOrder: StudioWorkspaceSortOrder;
  /** Optional accent color name from the fixed 12-color Workspace palette. */
  accent?: WorkspaceAccent | null;
  /** Optional single emoji grapheme categorizing this workspace. */
  emoji?: string | null;
  /** The styles the user linked to this workspace's project, in order. Empty means none. */
  styleScope: WorkspaceStyleRef[];
  /** Position in the Studio workspace switcher, independent of Library sort. */
  displayOrder?: number;
  /** The Workspace Folder name inside the Output Folder (ADR 0018). */
  folderName?: string;
  /** True when new images go to a subfolder of their Folder Collection (ADR 0018). */
  collectionFolders?: boolean;
  createdAt: string;
  updatedAt: string;
}

function readStyleRefText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Keeps valid, unique refs in order; a preset ref wins over a category on the same ref. */
export function normalizeWorkspaceStyleScope(value: unknown): WorkspaceStyleRef[] {
  if (!Array.isArray(value)) return [];
  const refs: WorkspaceStyleRef[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const packId = readStyleRefText(record.packId);
    if (!packId) continue;
    const presetId = readStyleRefText(record.presetId);
    const category = presetId ? undefined : readStyleRefText(record.category);
    const ref: WorkspaceStyleRef = {
      packId,
      ...(category && { category }),
      ...(presetId && { presetId }),
    };
    const key = workspaceStyleRefKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
    if (refs.length >= MAX_WORKSPACE_STYLE_REFS) break;
  }
  return refs;
}

export function workspaceStyleRefKey(ref: WorkspaceStyleRef) {
  return ref.presetId
    ? `${ref.packId}/preset/${ref.presetId}`
    : ref.category
      ? `${ref.packId}/category/${ref.category}`
      : `${ref.packId}/pack`;
}

/** True when a preset belongs to the scope through its pack, its category or its own id. */
export function isPresetInWorkspaceStyleScope(
  scope: readonly WorkspaceStyleRef[],
  preset: { packId: string; presetId: string; category?: string | null },
) {
  return scope.some(
    (ref) =>
      ref.packId === preset.packId &&
      (ref.presetId
        ? ref.presetId === preset.presetId
        : !ref.category || ref.category === preset.category),
  );
}

export function isDefaultWorkspaceId(workspaceId: string | null | undefined): boolean {
  return (workspaceId ?? '').trim() === DEFAULT_WORKSPACE_ID;
}

export function normalizeWorkspaceId(workspaceId: string | null | undefined): string {
  const trimmed = typeof workspaceId === 'string' ? workspaceId.trim() : '';
  return trimmed || DEFAULT_WORKSPACE_ID;
}

export function readWorkspaceIdFromSourceSpecMetadata(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null;
  }
  const workspaceId = (metadata as Record<string, unknown>).workspaceId;
  if (typeof workspaceId !== 'string') return null;
  const trimmed = workspaceId.trim();
  return trimmed || null;
}

export function resolveJobWorkspaceId(input: {
  columnWorkspaceId?: string | null;
  sourceSpecMetadata?: unknown;
}): string {
  const fromColumn =
    typeof input.columnWorkspaceId === 'string' ? input.columnWorkspaceId.trim() : '';
  if (fromColumn) return fromColumn;
  return normalizeWorkspaceId(readWorkspaceIdFromSourceSpecMetadata(input.sourceSpecMetadata));
}

export function withWorkspaceMetadata<T extends { metadata?: Record<string, unknown> | null }>(
  sourceSpec: T | null | undefined,
  workspaceId: string,
): T | null | undefined {
  if (!sourceSpec) return sourceSpec;
  const metadata =
    sourceSpec.metadata &&
    typeof sourceSpec.metadata === 'object' &&
    !Array.isArray(sourceSpec.metadata)
      ? { ...sourceSpec.metadata }
      : {};
  return {
    ...sourceSpec,
    metadata: {
      ...metadata,
      workspaceId: normalizeWorkspaceId(workspaceId),
    },
  };
}
