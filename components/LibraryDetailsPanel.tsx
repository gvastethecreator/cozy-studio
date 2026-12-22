import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowsMaximize as OpenViewer,
  IconHistory as ClockRotateRight,
  IconCopy as Copy,
  IconDots as Dots,
  IconDownload as Download,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconLayoutColumns as ViewColumns2,
  IconPhoto as Photo,
  IconTrash as Trash2,
  IconX as Xmark,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import type { GeneratedImageWithConfig, ImageGenerationConfig, Workspace } from '../types';
import { formatBytes, formatDate, useT } from '../lib/i18n';
import { libraryCardTitle } from '../lib/libraryCardTitle';
import { prefersReducedMotion } from '../lib/motionPreference';
import { ProviderBadge } from './ProviderBadge';
import { imageProvider, providerBadgeInfo } from '../lib/providerBrand';
import { tagChipProps } from '../lib/tagColor';
import { isSourceTag } from '../lib/sourceTags';
import { CarouselImageDetails } from './CarouselImageDetails';
import { isPromptPending, usePromptImage } from '../hooks/usePromptImage';
import { COMPARE_MAX_IMAGES } from './ImageComparison';
import Tooltip from './StudioTooltip';
import type { BatchAction } from './ui/batch-actions-bar';
import { Menu, MenuContent, MenuItem, MenuTrigger } from './ui/menu';

/** Matches the panel's exit in studio-panel.css. */
const EXIT_MS = 220;
const REDUCED_EXIT_MS = 120;
const MOSAIC_LIMIT = 6;
const TAG_LIMIT = 12;

type Count = { name: string; count: number; provider?: ReturnType<typeof imageProvider> };

