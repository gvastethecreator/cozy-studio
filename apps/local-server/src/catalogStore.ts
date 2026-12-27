import type {
  CatalogCollection,
  CatalogCollectionPatch,
  CatalogCollectionSelection,
  CatalogCommandFilter,
  CatalogIdsPage,
  CatalogImage,
  CatalogOrigin,
  CatalogOrganizeInput,
  CatalogOrganizeResult,
  CatalogOrganizeSuggestion,
  CatalogOrganizeUndoResult,
  CatalogOrganizeHistoryEntry,
  CatalogPage,
  CatalogUnorganizedCount,
  CatalogWorkspaceSummary,
  CatalogTag,
  CatalogTagPatch,
  CatalogSmartRule,
  CatalogFacets,
  CatalogTrashSummaryFacet,
} from '../../../packages/shared/src';
import type { FolderImage, QueryCatalogFilters } from './catalog';

export type { QueryCatalogFilters };

export interface RegisterCatalogImageInput {
  libraryId?: string | null;
  filePath: string;
  thumbnailPath?: string | null;
  prompt?: string | null;
  negativePrompt?: string | null;
  aspectRatio?: string | null;
  imageSize?: string | null;
  width?: number | null;
  height?: number | null;
  mimeType: string;
  fileSizeBytes?: number | null;
  jobId?: string | null;
  workspaceId?: string | null;
  batchId?: string | null;
  recipeId?: string | null;
  tags?: string[];
  generationConfig?: Record<string, unknown> | null;
  /** Defaults to the origin the job, tags and config imply. */
  origin?: CatalogOrigin;
  /** SHA-256 of the file's bytes (Content Identity); hashed from the file when absent. */
  contentSha256?: string | null;
  dhash?: string | null;
}

export type CatalogUpdatePatch = {
  isFavorite?: boolean;
  workspaceId?: string | null;
};

export interface StudioCatalogStore {
  getCatalogImage(id: string): CatalogImage | null;
  queryCatalog(filters?: QueryCatalogFilters): CatalogPage;
  queryRankedCatalog: typeof import('./catalog').queryRankedCatalog;
  /** Ids of every entry the filters match, for select all; offset and limit are ignored. */
  queryCatalogIds(filters?: QueryCatalogFilters): CatalogIdsPage;
  /** True when the query filters or sorts by color, also through a smart collection's rule. */
  queryUsesColor?(filters: QueryCatalogFilters): boolean;
  queryWorkspaceSummaries(filters?: {
    libraryId?: string | null;
    isDeleted?: boolean;
  }): CatalogWorkspaceSummary[];
  listLiveFolderImages(workspaceId?: string): FolderImage[];
  listCatalogImageIds(filters?: CatalogCommandFilter): string[];
  registerCatalogImage(input: RegisterCatalogImageInput): CatalogImage;
  updateCatalogImage(
    id: string,
    patch: CatalogUpdatePatch,
    move?: { operationId: string; originalPath: string },
  ): CatalogImage | null;
  softDeleteCatalogImage(id: string): CatalogImage | null;
  restoreCatalogImage(id: string): CatalogImage | null;
  prepareRestoreHashes(filters: CatalogCommandFilter): Promise<void>;
  /** The live entry that already holds an archived image's bytes in its workspace. */
  findRestoreDuplicate(id: string): string | null;
  purgeCatalogImage(
    id: string,
    batch: { thumbnailUses?: Map<string, number> },
  ): CatalogImage | null | Promise<CatalogImage | null>;
  listCollections(workspaceId: string): CatalogCollection[];
  listFacets(workspaceId: string | null): CatalogFacets;
  listTrashFacets?(): CatalogTrashSummaryFacet;
  countUnorganized(): CatalogUnorganizedCount[];
  listCollectionSelection(workspaceId: string, imageIds: string[]): CatalogCollectionSelection[];
  createCollection(input: {
    workspaceId: string;
    name: string;
    emoji?: string | null;
    imageIds: string[];
    rule?: CatalogSmartRule;
  }): CatalogCollection;
  updateCollection(id: string, patch: CatalogCollectionPatch): CatalogCollection | null;
  deleteCollection(id: string): boolean;
  /** One transaction: every image and change is checked first, so a rejection changes nothing. */
  organizeImages(input: CatalogOrganizeInput): CatalogOrganizeResult;
  suggestOrganization(workspaceId: string): CatalogOrganizeSuggestion;
  suggestReferences(
    workspaceId: string,
    visual?: import('./catalogOrganize').VisualGrouper,
  ): Promise<CatalogOrganizeSuggestion>;
  undoOrganize(operationId: string): CatalogOrganizeUndoResult | null;
  listOrganizeHistory(workspaceId: string, limit?: number): CatalogOrganizeHistoryEntry[];
  listTags(workspaceId: string): CatalogTag[];
  listAllTags?: () => CatalogTag[];
  createTag(workspaceId: string, name: string, color: string | null): CatalogTag;
  updateTag(workspaceId: string, name: string, patch: CatalogTagPatch): CatalogTag | null;
}

