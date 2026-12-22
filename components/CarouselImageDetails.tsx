import { ProviderBadge } from './ProviderBadge';
import { imageProvider } from '../lib/providerBrand';
import { ExtensionActionButtons } from './extensions/ViewActions';
import { Button } from '@/components/ui/button';
import React, { useEffect, useState } from 'react';
import {
  IconCopy as Copy,
  IconCheck as Check,
  IconMapPin as MapPin,
  IconMapPinFilled as MapPinFilled,
  IconPencil as Pencil,
  IconPlus as Plus,
} from '@tabler/icons-react';
import type { GeneratedImageWithConfig } from '../types';
import { formatAntigravityModelLabel } from '../packages/shared/src/antigravityUsage';
import {
  getGoogleImageModelOption,
  isGoogleImageModel,
} from '../packages/shared/src/googleImageContract';
import { useCatalogOrganization } from '../hooks/useCatalogOrganization';
import {
  getCatalogCollectionSelection,
  setCatalogFolderCollection,
} from '../services/studio-api/catalog';
import type { CatalogCollectionSelection } from '../packages/shared/src';
import { ImageOrganizationPicker } from './ImageOrganizationPicker';
import { isSourceTag } from '../lib/sourceTags';
import { tagChipProps } from '../lib/tagColor';
import { formatBytes, formatDateTime, useT } from '../lib/i18n';
import { readAppliedStyles } from '../utils/catalogImageGenerationConfig';
import { DerivedFromLink } from './DerivedFromLink';
import { ModelDetailsSection } from './model/ModelDetailsSection';
import { isPromptPending } from '../hooks/usePromptImage';

/** A prompt longer than this starts folded, with a button to show the rest. */
const FOLDED_PROMPT_LENGTH = 320;
/** A list entry cuts its prompt near this length. */
const PROMPT_EXCERPT_LENGTH = 200;

function readModel(image: GeneratedImageWithConfig) {
  const rawModel =
    image.providerModel ??
    (image.providerId === 'google'
      ? image.config.googleImageModel
      : image.providerId === 'antigravity'
        ? image.config.antigravityModel
        : image.providerId === 'chatgpt'
          ? image.config.codexImageModel
          : null) ??
    null;
  if (!rawModel) return null;
  if (image.providerId === 'google' && isGoogleImageModel(rawModel))
    return getGoogleImageModelOption(rawModel).displayName;
  if (image.providerId === 'antigravity') return formatAntigravityModelLabel(rawModel);
  return rawModel;
}

/** The height the tag and collection editor can need. */
const EDITOR_ROOM = 360;

function OrganizeEditor({
  kind,
  image,
  workspaceId,
  empty,
  onSaved,
}: {
  kind: 'tag' | 'collection';
  image: GeneratedImageWithConfig;
  workspaceId: string;
  /** Nothing is set yet: the button adds the first one. */
  empty: boolean;
  onSaved: () => void;
}) {
  const { t } = useT();
  const name = kind === 'tag' ? t('viewer.details.editTags') : t('viewer.details.editCollections');
  // The list of every tag or collection is only built when the user opens it.
  const [open, setOpen] = useState(false);
  return (
    <details
      className="viewer-organize-edit"
      onKeyDown={(event) => {
        const editor = event.currentTarget;
        if (event.key !== 'Escape' || !editor.open || event.defaultPrevented) return;
        // Escape leaves the editor first, not the whole viewer.
        event.preventDefault();
        event.stopPropagation();
        editor.open = false;
        editor.querySelector('summary')?.focus();
      }}
      onToggle={(event) => {
        // Near the panel's end the editor opens upwards, so it is never cut.
        const editor = event.currentTarget;
        setOpen(editor.open);
        const row = editor.getBoundingClientRect();
        const panel = (
          editor.closest('.library-details-panel') ?? editor.closest('aside')
        )?.getBoundingClientRect();
        const below = Math.min(panel?.bottom ?? Infinity, window.innerHeight) - row.bottom;
        const above = row.top - Math.max(panel?.top ?? 0, 0);
        editor.dataset.side = below < EDITOR_ROOM && above > below ? 'top' : 'bottom';
      }}
    >
      <summary aria-label={name} data-tooltip={empty ? undefined : name}>
        {empty ? (
          <>
            <Plus width={14} height={14} aria-hidden="true" />
            {t('viewer.details.add')}
          </>
        ) : (
          <Pencil width={14} height={14} aria-hidden="true" />
        )}
      </summary>
      <div role="menu" className="viewer-organize-popover" aria-label={name}>
        {open ? (
          <ImageOrganizationPicker
            key={`${image.id}-${kind}`}
            kind={kind}
            workspaceId={workspaceId}
            images={[image]}
            onSaved={onSaved}
          />
        ) : null}
      </div>
    </details>
  );
}

