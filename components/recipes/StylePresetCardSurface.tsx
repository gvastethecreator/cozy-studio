import { t, useT } from '../../lib/i18n';
import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem } from '@/components/ui/menu';
import {
  IconCheck as Check,
  IconCopyFilled as Copy,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconInfoCircleFilled as Eye,
  IconDots as MoreHoriz,
  IconPaletteFilled as Palette,
  IconPlus as Plus,
  IconBlockquote as TextPlus,
} from '@tabler/icons-react';
import React, { useMemo, useRef, useState } from 'react';

import type { GeneratedImageWithConfig } from '../../types';
import {
  resolveStylePresetCardImages,
  type StylePresetCardImage,
  type StylePresetImageVariant,
} from '../../lib/stylePresetVisuals';
import { getStyleRuntimePresetDisplayName, type StyleRuntimePreset } from './stylesData';
import type { StyleCollectionRuntimePreset } from './styles/collections';
import type { StyleTheme } from './styleNavigationPresentation';

const EMPTY_IMAGES: GeneratedImageWithConfig[] = [];

export interface StylePresetVisualState {
  presetPackName: string;
  resultImages: GeneratedImageWithConfig[];
  defaultImage: string | undefined;
  defaultImageVariants: StylePresetImageVariant[];
  previewImage: string | undefined;
  exampleImageSrc: string | null;
}

export interface StylePresetSourceProvenance {
  sourcePackId: string;
  sourcePackName: string;
  sourceCategory: string;
  collectionRole: StyleCollectionRuntimePreset['collectionRole'];
}

export type StylePresetFadeImageComponent = React.ComponentType<
  React.ImgHTMLAttributes<HTMLImageElement>
>;

export interface StylePresetCardProps {
  preset: StyleRuntimePreset;
  packId: string;
  sourceProvenance?: StylePresetSourceProvenance;
  visualState: StylePresetVisualState | undefined;
  active: boolean;
  previewOnClick?: boolean;
  workflowPromptOnly?: boolean;
  onInspect: (preset: StyleRuntimePreset) => void;
  selectionDisabled?: boolean;
  copied: boolean;
  favorite: boolean;
  theme: StyleTheme;
  FadeImageComponent: StylePresetFadeImageComponent;
  onApply: (preset: StyleRuntimePreset) => void;
  onUsePrompt?: (preset: StyleRuntimePreset) => void;
  onCopy: (e: React.MouseEvent, preset: StyleRuntimePreset) => void;
  onToggleFavorite: (presetId: string) => void;
}

function resolveStyleCardImageDiagnostics({
  activeCardImage,
}: {
  activeCardImage: StylePresetCardImage | null;
}) {
  return activeCardImage ?? ({ kind: 'empty', src: null } as const);
}

interface StylePresetResultButtonProps {
  activeCardImage: StylePresetCardImage | null;
  preset: StyleRuntimePreset;
  active: boolean;
  selectionDisabled: boolean;
  FadeImageComponent: StylePresetFadeImageComponent;
  onApply: (preset: StyleRuntimePreset) => void;
  onPreview?: (preset: StyleRuntimePreset) => void;
  workflowPromptOnly: boolean;
}

function StylePresetResultButton({
  activeCardImage,
  preset,
  active,
  selectionDisabled,
  FadeImageComponent,
  onApply,
  onPreview,
  workflowPromptOnly,
}: StylePresetResultButtonProps) {
  const name = getStyleRuntimePresetDisplayName(preset);
  return (
    <Button
      variant="ghost"
      type="button"
      aria-label={
        onPreview
          ? t('styleCatalog.previewStyle', { name })
          : workflowPromptOnly
            ? t('styleCatalog.addToPrompt', { name })
            : t(active ? 'styleCatalog.remove' : 'styleCatalog.select', { name })
      }
      aria-pressed={onPreview || workflowPromptOnly ? undefined : active}
      disabled={!onPreview && selectionDisabled}
      onClick={() => (onPreview ? onPreview(preset) : onApply(preset))}
      className="style-card-image-hit"
    >
      {activeCardImage ? (
        <FadeImageComponent
          src={activeCardImage.src}
          width={300}
          height={400}
          loading="lazy"
          decoding="async"
          className="style-preset-thumbnail size-full object-cover"
          alt={name}
        />
      ) : (
        <span className="flex flex-col items-center gap-1.5 text-2xs text-[color:var(--wb-muted)]">
          <Palette width={20} height={20} aria-hidden="true" />
          <span>
            {preset.ui &&
            typeof preset.ui === 'object' &&
            'previewStatus' in preset.ui &&
            preset.ui.previewStatus === 'pending'
              ? t('styleCatalog.pending')
              : t('styleCatalog.emptyPreview')}
          </span>
        </span>
      )}
      {active && (
        <span className="style-card-selection-mark" aria-hidden="true">
          <Check width={12} height={12} />
        </span>
      )}
    </Button>
  );
}

