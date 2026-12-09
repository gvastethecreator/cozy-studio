import { Button } from '@/components/ui/button';
import React, { useEffect, useState } from 'react';
import { IconCopyFilled as Copy, IconCheck as Check } from '@tabler/icons-react';
import type { GeneratedImageWithConfig } from '../types';
import { providerBrandChipLabel } from '../lib/providerBrand';
import { formatAntigravityModelLabel } from '../packages/shared/src/antigravityUsage';
import {
  getGoogleImageModelOption,
  isGoogleImageModel,
} from '../packages/shared/src/googleImageContract';
import { useCatalogOrganization } from '../hooks/useCatalogOrganization';
import { getCatalogCollectionSelection } from '../services/studio-api/catalog';
import type { CatalogCollectionSelection } from '../packages/shared/src';
import { ImageOrganizationPicker } from './ImageOrganizationPicker';
import { formatBytes, formatDateTime, useT } from '../lib/i18n';
import { readAppliedStyles } from '../utils/catalogImageGenerationConfig';

export function CarouselImageDetails({
  image,
  children,
  hidden,
  workspaceId,
  onCopyPrompt,
  copiedPrompt,
}: {
  image: GeneratedImageWithConfig;
  children?: React.ReactNode;
  hidden?: boolean;
  workspaceId: string;
  onCopyPrompt?: () => void;
  copiedPrompt?: boolean;
}) {
  const { t } = useT();
  const {
    tags,
    collections: availableCollections,
    refresh,
  } = useCatalogOrganization(workspaceId, !hidden);
  const [collections, setCollections] = useState<CatalogCollectionSelection[]>([]);
  const [collectionError, setCollectionError] = useState('');
  const [revision, setRevision] = useState(0);
  const [copiedId, setCopiedId] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => {
    if (hidden) return;
    let cancelled = false;
    setCollections([]);
    setCollectionError('');
    void getCatalogCollectionSelection(workspaceId, [image.id]).then(
      (value) => {
        if (!cancelled)
          setCollections(value.filter((collection) => collection.selectedImageCount > 0));
      },
      () => {
        if (!cancelled) setCollectionError('Could not load collections.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspaceId, image.id, hidden, revision, availableCollections]);
  const styles = readAppliedStyles(image.config);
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
  const formattedModel = rawModel
    ? image.providerId === 'google' && isGoogleImageModel(rawModel)
      ? getGoogleImageModelOption(rawModel).displayName
      : image.providerId === 'antigravity'
        ? formatAntigravityModelLabel(rawModel)
        : rawModel
    : null;
  const googleOptions = image.providerId === 'google' ? image.config.googleImageOptions : undefined;
  const googleModeLine = googleOptions
    ? [
        googleOptions.operation === 'upscale'
          ? 'Upscale'
          : googleOptions.operation === 'svg_layering'
            ? 'Layered SVG'
            : null,
        googleOptions.thinkingLevel ? `Thinking: ${googleOptions.thinkingLevel}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || null
    : null;
  const metadata = [
    ['Dimensions', image.width && image.height ? `${image.width} × ${image.height}` : null],
    ['File size', image.fileSizeBytes == null ? null : formatBytes(image.fileSizeBytes)],
    [
      'Format',
      image.mimeType === 'image/svg+xml'
        ? 'Layered SVG'
        : image.mimeType?.split('/')[1]?.toUpperCase() || null,
    ],
    ['Provider', image.providerId ? providerBrandChipLabel(image.providerId) : null],
    ['Model', formattedModel],
    ['Mode', googleModeLine],
    ['Created', image.createdAt ? formatDateTime(image.createdAt) : null],
  ];

  const handleCopyInteractionId = async () => {
    if (!image.googleInteractionId) return;
    try {
      await navigator.clipboard.writeText(image.googleInteractionId);
      setCopiedId(true);
      setCopyStatus('Google interaction ID copied');
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      setCopyStatus('Could not copy interaction ID');
    }
  };

  return (
    <aside
      id="carousel-image-details"
      hidden={hidden}
      className="carousel-details"
      aria-label="Image details"
    >
      <h2 className="text-sm font-semibold text-[color:var(--wb-ink)]">Image details</h2>
      {image.config.prompt && (
        <section className="carousel-detail-prompt" aria-label="Full image prompt">
          <header className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[color:var(--wb-muted)]">Prompt</h3>
            {onCopyPrompt && (
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label="Copy prompt"
                onClick={onCopyPrompt}
                className="size-7 min-h-0"
              >
                {copiedPrompt ? <Check width={14} /> : <Copy width={14} />}
              </Button>
            )}
          </header>
          <p key={image.config.prompt} className="image-metadata-enter">
            {image.config.prompt}
          </p>
        </section>
      )}
      {children}
      {collectionError && (
        <p role="alert" className="text-xs">
          {collectionError}{' '}
          <Button variant="ghost" type="button" onClick={() => setRevision((value) => value + 1)}>
            Retry
          </Button>
        </p>
      )}
      {(['tag', 'collection'] as const).map((kind) => {
        const items = kind === 'tag' ? (image.tags ?? []) : collections;
        return (
          <section
            key={kind}
            className="carousel-organization-section"
            aria-label={kind === 'tag' ? 'Image tags' : 'Image collections'}
          >
            <details>
              <summary>
                <span>{kind === 'tag' ? 'Tags' : 'Collections'}</span>
                <span className="carousel-organization-add" aria-hidden="true">
                  + Edit
                </span>
              </summary>
              {!hidden && (
                <div role="menu" aria-label={kind === 'tag' ? 'Edit tags' : 'Edit collections'}>
                  <ImageOrganizationPicker
                    key={`${image.id}-${kind}`}
                    kind={kind}
                    workspaceId={workspaceId}
                    images={[image]}
                    onSaved={() => {
                      refresh();
                      setRevision((value) => value + 1);
                    }}
                  />
                </div>
              )}
            </details>
            {items.length > 0 ? (
              <div className="carousel-organization-badges">
                {kind === 'tag'
                  ? image.tags?.map((name) => (
                      <span
                        key={name}
                        style={{
                          borderColor: tags.find((tag) => tag.name === name)?.color ?? undefined,
                        }}
                      >
                        <span
                          aria-hidden="true"
                          className="organization-mark"
                          style={{
                            backgroundColor:
                              tags.find((tag) => tag.name === name)?.color ?? 'var(--wb-dim)',
                          }}
                        />
                        #{name}
                      </span>
                    ))
                  : collections.map((collection) => (
                      <span key={collection.id}>
                        {collection.emoji ?? '📁'} {collection.name}
                      </span>
                    ))}
              </div>
            ) : (
              <p className="text-xs text-[color:var(--wb-dim)]">
                {kind === 'tag' ? 'No tags' : 'No collections'}
              </p>
            )}
          </section>
        );
      })}
      {styles.length > 0 && (
        <section className="carousel-style-badges" aria-label="Applied styles">
          <h3 className="mb-2 text-xs font-semibold text-[color:var(--wb-muted)]">Styles</h3>
          <div className="flex flex-wrap gap-1.5">
            {styles.map((style, index) => (
              <span
                key={`${style.presetName}-${index}`}
                title={typeof style.packName === 'string' ? style.packName : undefined}
                className="image-metadata-enter rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-2 py-1 text-xs text-[color:var(--wb-ink)]"
              >
                {style.presetName}
              </span>
            ))}
          </div>
        </section>
      )}
      <dl className="carousel-metadata text-xs">
        {metadata
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} data-meta-wide={label === 'Created' ? 'true' : undefined}>
              <dt className="text-[color:var(--wb-muted)]">{label}</dt>
              <dd
                key={value}
                className="image-metadata-enter break-words text-[color:var(--wb-ink)]"
              >
                {value}
              </dd>
            </div>
          ))}
      </dl>
      {image.googleInteractionId ? (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2.5 py-2 text-xs">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-[color:var(--wb-muted)]">
              Interaction ID
            </div>
            <div className="truncate font-mono text-[11px] text-[color:var(--wb-ink)]">
              {image.googleInteractionId}
            </div>
          </div>
          <Button
            variant="secondary"
            size="icon"
            type="button"
            aria-label={t('imageMenu.copyInteractionId')}
            onClick={() => void handleCopyInteractionId()}
            className="studio-icon-action shrink-0"
          >
            {copiedId ? (
              <Check width={14} aria-hidden="true" />
            ) : (
              <Copy width={14} aria-hidden="true" />
            )}
          </Button>
        </div>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {copyStatus}
      </p>
    </aside>
  );
}
