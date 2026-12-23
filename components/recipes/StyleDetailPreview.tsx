import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import { useEffect, useRef, useState } from 'react';
import {
  IconBlockquote as TextPlus,
  IconCheck as Check,
  IconChevronRight as Chevron,
  IconCopy as Copy,
  IconCopyPlus as Clone,
  IconDots as More,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconPalette as Palette,
  IconPencil as Pencil,
  IconPlus as Plus,
  IconX as X,
} from '@tabler/icons-react';
import { resolveStyleFullCardUrl } from '../../lib/styleThumbnailCatalog';
import type { StylePresetVisualState } from './StylePresetCardSurface';
import { getStyleRuntimePresetDisplayName, type StyleRuntimePreset } from './stylesData';
import { buildStylePromptText } from './stylePromptText';
import { StyleExampleModal, type StyleExample } from './StyleExampleModal';
import { getStyleImageMetadata } from '../../services/studio-api/extensions';
import { getCatalogImageDetail } from '../../services/studio-api/catalog';
import { t } from '../../lib/i18n';
import { EmptyState } from '../EmptyState';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';
import { splitStyleDisplayName } from './styles/runtimeTypes';

interface StyleExampleSource {
  src: string;
  label: string;
  imageId?: string;
}

interface StyleDetailPreviewProps {
  packId: string;
  preset: StyleRuntimePreset;
  visualState?: StylePresetVisualState;
  selected: boolean;
  workflowPromptOnly?: boolean;
  selectionDisabled: boolean;
  copied: boolean;
  favorite: boolean;
  onToggleFavorite: () => void;
  onApply: () => void;
  onCopy: (event: React.MouseEvent) => void;
  onUsePrompt: () => void;
  onEdit?: () => void;
  onClone: () => void;
  onClose: () => void;
}

export default function StyleDetailPreview(props: StyleDetailPreviewProps) {
  const { visualState } = props;
  const seen = new Set<string>();
  const cards: StyleExampleSource[] = [
    ...(visualState?.defaultImage
      ? [{ src: visualState.defaultImage, label: t('styleDetail.mainCard') }]
      : []),
    ...(visualState?.defaultImageVariants ?? []),
  ];
  const sourcesKey = JSON.stringify(
    [
      ...cards,
      ...(visualState?.resultImages ?? []).map((image) => ({
        src: image.sourceUrl ?? image.src,
        label: t('styleDetail.generatedImage'),
        imageId: image.id,
      })),
    ]
      .filter((entry) => {
        if (seen.has(entry.src)) return false;
        seen.add(entry.src);
        return true;
      })
      // A style can ship up to six cards. The user's own results only fill the first three places.
      .slice(0, Math.min(6, Math.max(3, cards.length))),
  );
  return (
    <StyleDetailPreviewContent
      key={`${props.preset.id}:${sourcesKey}`}
      {...props}
      sourcesKey={sourcesKey}
    />
  );
}

