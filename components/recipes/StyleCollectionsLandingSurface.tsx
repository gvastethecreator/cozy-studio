import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { Button } from '@/components/ui/button';
import { CatalogCardBackdrop } from '../CatalogCardBackdrop';
import {
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconStack2Filled as Layers,
} from '@tabler/icons-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  STYLE_COLLECTION_FAMILIES,
  STYLE_COLLECTIONS,
} from './styles/collections/styleCollectionDefinitions';
import type { StyleCollection } from './styles/collections/styleCollectionTypes';
import {
  getStyleCollectionFolderImageCandidates,
  getStyleFolderImages,
  type StyleFolderImageCandidate,
} from './styles/collections/styleCollectionFolderImages';
import { getStyleLandingFolder } from '../../lib/installedStylePacks';
import { t, useT } from '../../lib/i18n';
import type { WorkspaceStyleRef } from '../../packages/shared/src/workspaceContracts';
import { useWorkspaceStyleCount } from './useWorkspaceStyleCount';
import { getStyleCollectionTabId } from './styleTabRouting';
import { WORKSPACE_STYLE_COLLECTION_ID, type WorkspaceProjectStyles } from './workspaceStyleScope';
import {
  loadStyleThumbnailPack,
  getStyleThumbnail,
  subscribeStyleThumbnailCatalog,
} from '../../lib/styleThumbnailCatalog';
import { STYLE_RUNTIME_PACK_SUMMARIES } from './stylesData';
import { resolveStyleRuntimePackLoadRequest } from './styleRuntimePackRequirements';
import { STYLE_PACKS_TAB_ID } from './styleTabRouting';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';
import { getStyleCollectionIcon } from './styleNavigationPresentation';
import { getPackIcon } from './stylePackIcons';
import { NoStylePacksNotice } from './NoStylePacksNotice';
import { EmptyState } from '../EmptyState';
import { StyleNavigationTree } from './StyleNavigationTree';
import { StyleFilterCombobox } from './StyleFilterCombobox';

/** Personal collections are Studio's own, so their names follow the interface language. */
function personalCollectionTitle(collection: { id: string; title: string }) {
  if (collection.id === 'favorites') return t('library.favorites');
  if (collection.id === 'my_styles') return t('settings.group.userStyles');
  return collection.title;
}

const FAVORITES_PACK_ID = 'favorites';
const NO_STYLE_REFS: WorkspaceStyleRef[] = [];
const NO_PROJECT_PACKS: WorkspaceProjectStyles['projectPacks'] = [];
const STYLE_NAVIGATION_PREVIEW_DELAY_MS = 150;

interface StyleCollectionsLandingSurfaceProps {
  favoritesCount: number;
  userStyleCount: number;
  isNavigationPanelOpen: boolean;
  getCollectionTabId: (collectionId: string) => string;
  getStyleTabHash: (tabId: string) => string;
  onNavigateToStyleTab: (tabId: string) => void;
  onPrefetchStyleTab?: (tabId: string) => void;
  onToggleNavigationPanel: () => void;
  projectStyles?: WorkspaceProjectStyles;
}

function ProjectStylesEmptyCard({ projectStyles }: { projectStyles: WorkspaceProjectStyles }) {
  const { t } = useT();
  const suggestion = projectStyles.suggestion;
  return (
    <div data-project-styles-empty className="col-span-full min-w-0">
      <EmptyState
        size="compact"
        className="rounded-[var(--wb-radius)]"
        title={t('projectStyles.emptyTitle', { workspace: projectStyles.workspaceName })}
        info={
          suggestion ? t('projectStyles.suggestionHint', { pack: suggestion.packName }) : undefined
        }
        actions={[
          ...(suggestion
            ? [
                {
                  label: t('projectStyles.suggest', { pack: suggestion.packName }),
                  variant: 'default' as const,
                  onClick: projectStyles.openEditor,
                },
              ]
            : []),
          {
            label: t('projectStyles.choose'),
            variant: suggestion ? 'secondary' : 'default',
            onClick: projectStyles.openEditor,
          },
        ]}
      />
    </div>
  );
}

interface StyleFolderCardProps {
  id: string;
  targetId: string;
  title: string;
  description: string;
  countLabel: string;
  countAriaLabel: string;
  eyebrow: string;
  icon?: React.ReactNode;
  sourcePackIds: string[];
  imageCandidates?: StyleFolderImageCandidate[];
  tabHash: string;
  dataAttributes: Record<string, string>;
  isHighlighted: boolean;
  onOpen: () => void;
  onPrefetch?: () => void;
}

interface StyleNavigationItem {
  id: string;
  targetId: string;
  label: string;
  caption: string;
  countLabel: string;
  tabId: string;
  icon: React.ReactNode;
  kind: 'collection' | 'source';
}

interface StyleNavigationSection {
  id: string;
  title: string;
  items: StyleNavigationItem[];
}