/**
 * The Inspector beside the image: what the image is, then what to do with it, in task order.
 * The viewer passes the actions; this panel owns the facts, the prompt, organization and the
 * technical details.
 */
export function CarouselImageDetails({
  image,
  hidden,
  workspaceId,
  onCopyPrompt,
  copiedPrompt,
  readOnly = false,
  banner,
  favorite,
  promptActions,
  exportActions,
  footer,
  children,
  idPrefix = 'viewer',
  className,
}: {
  image: GeneratedImageWithConfig;
  hidden?: boolean;
  workspaceId: string;
  onCopyPrompt?: () => void;
  copiedPrompt?: boolean;
  /** A trashed image shows its organization but cannot change it. */
  readOnly?: boolean;
  banner?: React.ReactNode;
  favorite?: React.ReactNode;
  promptActions?: React.ReactNode;
  exportActions?: React.ReactNode;
  footer?: React.ReactNode;
  /** Sections between the prompt and the organization, such as Keep creating. */
  children?: React.ReactNode;
  /** Keeps element ids unique when the Library panel and the viewer show details at once. */
  idPrefix?: string;
  className?: string;
}) {
  const { t, language } = useT();
  const {
    tags,
    collections: availableCollections,
    refresh,
  } = useCatalogOrganization(workspaceId, !hidden);
  const [loadedCollections, setLoadedCollections] = useState<{
    imageId: string;
    items: CatalogCollectionSelection[];
  } | null>(null);
  const [collectionError, setCollectionError] = useState('');
  const [folderError, setFolderError] = useState('');
  const [movingFolder, setMovingFolder] = useState(false);
  const [revision, setRevision] = useState(0);
  const [promptOpen, setPromptOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => {
    setPromptOpen(false);
    setFolderError('');
    setCopiedId(false);
    setCopyStatus('');
  }, [image.id]);
  useEffect(() => {
    if (hidden) return;
    let cancelled = false;
    setCollectionError('');
    void getCatalogCollectionSelection(workspaceId, [image.id]).then(
      (value) => {
        if (!cancelled)
          setLoadedCollections({
            imageId: image.id,
            items: value.filter((collection) => collection.selectedImageCount > 0),
          });
      },
      () => {
        if (!cancelled) setCollectionError(t('viewer.details.collectionsFailed'));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspaceId, image.id, hidden, revision, availableCollections, t]);

  // The list entry already names the collections, so the row has its final shape at once.
  const collections: Pick<
    CatalogCollectionSelection,
    'id' | 'name' | 'emoji' | 'folderImageCount'
  >[] =
    loadedCollections?.imageId === image.id
      ? loadedCollections.items
      : (image.collectionNames ?? []).map(
          (name) =>
            availableCollections.find((collection) => collection.name === name) ?? {
              id: name,
              name,
              emoji: null,
            },
        );

  const allTags = image.tags ?? [];
  const userTags = allTags.filter((tag) => !isSourceTag(tag, allTags));
  const tagColor = (name: string) => tags.find((tag) => tag.name === name)?.color;
  const styles = readAppliedStyles(image.config);
  const googleOptions = image.providerId === 'google' ? image.config.googleImageOptions : undefined;
  const googleModeLine = googleOptions
    ? [
        googleOptions.operation === 'upscale'
          ? t('viewer.details.upscale')
          : googleOptions.operation === 'svg_layering'
            ? t('viewer.details.layeredSvg')
            : null,
        googleOptions.thinkingLevel
          ? t('viewer.details.thinking', { level: googleOptions.thinkingLevel })
          : null,
      ]
        .filter(Boolean)
        .join(' · ') || null
    : null;
  const facts: [string, string | null][] = [
    ['dimensions', image.width && image.height ? `${image.width} × ${image.height}` : null],
    [
      'format',
      image.mimeType === 'image/svg+xml'
        ? t('viewer.details.layeredSvg')
        : image.mimeType?.split('/')[1]?.toUpperCase() || null,
    ],
    ['size', image.fileSizeBytes == null ? null : formatBytes(image.fileSizeBytes)],
  ];
  const technical: [string, React.ReactNode][] = [
    [
      t('viewer.details.provider'),
      image.providerId ? <ProviderBadge {...imageProvider(image)} /> : null,
    ],
    [t('viewer.details.model'), readModel(image)],
    [t('viewer.details.mode'), googleModeLine],
    [
      t('viewer.details.origin'),
      image.origin === 'imported'
        ? t('viewer.details.originImported')
        : image.origin === 'input'
          ? t('viewer.details.originInput')
          : image.origin === 'generated'
            ? t('viewer.details.originGenerated')
            : null,
    ],
    [t('viewer.details.importSource'), image.importedFrom?.label ?? null],
    [t('viewer.details.originalFile'), image.importedFrom?.file ?? null],
    [t('viewer.details.created'), image.createdAt ? formatDateTime(image.createdAt) : null],
    [t('viewer.details.negativePrompt'), image.config.negativePrompt?.trim() || null],
  ];
  const prompt = image.config.prompt;
  const pending = isPromptPending(image);
  // A list entry carries the start of a long prompt; its folded place is kept for the rest.
  const isExcerpt = Boolean(prompt?.endsWith('…') && prompt.length >= PROMPT_EXCERPT_LENGTH);
  const folds = isExcerpt || (prompt?.length ?? 0) > FOLDED_PROMPT_LENGTH;
  const saved = () => {
    refresh();
    setRevision((value) => value + 1);
  };
  // With collection folders on, the file lives in one collection's folder (ADR 0018).
  const canChooseFolder =
    !readOnly &&
    !hidden &&
    collections.filter((item) => item.folderImageCount !== undefined).length > 1;
  const chooseFolder = (collectionId: string) => {
    setMovingFolder(true);
    setFolderError('');
    setCatalogFolderCollection(image.id, collectionId)
      .then(saved, () => setFolderError(t('viewer.details.useAsFolderFailed')))
      .finally(() => setMovingFolder(false));
  };

  const handleCopyInteractionId = async () => {
    if (!image.googleInteractionId) return;
    try {
      await navigator.clipboard.writeText(image.googleInteractionId);
      setCopiedId(true);
      setCopyStatus(t('viewer.details.interactionIdCopied'));
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      setCopyStatus(t('viewer.details.interactionIdFailed'));
    }
  };

  return (
    <aside
      id={idPrefix === 'viewer' ? 'carousel-image-details' : `${idPrefix}-image-details`}
      hidden={hidden}
      className={className ? `viewer-inspector ${className}` : 'viewer-inspector'}
      aria-label={t('viewer.details')}
    >
      <div className="viewer-inspector-scroll">
        {banner}
        <div className="viewer-facts-row">
          <p className="viewer-facts">
            {facts
              .filter(([, value]) => value)
              .map(([key, value]) => (
                <span key={key}>{value}</span>
              ))}
          </p>
          {favorite}
        </div>
        {image.imageOutputCost && !pending && (
          <dl className="viewer-technical-list" data-tooltip={t('viewer.cost.tip')} tabIndex={0}>
            <div>
              <dt>{t('viewer.cost.label')}</dt>
              <dd>
                {image.imageOutputCost.usd === undefined
                  ? t('viewer.cost.unknown')
                  : t(image.imageOutputCost.tokens ? 'viewer.cost.tokens' : 'viewer.cost.size', {
                      usd: new Intl.NumberFormat(language, { maximumFractionDigits: 8 }).format(
                        image.imageOutputCost.usd,
                      ),
                      tokens: image.imageOutputCost.tokens ?? 0,
                    })}
              </dd>
            </div>
          </dl>
        )}
        {!hidden && <DerivedFromLink imageId={image.id} />}
        {prompt?.trim() || pending ? (
          <section className="viewer-section" aria-label={t('viewer.details.fullPrompt')}>
            <header className="viewer-section-head">
              <h3>{t('viewer.details.prompt')}</h3>
              <div className="viewer-section-tools">
                {onCopyPrompt && (
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    aria-label={t('viewer.details.copyPrompt')}
                    data-tooltip={t('viewer.details.copyPrompt')}
                    onClick={onCopyPrompt}
                    disabled={pending}
                    className="viewer-icon-button"
                  >
                    {copiedPrompt ? <Check width={15} /> : <Copy width={15} />}
                  </Button>
                )}
                {!pending && !readOnly && (
                  <ExtensionActionButtons
                    placement="viewer"
                    className="viewer-icon-button"
                    context={{
                      imageIds: [image.id],
                      prompt: image.origin === 'input' ? undefined : image.config.prompt?.trim(),
                    }}
                  />
                )}
              </div>
            </header>
            <p
              id={`${idPrefix}-prompt-text`}
              className="viewer-prompt"
              data-folded={folds && !promptOpen ? (isExcerpt ? 'excerpt' : 'true') : undefined}
            >
              {pending ? t('viewer.loading') : prompt}
            </p>
            {folds ? (
              <button
                type="button"
                className="viewer-link"
                aria-expanded={promptOpen}
                aria-controls={`${idPrefix}-prompt-text`}
                onClick={() => setPromptOpen((open) => !open)}
              >
                {promptOpen ? t('viewer.showLess') : t('viewer.showAll')}
              </button>
            ) : null}
            {promptActions}
          </section>
        ) : null}
        {children}
        <section className="viewer-section" aria-labelledby={`${idPrefix}-organize-heading`}>
          <h3 id={`${idPrefix}-organize-heading`}>{t('viewer.section.organize')}</h3>
          <div
            className="viewer-organize-group"
            role="group"
            aria-label={t('viewer.details.imageTags')}
          >
            <span className="viewer-organize-label">{t('viewer.details.tags')}</span>
            {userTags.length ? (
              <div className="viewer-chips">
                {userTags.map((name) => (
                  <span key={name} className="viewer-chip" {...tagChipProps(tagColor(name))}>
                    {tagColor(name) ? null : (
                      <span
                        aria-hidden="true"
                        className="organization-mark"
                        style={{ backgroundColor: 'var(--wb-dim)' }}
                      />
                    )}
                    #{name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="viewer-empty">{t('viewer.details.none')}</p>
            )}
            {!readOnly && !hidden ? (
              <OrganizeEditor
                kind="tag"
                image={image}
                workspaceId={workspaceId}
                onSaved={saved}
                empty={userTags.length === 0}
              />
            ) : null}
          </div>
          <div
            className="viewer-organize-group"
            role="group"
            aria-label={t('viewer.details.imageCollections')}
          >
            <span className="viewer-organize-label">{t('viewer.details.collections')}</span>
            {collectionError ? (
              <p role="alert" className="viewer-empty">
                {collectionError}{' '}
                <button
                  type="button"
                  className="viewer-link"
                  onClick={() => setRevision((value) => value + 1)}
                >
                  {t('viewer.retry')}
                </button>
              </p>
            ) : collections.length ? (
              <div className="viewer-chips">
                {collections.map((collection) => (
                  <span key={collection.id} className="viewer-chip">
                    {collection.emoji ?? '📁'} {collection.name}
                    {collection.folderImageCount ? (
                      <MapPinFilled
                        width={12}
                        height={12}
                        className="viewer-chip-folder"
                        role="img"
                        aria-label={t('viewer.details.fileFolder')}
                        data-tooltip={t('viewer.details.fileFolder')}
                      />
                    ) : canChooseFolder ? (
                      <button
                        type="button"
                        className="viewer-chip-action"
                        disabled={movingFolder}
                        aria-label={t('viewer.details.useAsFolderLabel', { name: collection.name })}
                        data-tooltip={t('viewer.details.useAsFolder')}
                        onClick={() => chooseFolder(collection.id)}
                      >
                        <MapPin width={12} height={12} aria-hidden="true" />
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : (
              <p className="viewer-empty">{t('viewer.details.none')}</p>
            )}
            {!readOnly && !hidden ? (
              <OrganizeEditor
                kind="collection"
                image={image}
                workspaceId={workspaceId}
                onSaved={saved}
                empty={collections.length === 0}
              />
            ) : null}
            {folderError ? (
              <p role="alert" className="viewer-empty viewer-organize-error">
                {folderError}
              </p>
            ) : null}
          </div>
        </section>
        {!hidden ? <ModelDetailsSection key={image.id} image={image} idPrefix={idPrefix} /> : null}
        {exportActions ? (
          <section className="viewer-section" aria-labelledby={`${idPrefix}-export-heading`}>
            <h3 id={`${idPrefix}-export-heading`}>{t('viewer.section.export')}</h3>
            {exportActions}
          </section>
        ) : null}
        <details className="viewer-technical studio-disclosure">
          <summary>{t('viewer.section.technical')}</summary>
          <dl className="viewer-technical-list">
            {technical
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          {styles.length > 0 ? (
            <div className="viewer-technical-group" aria-label={t('viewer.details.appliedStyles')}>
              <span>{t('viewer.details.styles')}</span>
              <div className="viewer-chips">
                {styles.map((style, index) => (
                  <span
                    key={`${style.presetName}-${index}`}
                    data-tooltip={typeof style.packName === 'string' ? style.packName : undefined}
                    className="viewer-chip"
                  >
                    {style.presetName}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {image.googleInteractionId ? (
            <div className="viewer-technical-group">
              <span>{t('viewer.details.interactionId')}</span>
              <div className="viewer-interaction-id">
                <code>{image.googleInteractionId}</code>
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  aria-label={t('imageMenu.copyInteractionId')}
                  onClick={() => void handleCopyInteractionId()}
                  className="viewer-icon-button"
                >
                  {copiedId ? (
                    <Check width={14} aria-hidden="true" />
                  ) : (
                    <Copy width={14} aria-hidden="true" />
                  )}
                </Button>
              </div>
            </div>
          ) : null}
        </details>
        <p role="status" aria-live="polite" className="sr-only">
          {copyStatus}
        </p>
      </div>
      {footer}
    </aside>
  );
}