function StyleDetailPreviewContent({
  packId,
  preset,
  visualState,
  selected,
  workflowPromptOnly = false,
  selectionDisabled,
  copied,
  favorite,
  onToggleFavorite,
  onApply,
  onCopy,
  onUsePrompt,
  onEdit,
  onClone,
  onClose,
  sourcesKey,
}: StyleDetailPreviewProps & { sourcesKey: string }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, [preset.id]);
  const name = getStyleRuntimePresetDisplayName(preset);
  const { title, reference } = splitStyleDisplayName(name);
  const aesthetic = typeof preset.style.aesthetic === 'string' ? preset.style.aesthetic.trim() : '';
  const [preview, setPreview] = useState<number | null>(null);
  const [examples, setExamples] = useState<StyleExample[]>([]);
  const [metadataError, setMetadataError] = useState('');
  const stylePrompt = buildStylePromptText(preset);
  const category = preset.category;
  const packName =
    packId === USER_STYLE_PACK_ID ? t('settings.group.userStyles') : visualState?.presetPackName;
  useEffect(() => {
    let cancelled = false;
    const sourceImages: StyleExampleSource[] = JSON.parse(sourcesKey);
    setMetadataError('');
    const initial = sourceImages.map((entry) => ({
      src: resolveStyleFullCardUrl(entry.src) ?? entry.src,
      thumbnail: entry.src,
      label: `${name} · ${entry.label}`,
      prompt: stylePrompt,
      promptLabel: t('styleDetail.stylePrompt'),
      metadata: { style: name, pack: packName, category },
    }));
    setExamples(initial);
    void Promise.all(
      initial.map(async (example, index) => {
        const entry = sourceImages[index];
        try {
          const metadata = entry.imageId
            ? await getCatalogImageDetail(entry.imageId)
            : await getStyleImageMetadata(example.src);
          if (!metadata) return example;
          const prompt = typeof metadata.prompt === 'string' ? metadata.prompt : example.prompt;
          return {
            ...example,
            prompt,
            promptLabel: metadata.prompt ? t('styleDetail.originalPrompt') : example.promptLabel,
            metadata: { ...example.metadata, ...metadata },
          };
        } catch {
          if (!cancelled) setMetadataError(t('styleDetail.metadataFailed'));
          return example;
        }
      }),
    ).then((value) => {
      if (!cancelled) setExamples(value);
    });
    return () => {
      cancelled = true;
    };
  }, [name, stylePrompt, category, sourcesKey, packName]);
  return (
    <section
      className="style-detail-preview"
      aria-label={t('styleDetail.infoLabel', { name })}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header>
        <div className="style-detail-title">
          <h2>{title}</h2>
          <p>
            {[
              reference,
              packName ?? t('styleDetail.customStyles'),
              reference ? null : (preset.category ?? t('settings.nav.general')),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="style-detail-actions">
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-pressed={favorite}
            aria-label={t(favorite ? 'styleCatalog.unfavorite' : 'styleCatalog.favorite', { name })}
            data-tooltip={t(favorite ? 'imageMenu.removeFavorite' : 'imageMenu.addFavorite')}
            onClick={onToggleFavorite}
          >
            {favorite ? (
              <HeartSolid width={17} height={17} className="text-rose-400" />
            ) : (
              <Heart width={17} height={17} />
            )}
          </Button>
          <Menu modal={false}>
            <MenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  aria-label={t('styleCatalog.actionsName', { name })}
                  data-tooltip={t('library.panel.actions')}
                />
              }
            >
              <More width={17} height={17} />
            </MenuTrigger>
            <MenuContent align="end">
              {workflowPromptOnly ? null : (
                <MenuItem onClick={onUsePrompt}>
                  <TextPlus />
                  {t('styleCatalog.useAsPrompt')}
                </MenuItem>
              )}
              {onEdit ? (
                <MenuItem onClick={onEdit}>
                  <Pencil />
                  {t('styleDetail.editCustom')}
                </MenuItem>
              ) : (
                <MenuItem onClick={onClone}>
                  <Clone />
                  {t('styleDetail.createCopy')}
                </MenuItem>
              )}
            </MenuContent>
          </Menu>
          <span data-tooltip={selectionDisabled ? t('styleDetail.mixFull') : undefined}>
            <Button
              variant={selected && !workflowPromptOnly ? 'secondary' : 'default'}
              type="button"
              aria-pressed={workflowPromptOnly ? undefined : selected}
              disabled={selectionDisabled}
              onClick={onApply}
            >
              {selected && !workflowPromptOnly ? (
                <Check width={16} height={16} />
              ) : (
                <Plus width={16} height={16} />
              )}
              {workflowPromptOnly
                ? t('styleDetail.addToPrompt')
                : selected
                  ? t('styleDetail.removeStyle')
                  : t('styleDetail.addStyle')}
            </Button>
          </span>
          <Button
            variant="ghost"
            size="icon"
            ref={closeRef}
            type="button"
            aria-label={t('styleDetail.close')}
            data-tooltip={t('styleDetail.close')}
            data-icon-action=""
            onClick={onClose}
          >
            <X width={18} height={18} />
          </Button>
        </div>
      </header>
      <div className="style-detail-body custom-scrollbar">
        {examples.length ? (
          <div
            className="style-detail-examples"
            data-count={examples.length}
            role="group"
            aria-label={t('styleDetail.examples')}
          >
            {examples.map((example, index) => (
              <Button
                key={example.src}
                variant="ghost"
                type="button"
                aria-label={t('styleDetail.openExample', { name, index: index + 1 })}
                data-tooltip-off=""
                onClick={() => setPreview(index)}
                className="style-example-image"
                data-state-layer="none"
                style={{ backgroundImage: `url(${JSON.stringify(example.thumbnail)})` }}
              >
                <img
                  src={example.src}
                  alt={t('styleDetail.exampleAlt', { name, index: index + 1 })}
                  decoding="async"
                  onError={(event) => {
                    // The full card is not installed; its thumbnail already shows behind it.
                    event.currentTarget.hidden = true;
                  }}
                />
              </Button>
            ))}
          </div>
        ) : sourcesKey === '[]' ? (
          <EmptyState
            size="compact"
            className="style-detail-empty"
            icon={<Palette />}
            title={t('styleDetail.noExamples')}
            info={t('styleDetail.noExamplesHint')}
          />
        ) : null}
        {metadataError && (
          <p className="text-xs text-[color:var(--wb-warning)]" role="alert">
            {metadataError}
          </p>
        )}
        {aesthetic ? <p className="style-detail-summary">{aesthetic}</p> : null}
        <div className="style-detail-prompt">
          <details>
            <summary>
              <Chevron width={15} height={15} />
              {t('styleDetail.fullPrompt')}
            </summary>
            <pre>{stylePrompt}</pre>
          </details>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            aria-label={t('styleCatalog.copy', { name })}
            data-tooltip-off=""
            onClick={onCopy}
          >
            {copied ? <Check width={15} height={15} /> : <Copy width={15} height={15} />}
            {t(copied ? 'onboarding.agents.copied' : 'styleDetail.copy')}
          </Button>
        </div>
      </div>
      {preview !== null && examples[preview] && (
        <StyleExampleModal example={examples[preview]} onClose={() => setPreview(null)} />
      )}
    </section>
  );
}