function StyleFolderCard({
  id,
  targetId,
  title,
  description,
  countLabel,
  countAriaLabel,
  eyebrow,
  icon,
  sourcePackIds,
  imageCandidates,
  tabHash,
  dataAttributes,
  isHighlighted,
  onOpen,
  onPrefetch,
}: StyleFolderCardProps) {
  const { t } = useT();
  const { cover, files } = useMemo(
    () => getStyleFolderImages({ seedId: id, sourcePackIds, imageCandidates }),
    [id, sourcePackIds, imageCandidates],
  );
  return (
    <Button
      variant="ghost"
      type="button"
      data-style-folder-target={targetId}
      data-style-folder-highlighted={isHighlighted ? 'true' : 'false'}
      data-style-tab-url={`#${tabHash}`}
      aria-label={t('styleBrowser.landing.openNamed', { title })}
      onClick={onOpen}
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      {...dataAttributes}
      className={`style-folder-card catalog-art-card group relative z-0 block aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-[var(--wb-radius)] text-left hover:z-20 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wb-ink)] ${
        isHighlighted ? 'z-30 brightness-[1.08]' : ''
      }`}
    >
      {isHighlighted && (
        <span className="pointer-events-none absolute -inset-2 z-[70] rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] shadow-(--shadow-overlay)" />
      )}
      {files.map((file) => (
        <div
          key={file.id}
          data-style-pack-folder-file={file.id}
          aria-hidden="true"
          className="absolute inset-x-3 top-3 aspect-[3/4] overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] shadow-(--shadow-raised)"
        >
          {file.src ? (
            <img
              src={file.src}
              alt=""
              width={320}
              height={420}
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
            />
          ) : (
            <div className="flex size-full items-center justify-center p-3 text-xs text-[color:var(--wb-muted)]">
              {file.label}
            </div>
          )}
        </div>
      ))}
      <div
        data-style-pack-folder-cover={id}
        className="absolute inset-0 z-10 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] shadow-(--shadow-overlay)"
      >
        {cover.src ? (
          <img
            src={cover.src}
            alt=""
            width={420}
            height={560}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        ) : (
          <div aria-hidden="true" className="style-folder-placeholder">
            {title.trim().charAt(0)}
          </div>
        )}
        <span
          data-style-pack-count={id}
          aria-label={countAriaLabel}
          className="absolute right-2 top-2 rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] px-2 py-1 text-xs"
        >
          {countLabel}
        </span>
        <CatalogCardBackdrop
          interactive={false}
          label={title}
          title={
            <span data-style-pack-card-title={id} className="flex min-w-0 items-center gap-1.5">
              {icon}
              <span className="min-w-0 truncate">{title}</span>
            </span>
          }
        >
          <span className="sr-only">{eyebrow}</span>
          <p>{description}</p>
        </CatalogCardBackdrop>
      </div>
    </Button>
  );
}
function formatLandingFolderLabel(key: string) {
  const rawName = key.includes('__') ? key.slice(key.indexOf('__') + 2) : key;
  return (
    rawName
      .replace(/_/g, ' ')
      .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
      .trim() || key
  );
}

function getLandingFolderImageCandidates(id: string): StyleFolderImageCandidate[] {
  return (getStyleLandingFolder(id)?.imageKeys ?? []).flatMap((key) => {
    const src = getStyleThumbnail(key);
    if (!src) return [];
    return [{ id: key, src, label: formatLandingFolderLabel(key) }];
  });
}

