import { isRecord } from './types';

export type StyleCollectionEntryKind = 'pack' | 'category' | 'preset' | 'query' | 'manual_group';

export type StyleCollectionRole = 'primary' | 'secondary' | 'cross_link';

export interface StyleCollectionFacets {
  medium?: string[];
  domain?: string[];
  workflow?: string[];
  era?: string[];
  technique?: string[];
  world?: string[];
}

export interface StyleCollectionQuery {
  packIds?: string[];
  categoryNames?: string[];
  presetIds?: string[];
}

export interface StyleCollectionEntry {
  id: string;
  kind: StyleCollectionEntryKind;
  packId?: string;
  categoryName?: string;
  presetId?: string;
  presetIds?: string[];
  query?: StyleCollectionQuery;
  title?: string;
  description?: string;
  displayCategory?: string;
  facetOverrides?: StyleCollectionFacets;
  role?: StyleCollectionRole;
  includeMode?: 'include' | 'exclude';
  entries?: StyleCollectionEntry[];
}

export interface StyleCollectionFamily {
  id: string;
  title: string;
  description: string;
  order: number;
}

export interface StyleCollection {
  id: string;
  title: string;
  familyId: string;
  description: string;
  icon: string;
  order: number;
  entries: StyleCollectionEntry[];
  sourcePackIds: string[];
  featuredPresetIds?: string[];
  facets?: StyleCollectionFacets;
}

const ENTRY_KINDS = new Set<string>(['pack', 'category', 'preset', 'query', 'manual_group']);
const ENTRY_ROLES = new Set<string>(['primary', 'secondary', 'cross_link']);

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isStyleCollectionEntry(value: unknown): value is StyleCollectionEntry {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || value.id === '') return false;
  if (typeof value.kind !== 'string' || !ENTRY_KINDS.has(value.kind)) return false;
  if (value.packId !== undefined && typeof value.packId !== 'string') return false;
  if (value.categoryName !== undefined && typeof value.categoryName !== 'string') return false;
  if (value.presetId !== undefined && typeof value.presetId !== 'string') return false;
  if (value.presetIds !== undefined && !isStringArray(value.presetIds)) return false;
  if (value.role !== undefined && (typeof value.role !== 'string' || !ENTRY_ROLES.has(value.role)))
    return false;
  if (
    value.includeMode !== undefined &&
    value.includeMode !== 'include' &&
    value.includeMode !== 'exclude'
  )
    return false;
  if (
    value.entries !== undefined &&
    (!Array.isArray(value.entries) || !value.entries.every(isStyleCollectionEntry))
  )
    return false;
  return true;
}

export function isStyleCollectionFamily(value: unknown): value is StyleCollectionFamily {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id !== '' &&
    typeof value.title === 'string' &&
    typeof value.description === 'string' &&
    typeof value.order === 'number' &&
    Number.isFinite(value.order)
  );
}

export function isStyleCollection(value: unknown): value is StyleCollection {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id !== '' &&
    typeof value.title === 'string' &&
    typeof value.familyId === 'string' &&
    value.familyId !== '' &&
    typeof value.description === 'string' &&
    typeof value.icon === 'string' &&
    typeof value.order === 'number' &&
    Number.isFinite(value.order) &&
    Array.isArray(value.entries) &&
    value.entries.every(isStyleCollectionEntry) &&
    isStringArray(value.sourcePackIds) &&
    (value.featuredPresetIds === undefined || isStringArray(value.featuredPresetIds))
  );
}