function bumpCount(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function finishCounts(map: Map<string, number>): Count[] {
  return [...map]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** What a multi-image selection has in common, from the entries this window has loaded. */
export function summarizeLibrarySelection(
  images: readonly GeneratedImageWithConfig[],
  workspaceName: (id: string) => string,
) {
  let totalBytes = 0;
  let favorites = 0;
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  const workspaces = new Map<string, number>();
  const sources = new Map<string, Count>();
  const importSources = new Map<string, number>();
  const formats = new Map<string, number>();
  const tags = new Map<string, number>();
  const collections = new Map<string, number>();

  for (let i = 0; i < images.length; i += 1) {
    const image = images[i];
    totalBytes += image.fileSizeBytes ?? 0;
    if (image.isFavorite) favorites += 1;
    if (Number.isFinite(image.createdAt)) {
      if (image.createdAt < first) first = image.createdAt;
      if (image.createdAt > last) last = image.createdAt;
    }
    bumpCount(workspaces, workspaceName(image.workspaceId || 'default'));
    if (image.providerId) {
      const { label, makerId } = providerBadgeInfo(
        image.providerId,
        image.providerModel,
        image.providerLabel,
      );
      const key = `${image.providerId}:${makerId ?? ''}`;
      const source = sources.get(key);
      if (source) source.count++;
      else sources.set(key, { name: label, count: 1, provider: imageProvider(image) });
    }
    if (image.importedFrom) bumpCount(importSources, image.importedFrom.label);
    const format = image.mimeType?.split('/')[1]?.replace('+xml', '').toUpperCase();
    if (format) bumpCount(formats, format);
    const imageTags = image.tags;
    if (imageTags?.length) {
      for (let t = 0; t < imageTags.length; t += 1) {
        const tag = imageTags[t];
        if (!isSourceTag(tag, imageTags)) bumpCount(tags, tag);
      }
    }
    const colNames = image.collectionNames;
    if (colNames?.length) {
      for (let c = 0; c < colNames.length; c += 1) bumpCount(collections, colNames[c]);
    }
  }

  return {
    totalBytes,
    favorites,
    created: Number.isFinite(first) ? { first, last } : null,
    workspaces: finishCounts(workspaces),
    sources: [...sources.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    ),
    importSources: finishCounts(importSources),
    formats: finishCounts(formats),
    tags: finishCounts(tags),
    collections: finishCounts(collections),
  };
}

/** The values a selection holds. The counts show only when there is more than one value. */
function CountList({ counts }: { counts: Count[] }) {
  return counts.map(({ name, count, provider }, index) => (
    <React.Fragment key={provider ? `${provider.providerId}:${name}` : name}>
      {index > 0 ? ' · ' : null}
      {provider ? <ProviderBadge {...provider} group /> : name}
      {counts.length > 1 ? <span className="studio-panel-count"> {count}</span> : null}
    </React.Fragment>
  ));
}

export interface LibraryDetailsPanelProps {
  /** A selection exists. The panel keeps its last content while it closes. */
  open: boolean;
  images: GeneratedImageWithConfig[];
  selectedCount: number;
  isTrash: boolean;
  workspaceId: string;
  workspacesById: ReadonlyMap<string, Workspace>;
  tagColors: ReadonlyMap<string, string | null>;
  /** The Library selection actions, the same ones the floating bar offers. */
  actions: BatchAction[];
  busyMessage: string | null;
  canCompare: boolean;
  canConvert: boolean;
  onAction: (id: string) => void;
  onClose: () => void;
  onOpenImage: (image: GeneratedImageWithConfig, rect: DOMRect) => void;
  onToggleFavorite: (id: string) => void;
  onLoadConfig: (config: ImageGenerationConfig) => void;
  /** Focus goes back to the grid when the panel closes with focus inside it. */
  onReturnFocus: () => void;
}

/**
 * The Library's details panel: one image shows its preview and the viewer's details; several show
 * what they share and the selection actions. It docks beside the grid and replaces the floating
 * action bar while it is on.
 */
export const LibraryDetailsPanel = React.memo(function LibraryDetailsPanel(
  props: LibraryDetailsPanelProps,
) {
  const { open, onReturnFocus } = props;
  const { t } = useT();
  const rootRef = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  // While it closes, the panel keeps the selection it showed.
  const [shown, setShown] = useState({ images: props.images, count: props.selectedCount });
  if (open && (shown.images !== props.images || shown.count !== props.selectedCount))
    setShown({ images: props.images, count: props.selectedCount });

  useEffect(() => {
    if (open || !mounted) return;
    const timer = window.setTimeout(
      () => setMounted(false),
      prefersReducedMotion() ? REDUCED_EXIT_MS : EXIT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [mounted, open]);

  useLayoutEffect(() => {
    if (open) return;
    if (rootRef.current?.contains(document.activeElement)) onReturnFocus();
  }, [onReturnFocus, open]);

  if (!mounted) return null;
  const single = shown.count === 1 && shown.images.length === 1 ? shown.images[0]! : null;

  return (
    <section
      ref={rootRef}
      className="studio-panel library-details-panel"
      data-state={open ? 'open' : 'closed'}
      aria-label={t('library.panel.label')}
      inert={!open}
    >
      {single ? (
        <SingleImageDetails {...props} image={single} />
      ) : (
        <SelectionSummary {...props} images={shown.images} selectedCount={shown.count} />
      )}
    </section>
  );
});

function PanelHeader({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const { t } = useT();
  return (
    <header className="studio-panel-header">
      <h2 className="studio-panel-title" data-tooltip={title}>
        {title}
      </h2>
      <div className="studio-panel-tools">
        {children}
        <Tooltip content={t('library.batch.clear')} position="bottom">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="studio-panel-icon"
            aria-label={t('library.batch.clear')}
            onClick={onClose}
          >
            <Xmark width={16} height={16} aria-hidden="true" />
          </Button>
        </Tooltip>
      </div>
    </header>
  );
}

function SingleImageDetails({
  image: selectedImage,
  isTrash,
  workspaceId,
  actions,
  busyMessage,
  canConvert,
  onAction,
  onClose,
  onOpenImage,
  onToggleFavorite,
  onLoadConfig,
}: LibraryDetailsPanelProps & { image: GeneratedImageWithConfig }) {
  const image = usePromptImage(selectedImage, true);
  const { t } = useT();
  const previewRef = useRef<HTMLDivElement>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  useEffect(() => setCopiedPrompt(false), [image.id]);
  useEffect(() => {
    if (!copiedPrompt) return;
    const timer = window.setTimeout(() => setCopiedPrompt(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedPrompt]);

  const openViewer = () => {
    const rect = previewRef.current?.getBoundingClientRect() ?? new DOMRect();
    onOpenImage(image, rect);
  };
  const busy = Boolean(busyMessage);
  const prompt = image.config.prompt;
  const favorite = Boolean(image.isFavorite);
  const restore = actions.find((action) => action.id === 'restore');
  const purge = actions.find((action) => action.id === 'purge');
  // Organize, export and Trash have their own places; the rest sit in the footer's menu.
  const moreActions = actions.filter(
    (action) =>
      ['move', 'rename'].includes(action.id) ||
      action.id.startsWith('ext|') ||
      action.id.startsWith('view|'),
  );

  return (
    <>
      <PanelHeader title={libraryCardTitle(image)} onClose={onClose}>
        <Tooltip content={t('library.panel.open')} position="bottom">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="studio-panel-icon"
            aria-label={t('library.panel.open')}
            onClick={openViewer}
          >
            <OpenViewer width={16} height={16} aria-hidden="true" />
          </Button>
        </Tooltip>
      </PanelHeader>
      <div className="studio-panel-body">
        <div
          ref={previewRef}
          className="studio-panel-preview"
          onDoubleClick={openViewer}
          data-tooltip={t('library.panel.cardHint')}
        >
          <img src={image.thumbnail || image.src} alt="" decoding="async" draggable={false} />
        </div>
        <CarouselImageDetails
          key={image.id}
          image={image}
          idPrefix="library"
          className="studio-panel-details"
          workspaceId={image.workspaceId || (workspaceId === '@all' ? 'default' : workspaceId)}
          readOnly={isTrash}
          copiedPrompt={copiedPrompt}
          onCopyPrompt={() => {
            if (prompt)
              void navigator.clipboard.writeText(prompt).then(() => setCopiedPrompt(true));
          }}
          favorite={
            isTrash ? null : (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-pressed={favorite}
                aria-label={favorite ? t('viewer.removeFavorite') : t('viewer.addFavorite')}
                className="viewer-favorite"
                data-active={favorite || undefined}
                onClick={() => onToggleFavorite(image.id)}
              >
                {favorite ? (
                  <HeartSolid width={16} height={16} aria-hidden="true" />
                ) : (
                  <Heart width={16} height={16} aria-hidden="true" />
                )}
                {t('viewer.favorite')}
              </Button>
            )
          }
          promptActions={
            isTrash ? null : (
              <div className="viewer-prompt-actions">
                <Button
                  type="button"
                  variant="secondary"
                  className="viewer-wide"
                  disabled={isPromptPending(image)}
                  onClick={() => onLoadConfig(image.config)}
                >
                  <ClockRotateRight width={16} height={16} aria-hidden="true" />
                  {t('viewer.reusePrompt')}
                </Button>
              </div>
            )
          }
          exportActions={
            <div className="viewer-button-row">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                aria-label={t('viewer.downloadImage')}
                onClick={() => onAction('export')}
              >
                <Download width={15} height={15} aria-hidden="true" />
                {t('imageMenu.download')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                aria-label={t('viewer.copyImage')}
                onClick={() => onAction('copy')}
              >
                <Copy width={15} height={15} aria-hidden="true" />
                {t('viewer.copyShort')}
              </Button>
              {canConvert && !isTrash ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => onAction('convert')}
                >
                  <Photo width={15} height={15} aria-hidden="true" />
                  {t('viewer.convertShort')}
                </Button>
              ) : null}
            </div>
          }
          footer={
            <footer className="studio-panel-footer">
              {isTrash ? (
                <div className="viewer-button-row">
                  {restore ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() => onAction('restore')}
                    >
                      {restore.icon}
                      {t('library.trash.restore')}
                    </Button>
                  ) : null}
                  {purge ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="viewer-danger-quiet"
                      disabled={busy}
                      onClick={() => onAction('purge')}
                    >
                      {purge.icon}
                      {t('library.trash.deletePermanently')}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    className="viewer-danger-quiet"
                    disabled={busy}
                    onClick={() => onAction('archive')}
                  >
                    <Trash2 width={15} height={15} aria-hidden="true" />
                    {t('viewer.moveToTrash')}
                  </Button>
                  <Menu modal={false}>
                    <MenuTrigger
                      render={<Button variant="ghost" size="sm" />}
                      type="button"
                      aria-label={t('viewer.moreActions')}
                      disabled={busy}
                    >
                      <Dots width={16} height={16} aria-hidden="true" />
                      {t('viewer.more')}
                    </MenuTrigger>
                    <MenuContent side="top" align="end" className="w-60 p-1.5">
                      {moreActions.map((action) => (
                        <MenuItem
                          key={action.id}
                          disabled={action.disabled}
                          onClick={() => onAction(action.id)}
                        >
                          {action.icon}
                          <span className="truncate">{action.label}</span>
                        </MenuItem>
                      ))}
                    </MenuContent>
                  </Menu>
                </>
              )}
            </footer>
          }
        />
      </div>
    </>
  );
}

function SelectionSummary({
  images,
  selectedCount,
  workspacesById,
  tagColors,
  actions,
  busyMessage,
  canCompare,
  canConvert,
  isTrash,
  onAction,
  onClose,
}: LibraryDetailsPanelProps) {
  const { t } = useT();
  const summary = useMemo(
    () => summarizeLibrarySelection(images, (id) => workspacesById.get(id)?.name ?? id),
    [images, workspacesById],
  );
  const busy = Boolean(busyMessage);
  const regular = actions.filter((action) => !action.destructive);
  const destructive = actions.filter((action) => action.destructive);
  const hiddenThumbs = Math.max(0, selectedCount - MOSAIC_LIMIT);
  const dateLine = summary.created
    ? [summary.created.first, summary.created.last]
        .map((value) => formatDate(value, { year: 'numeric', month: 'short', day: 'numeric' }))
        .filter((value, index, all) => all.indexOf(value) === index)
        .join(' – ')
    : null;
  const countRow = (counts: Count[]) => (counts.length > 0 ? <CountList counts={counts} /> : null);
  const rows: [string, React.ReactNode][] = [
    [t('library.panel.workspaces'), countRow(summary.workspaces)],
    [t('library.row.source'), countRow(summary.sources)],
    [t('viewer.details.importSource'), countRow(summary.importSources)],
    [t('library.panel.formats'), countRow(summary.formats)],
    [t('library.panel.size'), summary.totalBytes > 0 ? formatBytes(summary.totalBytes) : null],
    [t('library.row.created'), dateLine],
    [t('library.panel.favorites'), summary.favorites > 0 ? String(summary.favorites) : null],
  ];

  return (
    <>
      <PanelHeader
        title={t('library.batch.count', { count: String(selectedCount) })}
        onClose={onClose}
      />
      <div className="studio-panel-body">
        <div className="studio-panel-mosaic" aria-hidden="true">
          {images.slice(0, MOSAIC_LIMIT).map((image, index) => (
            <span key={image.id} className="studio-panel-mosaic-cell">
              <img src={image.thumbnail || image.src} alt="" decoding="async" draggable={false} />
              {index === MOSAIC_LIMIT - 1 && hiddenThumbs > 0 ? (
                <span className="studio-panel-mosaic-more">+{hiddenThumbs + 1}</span>
              ) : null}
            </span>
          ))}
        </div>
        {images.length < selectedCount ? (
          <p className="viewer-empty">
            {t('library.panel.partial', { count: String(images.length) })}
          </p>
        ) : null}
        <dl className="studio-panel-facts">
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
        {!isTrash && (summary.tags.length > 0 || summary.collections.length > 0) ? (
          <section className="viewer-section" aria-labelledby="library-summary-organize">
            <h3 id="library-summary-organize">{t('viewer.section.organize')}</h3>
            {summary.tags.length > 0 ? (
              <div
                className="viewer-organize-group"
                role="group"
                aria-label={t('viewer.details.tags')}
              >
                <span className="viewer-organize-label">{t('viewer.details.tags')}</span>
                <div className="viewer-chips">
                  {summary.tags.slice(0, TAG_LIMIT).map(({ name, count }) => (
                    <span key={name} className="viewer-chip" {...tagChipProps(tagColors.get(name))}>
                      #{name}
                      <span className="studio-panel-count">{count}</span>
                    </span>
                  ))}
                  {summary.tags.length > TAG_LIMIT ? (
                    <span className="viewer-chip is-quiet">+{summary.tags.length - TAG_LIMIT}</span>
                  ) : null}
                </div>
              </div>
            ) : null}
            {summary.collections.length > 0 ? (
              <div
                className="viewer-organize-group"
                role="group"
                aria-label={t('viewer.details.collections')}
              >
                <span className="viewer-organize-label">{t('viewer.details.collections')}</span>
                <div className="viewer-chips">
                  {summary.collections.map(({ name, count }) => (
                    <span key={name} className="viewer-chip">
                      📁 {name}
                      <span className="studio-panel-count">{count}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
        <section className="viewer-section" aria-labelledby="library-summary-actions">
          <h3 id="library-summary-actions">{t('library.panel.actions')}</h3>
          {busyMessage ? (
            <p role="status" className="viewer-empty">
              {busyMessage}
            </p>
          ) : null}
          <div className="studio-panel-actions">
            {regular.map((action) => (
              <Button
                key={action.id}
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || action.disabled}
                onClick={() => onAction(action.id)}
              >
                {action.icon}
                <span className="truncate">{action.label}</span>
              </Button>
            ))}
            {canCompare && !isTrash ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || selectedCount > COMPARE_MAX_IMAGES}
                onClick={() => onAction('compare')}
              >
                <ViewColumns2 width={16} height={16} aria-hidden="true" />
                <span className="truncate">
                  {selectedCount > COMPARE_MAX_IMAGES
                    ? t('library.compareLimit', { count: String(COMPARE_MAX_IMAGES) })
                    : t('library.compare')}
                </span>
              </Button>
            ) : null}
            {canConvert && !isTrash ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => onAction('convert')}
              >
                <Photo width={16} height={16} aria-hidden="true" />
                <span className="truncate">{t('imageMenu.convert')}</span>
              </Button>
            ) : null}
          </div>
        </section>
      </div>
      {destructive.length > 0 ? (
        <footer className="studio-panel-footer">
          {destructive.map((action) => (
            <Button
              key={action.id}
              type="button"
              variant="ghost"
              size="sm"
              className="viewer-danger-quiet"
              disabled={busy || action.disabled}
              onClick={() => onAction(action.id)}
            >
              {action.icon}
              {action.label}
            </Button>
          ))}
        </footer>
      ) : null}
    </>
  );
}