function useStyleLandingThumbnailCatalog() {
  const [revision, setRevision] = useState(0);

  useEffect(() => subscribeStyleThumbnailCatalog(() => setRevision((value) => value + 1)), []);

  useEffect(() => {
    const packIds = resolveStyleRuntimePackLoadRequest({
      isPackLandingOpen: true,
      currentPackId: STYLE_PACKS_TAB_ID,
      activeStyleCollectionId: null,
      activeCollectionSourcePackIds: [],
      isGlobalStyleBrowseTab: false,
      favoritesCount: 0,
      isGlobalStyleSearchActive: false,
      runtimePackIds: STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => pack.id),
      favoritesPackId: FAVORITES_PACK_ID,
      // Collection and source-pack covers both come from installed packs.
      visibleCollectionSourcePackIds: STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => pack.id),
    }).requiredThumbnailPackIds;
    let cancelled = false;
    void (async () => {
      for (let index = 0; index < packIds.length; index += 2) {
        if (cancelled) return;
        await Promise.all(
          packIds.slice(index, index + 2).map((packId) => loadStyleThumbnailPack(packId)),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return revision;
}

/** Styles that installed packs contribute to a collection; 0 hides the collection. */
function getLandingFolderPresetCount(id: string) {
  return getStyleLandingFolder(id)?.presetCount ?? 0;
}

function StyleCollectionCard({
  collection,
  countLabel,
  familyLabel,
  targetId,
  tabId,
  isHighlighted,
  onOpen,
  onPrefetch,
  getStyleTabHash,
  thumbnailRevision,
}: {
  collection: StyleCollection;
  countLabel: string;
  familyLabel: string;
  targetId: string;
  tabId: string;
  isHighlighted: boolean;
  onOpen: () => void;
  onPrefetch?: () => void;
  getStyleTabHash: (tabId: string) => string;
  thumbnailRevision: number;
}) {
  const imageCandidates = useMemo(() => {
    const landingImages = getLandingFolderImageCandidates(collection.id);
    return landingImages.length > 0
      ? landingImages
      : getStyleCollectionFolderImageCandidates(collection);
  }, [collection, thumbnailRevision]);

  return (
    <StyleFolderCard
      id={collection.id}
      targetId={targetId}
      title={personalCollectionTitle(collection)}
      description={collection.description}
      countLabel={countLabel}
      countAriaLabel={t('styleBrowser.landing.countAria', {
        name: personalCollectionTitle(collection),
        count: countLabel,
      })}
      eyebrow={familyLabel}
      sourcePackIds={collection.sourcePackIds}
      imageCandidates={imageCandidates}
      tabHash={getStyleTabHash(tabId)}
      dataAttributes={{ 'data-style-collection-card': collection.id }}
      isHighlighted={isHighlighted}
      onOpen={onOpen}
      onPrefetch={onPrefetch}
    />
  );
}

function SourcePackCard({
  pack,
  targetId,
  getStyleTabHash,
  isHighlighted,
  onOpen,
  onPrefetch,
  thumbnailRevision,
  eyebrow = t('styleBrowser.landing.sourcePack'),
}: {
  eyebrow?: string;
  pack: (typeof STYLE_RUNTIME_PACK_SUMMARIES)[number];
  targetId: string;
  getStyleTabHash: (tabId: string) => string;
  isHighlighted: boolean;
  onOpen: () => void;
  onPrefetch?: () => void;
  thumbnailRevision: number;
}) {
  const { t } = useT();
  const title = pack.cardTitle ?? pack.name;
  const imageCandidates = useMemo(
    () => getLandingFolderImageCandidates(pack.id),
    [pack.id, thumbnailRevision],
  );

  return (
    <StyleFolderCard
      id={pack.id}
      targetId={targetId}
      title={title}
      description={pack.cardDescription ?? pack.description}
      countLabel={`${pack.presetCount}`}
      countAriaLabel={t('styleBrowser.landing.presetsAria', {
        name: pack.name,
        count: pack.presetCount,
      })}
      eyebrow={eyebrow}
      icon={getPackIcon(pack.id, 14)}
      sourcePackIds={[pack.id]}
      imageCandidates={imageCandidates}
      tabHash={getStyleTabHash(pack.id)}
      dataAttributes={{ 'data-style-pack-card': pack.id }}
      isHighlighted={isHighlighted}
      onOpen={onOpen}
      onPrefetch={onPrefetch}
    />
  );
}

function useDemandMountedSection(
  scrollRootRef: React.RefObject<HTMLDivElement | null>,
  forceMount: boolean,
) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [isMounted, setIsMounted] = useState(forceMount);

  useEffect(() => {
    if (forceMount) {
      setIsMounted(true);
      return;
    }
    if (isMounted) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsMounted(true);
      return;
    }

    const section = sectionRef.current;
    const root = scrollRootRef.current;
    if (!section || !root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setIsMounted(true);
        observer.disconnect();
      },
      { root, rootMargin: '360px 0px' },
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, [forceMount, isMounted, scrollRootRef]);

  return { sectionRef, isMounted };
}

function StyleFolderPlaceholder({
  targetId,
  title,
  tabHash,
  dataAttributes,
  isHighlighted,
  onOpen,
}: {
  targetId: string;
  title: string;
  tabHash: string;
  dataAttributes: Record<string, string>;
  isHighlighted: boolean;
  onOpen: () => void;
  onPrefetch?: () => void;
}) {
  const { t } = useT();
  return (
    <Button
      variant="ghost"
      type="button"
      data-style-pack-folder-open="false"
      data-style-folder-target={targetId}
      data-style-folder-highlighted={isHighlighted ? 'true' : 'false'}
      data-style-tab-url={`#${tabHash}`}
      aria-label={t('styleBrowser.landing.openNamed', { title })}
      onClick={onOpen}
      {...dataAttributes}
      className={`group relative z-0 block aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wb-ink)] ${
        isHighlighted ? 'z-30 brightness-[1.08]' : ''
      }`}
    >
      <span className="absolute inset-x-3 bottom-3 truncate text-xs font-semibold text-[color:var(--wb-muted)]">
        {title}
      </span>
    </Button>
  );
}

function StyleCollectionFamilySection({
  family,
  collections,
  activeTargetId,
  scrollRootRef,
  getCollectionTabId,
  getStyleTabHash,
  onNavigateToStyleTab,
  onPrefetchStyleTab,
  thumbnailRevision,
}: {
  family: (typeof STYLE_COLLECTION_FAMILIES)[number];
  collections: StyleCollection[];
  activeTargetId: string | null;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  getCollectionTabId: (collectionId: string) => string;
  getStyleTabHash: (tabId: string) => string;
  onNavigateToStyleTab: (tabId: string) => void;
  onPrefetchStyleTab?: (tabId: string) => void;
  thumbnailRevision: number;
}) {
  const forceMount = collections.some(
    (collection) => activeTargetId === `collection:${collection.id}`,
  );
  const { sectionRef, isMounted } = useDemandMountedSection(scrollRootRef, forceMount);

  return (
    <section
      ref={sectionRef}
      data-style-collection-family={family.id}
      data-style-family-mounted={isMounted ? 'true' : 'false'}
      className="min-w-0"
    >
      <div className="mb-2 flex items-center gap-2">
        <div className="min-w-0">
          <h3 className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
            {family.title}
          </h3>
          <p className="mt-0.5 line-clamp-1 text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-dim)]">
            {family.description}
          </p>
        </div>
        <div className="h-px flex-1 bg-[color:var(--wb-line)]" />
      </div>
      <div className="grid style-folder-grid gap-3">
        {collections.map((collection) => {
          const tabId = getCollectionTabId(collection.id);
          const targetId = `collection:${collection.id}`;
          const sharedProps = {
            targetId,
            isHighlighted: activeTargetId === targetId,
            onOpen: () => onNavigateToStyleTab(tabId),
            onPrefetch: () => onPrefetchStyleTab?.(tabId),
          };

          return isMounted ? (
            <StyleCollectionCard
              key={collection.id}
              {...sharedProps}
              collection={collection}
              countLabel={`${getLandingFolderPresetCount(collection.id)}`}
              familyLabel={family.title}
              tabId={tabId}
              getStyleTabHash={getStyleTabHash}
              thumbnailRevision={thumbnailRevision}
            />
          ) : (
            <StyleFolderPlaceholder
              key={collection.id}
              {...sharedProps}
              title={collection.title}
              tabHash={getStyleTabHash(tabId)}
              dataAttributes={{ 'data-style-collection-card': collection.id }}
            />
          );
        })}
      </div>
    </section>
  );
}

function StyleSourcePacksSection({
  activeTargetId,
  scrollRootRef,
  getStyleTabHash,
  onNavigateToStyleTab,
  onPrefetchStyleTab,
  thumbnailRevision,
}: {
  activeTargetId: string | null;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  getStyleTabHash: (tabId: string) => string;
  onNavigateToStyleTab: (tabId: string) => void;
  onPrefetchStyleTab?: (tabId: string) => void;
  thumbnailRevision: number;
}) {
  const { t } = useT();
  const forceMount = activeTargetId?.startsWith('source:') ?? false;
  const { sectionRef, isMounted } = useDemandMountedSection(scrollRootRef, forceMount);
  return (
    <section
      ref={sectionRef}
      data-style-source-packs-section
      data-style-source-packs-mounted={isMounted ? 'true' : 'false'}
      className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]"
    >
      <div
        data-style-source-packs-summary
        className="flex items-center gap-2 px-3 py-3 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]"
      >
        <Layers width={16} height={16} />
        {t('styleBrowser.landing.sourcePacks')}
        <Button
          variant="secondary"
          type="button"
          className="ml-auto"
          onClick={() => openStudioSettings('styles')}
        >
          {t('styleBrowser.header.managePacks')}
        </Button>
        <span className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 py-1 text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
          {STYLE_RUNTIME_PACK_SUMMARIES.length}
        </span>
      </div>
      <div className="grid style-folder-grid gap-3 border-t border-[color:var(--wb-line)] p-3">
        {STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => {
          const targetId = `source:${pack.id}`;
          const sharedProps = {
            targetId,
            isHighlighted: activeTargetId === targetId,
            onOpen: () => onNavigateToStyleTab(pack.id),
            onPrefetch: () => onPrefetchStyleTab?.(pack.id),
          };
          return isMounted ? (
            <SourcePackCard
              key={pack.id}
              {...sharedProps}
              pack={pack}
              getStyleTabHash={getStyleTabHash}
              thumbnailRevision={thumbnailRevision}
            />
          ) : (
            <StyleFolderPlaceholder
              key={pack.id}
              {...sharedProps}
              title={pack.cardTitle ?? pack.name}
              tabHash={getStyleTabHash(pack.id)}
              dataAttributes={{ 'data-style-pack-card': pack.id }}
            />
          );
        })}
      </div>
    </section>
  );
}

function StyleNavigationPanel({
  sections,
  activeTargetId,
  onPreview,
  onOpen,
  onClose,
}: {
  sections: StyleNavigationSection[];
  activeTargetId: string | null;
  onPreview: (item: StyleNavigationItem) => void;
  onOpen: (tabId: string) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const previewDelayRef = useRef<number | null>(null);

  const cancelDelayedPreview = useCallback(() => {
    if (previewDelayRef.current === null) return;
    window.clearTimeout(previewDelayRef.current);
    previewDelayRef.current = null;
  }, []);

  const scheduleDelayedPreview = useCallback(
    (item: StyleNavigationItem) => {
      cancelDelayedPreview();
      previewDelayRef.current = window.setTimeout(() => {
        previewDelayRef.current = null;
        onPreview(item);
      }, STYLE_NAVIGATION_PREVIEW_DELAY_MS);
    },
    [cancelDelayedPreview, onPreview],
  );

  useEffect(() => cancelDelayedPreview, [cancelDelayedPreview]);

  return (
    <aside className="hidden min-h-0 min-w-0 lg:block" data-style-landing-navigation>
      <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--studio-panel-raised)] shadow-(--edge-highlight)">
        <div className="flex h-(--space-12) shrink-0 items-center justify-between gap-2 border-b border-[color:var(--wb-line)] px-3">
          <div className="min-w-0">
            <p className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {t('workspaces.info.collections')}
            </p>
          </div>
          <Button
            variant="ghost"
            type="button"
            onClick={onClose}
            data-style-landing-navigation-toggle
            aria-label={t('styleBrowser.map.hide')}
            data-tooltip={t('styleBrowser.map.hide')}
            className="flex size-(--control-height-sm) min-h-0 min-w-0 shrink-0 items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <ChevronLeft width={14} height={14} />
          </Button>
        </div>
        <StyleNavigationTree
          label={t('styleBrowser.landing.title')}
          selectedId={null}
          defaultExpandedDepth={1}
          highlightedId={activeTargetId}
          nodes={sections
            .filter((section) => section.items.length > 0)
            .map((section) => ({
              id: section.id,
              label: section.title,
              count: String(section.items.length),
              children: section.items.map((item) => ({
                id: item.targetId,
                label: item.label,
                count: item.countLabel,
                icon: item.icon,
                onActivate: () => {
                  cancelDelayedPreview();
                  onOpen(item.tabId);
                },
                onFocus: () => {
                  cancelDelayedPreview();
                  onPreview(item);
                },
                onPointerEnter: (type) => {
                  if (type !== 'touch') scheduleDelayedPreview(item);
                },
                onPointerLeave: cancelDelayedPreview,
              })),
            }))}
        />
      </div>
    </aside>
  );
}