export const StylePresetCard = React.memo(function StylePresetCard({
  preset,
  workflowPromptOnly = false,
  packId,
  sourceProvenance,
  visualState,
  active,
  previewOnClick = false,
  onInspect,
  selectionDisabled = false,
  copied,
  favorite,
  FadeImageComponent,
  onApply,
  onCopy,
  onUsePrompt,
  onToggleFavorite,
}: StylePresetCardProps) {
  const resultImages = visualState?.resultImages ?? EMPTY_IMAGES;
  const cardImages = useMemo(
    () =>
      resolveStylePresetCardImages({
        resultImages,
        defaultImage: visualState?.defaultImage,
        defaultImageVariants: visualState?.defaultImageVariants,
        previewImage: visualState?.previewImage,
      }),
    [
      resultImages,
      visualState?.defaultImage,
      visualState?.defaultImageVariants,
      visualState?.previewImage,
    ],
  );
  const activeCardImage = cardImages[0] ?? null;
  useT();
  const presetDisplayName = getStyleRuntimePresetDisplayName(preset);
  const imageDiagnostics = resolveStyleCardImageDiagnostics({
    activeCardImage,
  });

  return (
    <article
      data-style-preset-card={preset.id}
      data-style-pack-id={packId}
      data-style-category={preset.category || 'General'}
      data-style-image-kind={imageDiagnostics.kind}
      data-style-image-src={imageDiagnostics.src ?? ''}
      data-style-image-label={'label' in imageDiagnostics ? imageDiagnostics.label : ''}
      data-style-source-pack-id={sourceProvenance?.sourcePackId ?? ''}
      data-style-source-category={sourceProvenance?.sourceCategory ?? ''}
      data-style-collection-role={sourceProvenance?.collectionRole ?? ''}
      data-selected={active}
      className="style-preset-tile group relative rounded-[var(--wb-radius)] text-left"
    >
      <div className="style-card-media">
        <StylePresetResultButton
          activeCardImage={activeCardImage}
          preset={preset}
          active={active}
          selectionDisabled={selectionDisabled}
          FadeImageComponent={FadeImageComponent}
          onApply={onApply}
          onPreview={previewOnClick ? onInspect : undefined}
          workflowPromptOnly={workflowPromptOnly}
        />
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={t(favorite ? 'styleCatalog.unfavorite' : 'styleCatalog.favorite', {
            name: presetDisplayName,
          })}
          data-tooltip={favorite ? t('imageMenu.removeFavorite') : t('imageMenu.addFavorite')}
          aria-pressed={favorite}
          onClick={(event) => {
            event.stopPropagation();
            onToggleFavorite(preset.id);
          }}
          className="style-card-favorite-corner"
        >
          {favorite ? (
            <HeartSolid width={14} height={14} className="text-rose-400" />
          ) : (
            <Heart width={14} height={14} />
          )}
        </Button>
      </div>

      <div className="style-card-footer">
        <Button
          variant="ghost"
          type="button"
          onClick={() => onApply(preset)}
          disabled={selectionDisabled}
          aria-pressed={workflowPromptOnly ? undefined : active}
          aria-label={
            workflowPromptOnly
              ? t('styleCatalog.addToPrompt', { name: presetDisplayName })
              : t(active ? 'styleCatalog.remove' : 'styleCatalog.select', {
                  name: presetDisplayName,
                })
          }
          data-tooltip={presetDisplayName}
          className="style-tile-caption"
        >
          <span>{presetDisplayName}</span>
        </Button>
        <StylePresetCardContextMenu
          preset={preset}
          active={active}
          workflowPromptOnly={workflowPromptOnly}
          selectionDisabled={selectionDisabled}
          favorite={favorite}
          copied={copied}
          onApply={onApply}
          onToggleFavorite={onToggleFavorite}
          onInspect={onInspect}
          onCopy={onCopy}
          onUsePrompt={onUsePrompt}
        />
      </div>
    </article>
  );
});

