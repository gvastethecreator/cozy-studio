import { Button } from '@/components/ui/button';
import { useEffect, useRef, useState } from 'react';
import {
  IconCopyFilled as Copy,
  IconCheck as Check,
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
import { useToastUi } from '../../contexts/GlobalContext';
import { getPackIcon } from './stylePackIcons';
import { t } from '../../lib/i18n';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';
import { USER_STYLE_DNA_FIELDS } from './userStyleDraftBuilders';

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
  const sourcesKey = JSON.stringify(
    [
      ...(visualState?.defaultImage
        ? [{ src: visualState.defaultImage, label: t('styleDetail.mainCard') }]
        : []),
      ...(visualState?.defaultImageVariants ?? []),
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
      .slice(0, 3),
  );
  return (
    <StyleDetailPreviewContent
      key={`${props.preset.id}:${sourcesKey}`}
      {...props}
      sourcesKey={sourcesKey}
    />
  );
}

/** Studio's own names for the visual DNA fields; other fields keep the pack's wording. */
function dnaLabelKey(key: string) {
  if (key === 'creative_brief') return 'styleEditor.brief' as const;
  return USER_STYLE_DNA_FIELDS.find((field) => field.key === key)?.labelKey;
}

function StyleDetailPreviewContent({
  packId,
  preset,
  visualState,
  selected,
  workflowPromptOnly = false,
  selectionDisabled,
  copied,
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
  const { addToast } = useToastUi();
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
  const copyPrompt = (prompt: string) => {
    void navigator.clipboard.writeText(prompt).then(
      () => addToast(t('viewer.promptCopied'), 'success'),
      () => addToast(t('viewer.copyPromptFailed'), 'error'),
    );
  };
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
        <div>
          <p className="flex min-w-0 items-center gap-1.5">
            {getPackIcon(packId, 13)}
            <span>
              {packName ?? t('styleDetail.customStyles')} ·{' '}
              {preset.category || t('settings.nav.general')}
            </span>
          </p>
          <h2>{name}</h2>
        </div>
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
      </header>
      <div className="style-detail-actions">
        <Button
          variant="default"
          type="button"
          aria-pressed={workflowPromptOnly ? undefined : selected}
          disabled={selectionDisabled}
          onClick={onApply}
          className=""
        >
          {selected && !workflowPromptOnly ? (
            <Check width={15} height={15} />
          ) : (
            <Plus width={15} height={15} />
          )}
          {workflowPromptOnly
            ? t('styleDetail.addToPrompt')
            : selected
              ? t('styleDetail.removeStyle')
              : t('styleDetail.addStyle')}
        </Button>
        <Button variant="ghost" type="button" onClick={onCopy}>
          <Copy width={15} height={15} />
          {copied ? t('onboarding.agents.copied') : t('imageMenu.copyPrompt')}
        </Button>
        {!workflowPromptOnly && (
          <Button variant="ghost" type="button" onClick={onUsePrompt}>
            {t('styleDetail.usePrompt')}
          </Button>
        )}
        {onEdit ? (
          <Button variant="ghost" type="button" onClick={onEdit}>
            {t('styleDetail.editCustom')}
          </Button>
        ) : (
          <Button variant="ghost" type="button" onClick={onClone}>
            {t('styleDetail.createCopy')}
          </Button>
        )}
      </div>
      {metadataError && (
        <p className="px-4 pt-2 text-xs text-[color:var(--wb-warning)]" role="alert">
          {metadataError}
        </p>
      )}
      <div className="style-detail-body">
        <div className="style-detail-examples" aria-label={t('styleDetail.examples')}>
          {examples.map((example, index) => (
            <figure key={example.src}>
              <Button
                variant="ghost"
                type="button"
                aria-label={t('styleDetail.openExample', { name, index: index + 1 })}
                onClick={() => setPreview(index)}
                className="style-example-image"
              >
                <img
                  src={example.thumbnail}
                  alt={t('styleDetail.exampleAlt', { name, index: index + 1 })}
                  decoding="async"
                />
              </Button>
              <figcaption>
                <span>{example.label}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  aria-label={t('styleDetail.copyExamplePrompt', { index: index + 1 })}
                  data-tooltip={t('styleDetail.copyExamplePrompt', { index: index + 1 })}
                  onClick={() => copyPrompt(example.prompt)}
                >
                  <Copy width={15} />
                </Button>
              </figcaption>
              {example.prompt && (
                <div className="style-example-prompt">
                  <span>{example.promptLabel}</span>
                  <p>{example.prompt}</p>
                </div>
              )}
            </figure>
          ))}
        </div>
        <aside className="style-detail-information">
          <h3>{t('styleDetail.visualDna')}</h3>
          <dl>
            {Object.entries(preset.style).map(([key, value]) =>
              typeof value === 'string' && value.trim() ? (
                <div key={key}>
                  <dt>{dnaLabelKey(key) ? t(dnaLabelKey(key)!) : key.replaceAll('_', ' ')}</dt>
                  <dd>{value}</dd>
                </div>
              ) : null,
            )}
          </dl>
          <details>
            <summary>{t('styleDetail.fullPrompt')}</summary>
            <pre>{buildStylePromptText(preset)}</pre>
          </details>
        </aside>
      </div>
      {preview !== null && examples[preview] && (
        <StyleExampleModal example={examples[preview]} onClose={() => setPreview(null)} />
      )}
    </section>
  );
}