function buildStyleLandingNavigationSections({
  personalStyleCollections,
  styleCollectionFamilySections,
  projectStyles,
  projectPacks,
  favoritesCount,
  userStyleCount,
  workspaceStyleCountLabel,
  workspaceStyleTabId,
  workspaceStyleTargetId,
  getCollectionTabId,
  t,
}: {
  personalStyleCollections: typeof STYLE_COLLECTIONS;
  styleCollectionFamilySections: Array<{
    family: (typeof STYLE_COLLECTION_FAMILIES)[number];
    collections: typeof STYLE_COLLECTIONS;
  }>;
  projectStyles: StyleCollectionsLandingSurfaceProps['projectStyles'];
  projectPacks: NonNullable<StyleCollectionsLandingSurfaceProps['projectStyles']>['projectPacks'];
  favoritesCount: number;
  userStyleCount: number;
  workspaceStyleCountLabel: string;
  workspaceStyleTabId: string;
  workspaceStyleTargetId: string;
  getCollectionTabId: (collectionId: string) => string;
  t: ReturnType<typeof useT>['t'];
}): StyleNavigationSection[] {
  const personalItems = personalStyleCollections.map((collection) => {
    const isUserStyles = collection.id === 'my_styles';
    const tabId = isUserStyles ? USER_STYLE_PACK_ID : FAVORITES_PACK_ID;
    return {
      id: `collection:${collection.id}`,
      targetId: `collection:${collection.id}`,
      label: personalCollectionTitle(collection),
      caption: t('styleBrowser.landing.personal'),
      countLabel: `${isUserStyles ? userStyleCount : favoritesCount}`,
      tabId,
      icon: getStyleCollectionIcon(collection.icon, 14),
      kind: 'collection',
    } satisfies StyleNavigationItem;
  });

  const collectionSections = styleCollectionFamilySections.map(({ family, collections }) => ({
    id: family.id,
    title: family.title,
    items: collections.map((collection) => ({
      id: `collection:${collection.id}`,
      targetId: `collection:${collection.id}`,
      label: collection.title,
      caption: family.title,
      countLabel: `${getLandingFolderPresetCount(collection.id)}`,
      tabId: getCollectionTabId(collection.id),
      icon: getStyleCollectionIcon(collection.icon, 14),
      kind: 'collection',
    })) satisfies StyleNavigationItem[],
  }));

  const workspaceItems: StyleNavigationItem[] = projectStyles?.collection
    ? [
        {
          id: workspaceStyleTargetId,
          targetId: workspaceStyleTargetId,
          label: projectStyles.collection.title,
          caption: projectStyles.workspaceName,
          countLabel: workspaceStyleCountLabel,
          tabId: workspaceStyleTabId,
          icon: getStyleCollectionIcon(projectStyles.collection.icon, 14),
          kind: 'collection',
        },
      ]
    : [];

  const projectSection: StyleNavigationSection[] =
    projectPacks.length > 0
      ? [
          {
            id: 'projects',
            title: t('projectStyles.family'),
            items: projectPacks.map((pack) => ({
              id: `project:${pack.id}`,
              targetId: `project:${pack.id}`,
              label: pack.cardTitle ?? pack.name,
              caption: t('projectStyles.packEyebrow'),
              countLabel: `${pack.presetCount}`,
              tabId: pack.id,
              icon: getPackIcon(pack.id),
              kind: 'source',
            })),
          },
        ]
      : [];

  return [
    {
      id: 'personal',
      title: t('styleBrowser.landing.personal'),
      items: [...workspaceItems, ...personalItems],
    },
    ...projectSection,
    ...collectionSections,
    {
      id: 'source',
      title: t('styleBrowser.landing.source'),
      items: STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => ({
        id: `source:${pack.id}`,
        targetId: `source:${pack.id}`,
        label: pack.cardTitle ?? pack.name,
        caption: t('styleBrowser.landing.sourcePack'),
        countLabel: `${pack.presetCount}`,
        tabId: pack.id,
        icon: getPackIcon(pack.id),
        kind: 'source',
      })) satisfies StyleNavigationItem[],
    },
  ];
}