export async function createDefaultCatalogStore(): Promise<StudioCatalogStore> {
  const [catalog, collections, tags, organize] = await Promise.all([
    import('./catalog'),
    import('./catalogCollections'),
    import('./catalogTags'),
    import('./catalogOrganize'),
  ]);
  const {
    getCatalogImage,
    listCatalogImageIds,
    purgeCatalogImage,
    queryCatalog,
    queryCatalogIds,
    queryCatalogWorkspaceSummaries,
    registerCatalogImage,
    restoreCatalogImage,
    softDeleteCatalogImage,
    updateCatalogImage,
  } = catalog;
  const {
    createCatalogCollection,
    deleteCatalogCollection,
    listCatalogCollections,
    listCatalogCollectionSelection,
    organizeCatalogImages,
    undoCatalogOrganize,
    listCatalogOrganizeHistory,
    updateCatalogCollection,
  } = collections;
  const { listCatalogTags, listAllWorkspaceCatalogTags, createCatalogTag, updateCatalogTag } = tags;
  const withLiveCount = (collection: CatalogCollection): CatalogCollection =>
    collection.kind === 'smart'
      ? {
          ...collection,
          imageCount: catalog.countCatalogMatches({
            workspaceId: collection.workspaceId,
            collectionId: collection.id,
          }),
        }
      : collection;

  return {
    getCatalogImage,
    listCatalogImageIds,
    listLiveFolderImages: catalog.listLiveFolderImages,
    queryCatalog,
    queryCatalogIds,
    queryUsesColor: (filters) => catalog.catalogQueryUsesColor(filters),
    queryRankedCatalog: catalog.queryRankedCatalog,
    queryWorkspaceSummaries: queryCatalogWorkspaceSummaries,
    registerCatalogImage,
    updateCatalogImage,
    softDeleteCatalogImage,
    restoreCatalogImage,
    prepareRestoreHashes: (filters) => catalog.prepareCatalogRestore(filters),
    findRestoreDuplicate: (id) => catalog.findRestoreDuplicate(id),
    purgeCatalogImage: (id, uses) => purgeCatalogImage(id, undefined, uses),
    // ponytail: one COUNT per smart collection per list.
    listCollections: (workspaceId) => listCatalogCollections(workspaceId).map(withLiveCount),
    listFacets: catalog.listCatalogFacets,
    listTrashFacets: catalog.listCatalogTrashFacets,
    countUnorganized: catalog.countUnorganizedCatalogImages,
    listCollectionSelection: listCatalogCollectionSelection,
    createCollection: (input) => withLiveCount(createCatalogCollection(input)),
    updateCollection: (id, patch) => {
      const collection = updateCatalogCollection(id, patch);
      return collection ? withLiveCount(collection) : null;
    },
    deleteCollection: deleteCatalogCollection,
    organizeImages: organizeCatalogImages,
    suggestOrganization: organize.suggestCatalogOrganization,
    suggestReferences: organize.suggestReferenceOrganization,
    undoOrganize: undoCatalogOrganize,
    listOrganizeHistory: listCatalogOrganizeHistory,
    listTags: listCatalogTags,
    listAllTags: listAllWorkspaceCatalogTags,
    createTag: createCatalogTag,
    updateTag: updateCatalogTag,
  };
}
