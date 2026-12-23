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
  IconMinus as Minus,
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
import { splitStyleDisplayName } from './styles/runtimeTypes';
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
  /** Its detail is open beside the list. */
  open?: boolean;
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

/** The name shows as a tooltip only when the card cannot hold all of it. */
function isNameCut(card: HTMLElement) {
  return [...card.querySelectorAll('.style-card-name > *')].some(
    (line) => line.scrollWidth > line.clientWidth || line.scrollHeight > line.clientHeight + 1,
  );
}

function StylePresetCardImageArea({
  activeCardImage,
  preset,
  name,
  active,
  FadeImageComponent,
}: Pick<StylePresetCardProps, 'preset' | 'active' | 'FadeImageComponent'> & {
  activeCardImage: StylePresetCardImage | null;
  name: string;
}) {
  return (
    <span className="style-card-media">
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
        <span className="style-card-no-image">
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
    </span>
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
  open = false,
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
  const { title, reference } = splitStyleDisplayName(presetDisplayName);
  const applyLabel = workflowPromptOnly
    ? t('styleCatalog.addToPrompt', { name: presetDisplayName })
    : t(active ? 'styleCatalog.remove' : 'styleCatalog.select', { name: presetDisplayName });

  return (
    <article
      data-style-preset-card={preset.id}
      data-style-pack-id={packId}
      data-style-category={preset.category || 'General'}
      data-style-image-kind={activeCardImage?.kind ?? 'empty'}
      data-style-image-src={activeCardImage?.src ?? ''}
      data-style-image-label={activeCardImage?.label ?? ''}
      data-style-source-pack-id={sourceProvenance?.sourcePackId ?? ''}
      data-style-source-category={sourceProvenance?.sourceCategory ?? ''}
      data-style-collection-role={sourceProvenance?.collectionRole ?? ''}
      data-selected={active}
      data-open={open}
      className="style-preset-tile"
    >
      <Button
        variant="ghost"
        type="button"
        aria-label={
          previewOnClick ? t('styleCatalog.previewStyle', { name: presetDisplayName }) : applyLabel
        }
        aria-pressed={previewOnClick || workflowPromptOnly ? undefined : active}
        disabled={!previewOnClick && selectionDisabled}
        data-tooltip={presetDisplayName}
        data-tooltip-side="bottom"
        onPointerOver={(event) =>
          event.currentTarget.toggleAttribute('data-tooltip-off', !isNameCut(event.currentTarget))
        }
        onClick={() => (previewOnClick ? onInspect(preset) : onApply(preset))}
        className="style-card-hit"
      >
        <StylePresetCardImageArea
          activeCardImage={activeCardImage}
          preset={preset}
          name={presetDisplayName}
          active={active}
          FadeImageComponent={FadeImageComponent}
        />
        <span className="style-card-name">
          <span data-alone={reference ? undefined : ''}>{title}</span>
          {reference ? <small>{reference}</small> : null}
        </span>
      </Button>
      <div className="style-card-corner">
        {previewOnClick ? (
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={applyLabel}
            data-tooltip={t(
              workflowPromptOnly
                ? 'styleCatalog.addToPromptShort'
                : active
                  ? 'styleCatalog.removeFromMix'
                  : 'styleCatalog.addToMix',
            )}
            disabled={selectionDisabled}
            onClick={() => onApply(preset)}
          >
            {active && !workflowPromptOnly ? (
              <Minus width={15} height={15} />
            ) : (
              <Plus width={15} height={15} />
            )}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={t(favorite ? 'styleCatalog.unfavorite' : 'styleCatalog.favorite', {
            name: presetDisplayName,
          })}
          data-tooltip={favorite ? t('imageMenu.removeFavorite') : t('imageMenu.addFavorite')}
          aria-pressed={favorite}
          onClick={() => onToggleFavorite(preset.id)}
          className="style-card-favorite"
        >
          {favorite ? (
            <HeartSolid width={14} height={14} className="text-rose-400" />
          ) : (
            <Heart width={14} height={14} />
          )}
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
    <>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="icon"
        type="button"
        aria-label={t('styleCatalog.actionsName', { name: presetDisplayName })}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        data-tooltip={t('library.panel.actions')}
        onClick={() => setMenuOpen((current) => !current)}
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
    </>
  );
}