export function StyleCollectionsLandingSurface({
  favoritesCount,
  userStyleCount,
  isNavigationPanelOpen,
  getCollectionTabId,
  getStyleTabHash,
  onNavigateToStyleTab,
  onPrefetchStyleTab,
  onToggleNavigationPanel,
  projectStyles,
}: StyleCollectionsLandingSurfaceProps) {
  const { t } = useT();
  const thumbnailRevision = useStyleLandingThumbnailCatalog();
  const workspaceStyleCount = useWorkspaceStyleCount(projectStyles?.scope ?? NO_STYLE_REFS);
  const workspaceStyleCountLabel = workspaceStyleCount === null ? '…' : `${workspaceStyleCount}`;
  const workspaceStyleTabId = getStyleCollectionTabId(WORKSPACE_STYLE_COLLECTION_ID);
  const workspaceStyleTargetId = `collection:${WORKSPACE_STYLE_COLLECTION_ID}`;
  const projectPacks = projectStyles?.projectPacks ?? NO_PROJECT_PACKS;
  const [activeNavigationTargetId, setActiveNavigationTargetId] = useState<string | null>(null);
  const cardsScrollerRef = useRef<HTMLDivElement | null>(null);
  const personalStyleCollections = useMemo(
    () =>
      STYLE_COLLECTIONS.filter(
        (collection) => collection.id === 'my_styles' || collection.id === 'favorites',
      ),
    [],
  );
  const styleCollectionFamilySections = useMemo(() => {
    const navigationCollections = STYLE_COLLECTIONS.filter(
      (collection) =>
        collection.entries.length > 0 &&
        collection.id !== 'my_styles' &&
        collection.familyId !== 'personal',
    );
    return STYLE_COLLECTION_FAMILIES.map((family) => ({
      family,
      collections: navigationCollections.filter(
        (collection) =>
          collection.familyId === family.id && getLandingFolderPresetCount(collection.id) > 0,
      ),
    })).filter((section) => section.collections.length > 0);
  }, []);
  const navigationSections = useMemo(
    () =>
      buildStyleLandingNavigationSections({
        personalStyleCollections,
        styleCollectionFamilySections,
        projectStyles,
        projectPacks,
        favoritesCount,
        userStyleCount,
        workspaceStyleCountLabel,
        workspaceStyleTabId,
        workspaceStyleTargetId,
        getCollectionTabId,
        t,
      }),
    [
      favoritesCount,
      getCollectionTabId,
      personalStyleCollections,
      projectPacks,
      projectStyles,
      styleCollectionFamilySections,
      t,
      userStyleCount,
      workspaceStyleCountLabel,
      workspaceStyleTabId,
      workspaceStyleTargetId,
    ],
  );

  const previewNavigationItem = useCallback(
    (item: StyleNavigationItem) => {
      setActiveNavigationTargetId(item.targetId);
      onPrefetchStyleTab?.(item.tabId);
    },
    [onPrefetchStyleTab],
  );

  const personalStyles = (
    <PersonalStyleCollectionsSection
      projectStyles={projectStyles}
      personalStyleCollections={personalStyleCollections}
      workspaceStyleCountLabel={workspaceStyleCountLabel}
      workspaceStyleTargetId={workspaceStyleTargetId}
      workspaceStyleTabId={workspaceStyleTabId}
      userStyleCount={userStyleCount}
      favoritesCount={favoritesCount}
      activeNavigationTargetId={activeNavigationTargetId}
      getStyleTabHash={getStyleTabHash}
      onNavigateToStyleTab={onNavigateToStyleTab}
      thumbnailRevision={thumbnailRevision}
    />
  );

  // Without packs there is nothing to browse or map: one notice, then the person's own styles.
  if (STYLE_RUNTIME_PACK_SUMMARIES.length === 0) {
    const hasOwnStyles = userStyleCount + favoritesCount > 0 || Boolean(projectStyles?.collection);
    return (
      <div
        data-style-landing-without-packs
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto px-4 py-3 custom-scrollbar sm:px-5 2xl:px-6"
      >
        {hasOwnStyles ? (
          <>
            <div className="shrink-0">
              <NoStylePacksNotice compact />
            </div>
            {personalStyles}
          </>
        ) : (
          <NoStylePacksNotice />
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-3 pb-4 sm:px-5 sm:pt-3 sm:pb-5 2xl:px-6">
      <div
        className={`mb-3 shrink-0 flex flex-col gap-2 ${isNavigationPanelOpen ? 'lg:hidden' : ''}`}
      >
        <StyleFilterCombobox
          className={`styles-catalog-map-select ${isNavigationPanelOpen ? 'lg:hidden' : ''}`}
          label={t('styleBrowser.landing.browse')}
          value={null}
          options={navigationSections.flatMap((section) =>
            section.items.map((item) => ({
              value: item.tabId,
              label: item.label,
              description:
                item.kind === 'source'
                  ? t('styleBrowser.landing.sourcePack')
                  : t('styleBrowser.landing.collectionIn', { title: section.title }),
              count: item.countLabel,
              icon: item.icon,
            })),
          )}
          onChange={onNavigateToStyleTab}
        />
      </div>

      <div
        className={`style-landing-layout grid min-h-0 min-w-0 flex-1 gap-4 overflow-hidden ${
          isNavigationPanelOpen
            ? 'lg:grid-cols-[260px_minmax(0,1fr)]'
            : 'lg:grid-cols-[40px_minmax(0,1fr)]'
        }`}
      >
        {isNavigationPanelOpen ? (
          <StyleNavigationPanel
            sections={navigationSections}
            activeTargetId={activeNavigationTargetId}
            onPreview={previewNavigationItem}
            onOpen={onNavigateToStyleTab}
            onClose={onToggleNavigationPanel}
          />
        ) : (
          <aside
            data-style-landing-navigation-rail
            className="hidden min-h-0 min-w-0 items-start justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]/70 p-1.5 lg:flex"
          >
            <Button
              variant="ghost"
              type="button"
              onClick={onToggleNavigationPanel}
              data-style-landing-navigation-toggle
              aria-label={t('styleBrowser.map.show')}
              data-tooltip={t('styleBrowser.map.show')}
              className="flex size-(--control-height-sm) min-h-0 min-w-0 items-center justify-center rounded-[var(--wb-radius)] text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
            >
              <ChevronRight width={14} height={14} />
            </Button>
          </aside>
        )}

        <div
          ref={cardsScrollerRef}
          data-style-card-scroll-root
          className="min-h-0 min-w-0 overflow-y-auto overflow-x-hidden pr-1 custom-scrollbar"
        >
          <div className="flex min-w-0 flex-col gap-5 pb-16">
            {personalStyles}

            {projectPacks.length > 0 ? (
              <ProjectStylePacksSection
                projectPacks={projectPacks}
                activeNavigationTargetId={activeNavigationTargetId}
                getStyleTabHash={getStyleTabHash}
                onNavigateToStyleTab={onNavigateToStyleTab}
                onPrefetchStyleTab={onPrefetchStyleTab}
                thumbnailRevision={thumbnailRevision}
              />
            ) : null}

            {styleCollectionFamilySections.map(({ family, collections }) => (
              <StyleCollectionFamilySection
                key={family.id}
                family={family}
                collections={collections}
                activeTargetId={activeNavigationTargetId}
                scrollRootRef={cardsScrollerRef}
                getCollectionTabId={getCollectionTabId}
                getStyleTabHash={getStyleTabHash}
                onNavigateToStyleTab={onNavigateToStyleTab}
                onPrefetchStyleTab={onPrefetchStyleTab}
                thumbnailRevision={thumbnailRevision}
              />
            ))}

            <StyleSourcePacksSection
              activeTargetId={activeNavigationTargetId}
              scrollRootRef={cardsScrollerRef}
              getStyleTabHash={getStyleTabHash}
              onNavigateToStyleTab={onNavigateToStyleTab}
              onPrefetchStyleTab={onPrefetchStyleTab}
              thumbnailRevision={thumbnailRevision}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function PersonalStyleCollectionsSection({
  projectStyles,
  personalStyleCollections,
  workspaceStyleCountLabel,
  workspaceStyleTargetId,
  workspaceStyleTabId,
  userStyleCount,
  favoritesCount,
  activeNavigationTargetId,
  getStyleTabHash,
  onNavigateToStyleTab,
  thumbnailRevision,
}: {
  projectStyles: StyleCollectionsLandingSurfaceProps['projectStyles'];
  personalStyleCollections: typeof STYLE_COLLECTIONS;
  workspaceStyleCountLabel: string;
  workspaceStyleTargetId: string;
  workspaceStyleTabId: string;
  userStyleCount: number;
  favoritesCount: number;
  activeNavigationTargetId: string | null;
  getStyleTabHash: (tabId: string) => string;
  onNavigateToStyleTab: (tabId: string) => void;
  thumbnailRevision: number;
}) {
  const { t } = useT();
  return (
    <section data-style-collection-family="personal" className="min-w-0">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
          {t('styleBrowser.landing.personal')}
        </h3>
        <div className="h-px flex-1 bg-[color:var(--wb-line)]" />
        {projectStyles?.collection ? (
          <Button
            variant="secondary"
            type="button"
            data-project-styles-edit
            onClick={projectStyles.openEditor}
            className=" shrink-0 rounded px-2 py-1 text-[length:var(--wbp-label)]"
          >
            {t('projectStyles.edit')}
          </Button>
        ) : null}
      </div>
      <div className="grid style-folder-grid items-start gap-3">
        {projectStyles && !projectStyles.collection && STYLE_RUNTIME_PACK_SUMMARIES.length ? (
          <ProjectStylesEmptyCard projectStyles={projectStyles} />
        ) : null}
        {projectStyles?.collection ? (
          <StyleCollectionCard
            collection={projectStyles.collection}
            countLabel={workspaceStyleCountLabel}
            familyLabel={projectStyles.workspaceName}
            targetId={workspaceStyleTargetId}
            tabId={workspaceStyleTabId}
            isHighlighted={activeNavigationTargetId === workspaceStyleTargetId}
            getStyleTabHash={getStyleTabHash}
            onOpen={() => onNavigateToStyleTab(workspaceStyleTabId)}
            thumbnailRevision={thumbnailRevision}
          />
        ) : null}
        {personalStyleCollections.map((collection) => {
          const isUserStyles = collection.id === 'my_styles';
          const count = isUserStyles ? userStyleCount : favoritesCount;
          if (count === 0) return null;
          const tabId = isUserStyles ? USER_STYLE_PACK_ID : FAVORITES_PACK_ID;
          const targetId = `collection:${collection.id}`;
          return (
            <StyleCollectionCard
              key={collection.id}
              collection={collection}
              countLabel={`${count}`}
              familyLabel={t('styleBrowser.landing.personal')}
              targetId={targetId}
              tabId={tabId}
              isHighlighted={activeNavigationTargetId === targetId}
              getStyleTabHash={getStyleTabHash}
              onOpen={() => onNavigateToStyleTab(tabId)}
              thumbnailRevision={thumbnailRevision}
            />
          );
        })}
      </div>
    </section>
  );
}

function ProjectStylePacksSection({
  projectPacks,
  activeNavigationTargetId,
  getStyleTabHash,
  onNavigateToStyleTab,
  onPrefetchStyleTab,
  thumbnailRevision,
}: {
  projectPacks: NonNullable<StyleCollectionsLandingSurfaceProps['projectStyles']>['projectPacks'];
  activeNavigationTargetId: string | null;
  getStyleTabHash: (tabId: string) => string;
  onNavigateToStyleTab: (tabId: string) => void;
  onPrefetchStyleTab?: (tabId: string) => void;
  thumbnailRevision: number;
}) {
  const { t } = useT();
  return (
    <section data-style-collection-family="projects" className="min-w-0">
      <div className="mb-2 flex items-center gap-2">
        <div className="min-w-0">
          <h3 className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
            {t('projectStyles.family')}
          </h3>
          <p className="mt-0.5 line-clamp-1 text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-dim)]">
            {t('projectStyles.familyDescription')}
          </p>
        </div>
        <div className="h-px flex-1 bg-[color:var(--wb-line)]" />
      </div>
      <div className="grid style-folder-grid gap-3">
        {projectPacks.map((pack) => (
          <SourcePackCard
            key={pack.id}
            pack={pack}
            eyebrow={t('projectStyles.packEyebrow')}
            targetId={`project:${pack.id}`}
            isHighlighted={activeNavigationTargetId === `project:${pack.id}`}
            getStyleTabHash={getStyleTabHash}
            onOpen={() => onNavigateToStyleTab(pack.id)}
            onPrefetch={() => onPrefetchStyleTab?.(pack.id)}
            thumbnailRevision={thumbnailRevision}
          />
        ))}
      </div>
    </section>
  );
}