function StylePresetCardContextMenu({
  preset,
  active,
  workflowPromptOnly,
  selectionDisabled,
  favorite,
  copied,
  onApply,
  onToggleFavorite,
  onInspect,
  onCopy,
  onUsePrompt,
}: Pick<
  StylePresetCardProps,
  | 'preset'
  | 'active'
  | 'workflowPromptOnly'
  | 'selectionDisabled'
  | 'favorite'
  | 'copied'
  | 'onApply'
  | 'onToggleFavorite'
  | 'onInspect'
  | 'onCopy'
  | 'onUsePrompt'
>) {
  useT();
  const presetDisplayName = getStyleRuntimePresetDisplayName(preset);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="style-card-actions">
      <Button
        ref={triggerRef}
        variant="ghost"
        size="icon"
        type="button"
        aria-label={t('styleCatalog.actionsName', { name: presetDisplayName })}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        data-tooltip={t('library.panel.actions')}
        onClick={(event) => {
          event.stopPropagation();
          setMenuOpen((current) => !current);
        }}
        className="style-card-context-trigger"
      >
        <MoreHoriz width={14} height={14} aria-hidden="true" />
      </Button>
      {menuOpen && (
        <Menu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
          <MenuContent
            anchor={triggerRef.current ?? undefined}
            finalFocus={() => triggerRef.current}
            side="bottom"
            align="end"
            className="w-44 p-1"
            onClick={(event) => event.stopPropagation()}
          >
            <MenuItem
              disabled={selectionDisabled}
              onClick={() => {
                onApply(preset);
                setMenuOpen(false);
              }}
            >
              {active ? <Check width={14} height={14} /> : <Plus width={14} height={14} />}
              <span>
                {workflowPromptOnly
                  ? t('styleCatalog.addToPromptShort')
                  : active
                    ? t('styleCatalog.removeFromMix')
                    : t('styleCatalog.addToMix')}
              </span>
            </MenuItem>
            <MenuItem
              onClick={(event) => {
                event.stopPropagation();
                setMenuOpen(false);
                onInspect(preset);
              }}
            >
              <Eye width={14} height={14} />
              <span>{t('styleCatalog.detailsPreview')}</span>
            </MenuItem>
            <MenuItem
              onClick={(event) => {
                onCopy(event, preset);
                setMenuOpen(false);
              }}
            >
              {copied ? <Check width={14} height={14} /> : <Copy width={14} height={14} />}
              <span>
                {copied ? t('settings.maintenance.promptsCopied') : t('imageMenu.copyPrompt')}
              </span>
            </MenuItem>
            {onUsePrompt ? (
              <MenuItem
                onClick={(event) => {
                  event.stopPropagation();
                  setMenuOpen(false);
                  onUsePrompt(preset);
                }}
              >
                <TextPlus width={14} height={14} />
                <span>{t('styleCatalog.useAsPrompt')}</span>
              </MenuItem>
            ) : null}
            <MenuItem
              onClick={(event) => {
                event.stopPropagation();
                onToggleFavorite(preset.id);
                setMenuOpen(false);
              }}
            >
              {favorite ? (
                <HeartSolid width={14} height={14} className="text-rose-400" />
              ) : (
                <Heart width={14} height={14} />
              )}
              <span>{favorite ? t('imageMenu.removeFavorite') : t('imageMenu.addFavorite')}</span>
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}
