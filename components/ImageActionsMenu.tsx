import { extensionActions, runExtensionAction, useCodeExtensions } from '../lib/codeExtensionState';
import { extensionIcon } from '../lib/extensionIcons';
import { canUseRecipe } from '../lib/recipeIdentity';
import React from 'react';
import {
  IconClipboardFilled as CopyText,
  IconCopyFilled as Copy,
  IconExternalLink as ExternalLink,
  IconFileImport as FileImport,
  IconFolderOpenFilled as FolderOpen,
  IconPencilFilled as Brush,
  IconDownloadFilled as Download,
  IconCube as Cube,
  IconArrowsMaximize as Expand,
  IconArrowsMinimize as Minimize,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconCirclePlusFilled as PlusCircle,
  IconRefresh as Refresh,
  IconSparklesFilled as Sparks,
  IconTrashFilled as Trash,
  IconFolderFilled as Folder,
  IconHash as Hashtag,
  IconPhotoFilled as MediaImage,
  IconSun as Sun,
  IconClockFilled as Clock,
  IconCursorText as RenameIcon,
} from '@tabler/icons-react';
import type { GeneratedImageWithConfig } from '../types';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from './ui/menu';
import { ImageOrganizationPicker } from './ImageOrganizationPicker';
import { useToastUi } from '../contexts/GlobalContext';
import { exportCatalogModel } from './model/exportModel';
import { useT } from '../lib/i18n';
import { openCatalogImageFolder } from '../services/studio-api/catalog';
import { useImageRename } from '../contexts/ImageRenameContext';
import { isPromptPending, usePromptImage } from '../hooks/usePromptImage';
import { resolveStudioApiBase } from '../services/studioRuntime';

function originalImageHref(image: GeneratedImageWithConfig) {
  if (image.sourceExists === false) return null;
  const source = image.sourceUrl?.trim() || image.src;
  if (!source || (!image.sourceUrl && source === image.thumbnail)) return null;
  try {
    const url = new URL(source, window.location.href);
    return ['http:', 'https:'].includes(url.protocol) && url.searchParams.get('variant') !== 'thumb'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function isLocalStudio() {
  const loopback = (hostname: string) => ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  return loopback(window.location.hostname) && loopback(new URL(resolveStudioApiBase()).hostname);
}

export function ImageActionsMenu({
  image,
  workspaceId,
  open,
  onOpenChange,
  triggerRef,
  anchorPoint,
  onReference,
  onEditImage,
  fullscreen,
  onRelight,
  onContinueGoogle,
  onUpscaleGoogle,
  onFavorite,
  onDownload,
  onDownloadWithoutMetadata,
  onCopyPrompt,
  onCopyImage,
  onConvert,
  onLoadConfig,
  onLoadFromImage,
  onRegenerate,
  onDelete,
  onSaved,
  showOrganize = true,
}: {
  image: GeneratedImageWithConfig;
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  anchorPoint?: { x: number; y: number } | null;
  onReference?: () => void;
  onEditImage?: () => void;
  fullscreen?: { active: boolean; toggle: () => void };
  onRelight?: () => void;
  onContinueGoogle?: () => void;
  onUpscaleGoogle?: () => void;
  onFavorite?: () => void;
  onDownload?: () => void;
  onDownloadWithoutMetadata?: () => void;
  onCopyPrompt?: () => void;
  onCopyImage?: () => void;
  onConvert?: () => void;
  onLoadConfig?: () => void;
  onLoadFromImage?: () => void;
  onRegenerate?: () => void;
  onDelete?: () => void;
  onSaved?: () => void;
  /** The tag and collection submenus; off where the caller shows organization itself. */
  showOrganize?: boolean;
}) {
  const { addToast } = useToastUi();
  const actions = extensionActions(useCodeExtensions(), 'image');
  const { t } = useT();
  const originalHref = originalImageHref(image);
  const hasOriginal = image.sourceExists !== false;
  const isSvg = image.mimeType === 'image/svg+xml';
  const promptImage = usePromptImage(
    image,
    open && Boolean(onCopyPrompt || onLoadConfig || onRegenerate),
  );
  const promptPending = isPromptPending(promptImage);
  const regenerate = canUseRecipe(promptImage.config.recipeId) ? onRegenerate : undefined;
  const hasPrompt =
    Boolean(promptImage.config.prompt?.trim()) ||
    promptPending ||
    (!promptImage.detailLevel && promptImage.origin !== 'imported');
  const canOpenFolder = hasOriginal && Boolean(image.localPath) && isLocalStudio();
  const openRename = useImageRename();
  // Uploaded references keep the name they arrived with.
  const canRename = Boolean(openRename) && hasOriginal && image.origin !== 'input';
  const handleCopySvg = () => {
    if (!originalHref) return;
    void fetch(originalHref)
      .then((res) => {
        if (!res.ok) throw new Error('Could not read SVG source.');
        return res.text();
      })
      .then((svgText) => navigator.clipboard.writeText(svgText))
      .then(() => addToast(t('imageMenu.svgCopied'), 'success'))
      .catch((error: unknown) =>
        addToast(error instanceof Error ? error.message : t('imageMenu.svgCopyFailed'), 'error'),
      );
  };
  const closeMenu = () => {
    onOpenChange(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  const run = (action: () => void) => {
    action();
    closeMenu();
  };
  const FullscreenIcon = fullscreen?.active ? Minimize : Expand;
  const FavoriteIcon = image.isFavorite ? HeartSolid : Heart;
  return (
    <Menu open={open} onOpenChange={onOpenChange} modal={false} context={Boolean(anchorPoint)}>
      <MenuContent
        anchor={
          anchorPoint
            ? { getBoundingClientRect: () => new DOMRect(anchorPoint.x, anchorPoint.y, 0, 0) }
            : (triggerRef.current ?? undefined)
        }
        initialFocus="first-item"
        finalFocus={() => triggerRef.current}
        sideOffset={anchorPoint ? 0 : 6}
        side="bottom"
        align={anchorPoint ? 'start' : 'end'}
        // The menu is long: it moves to where it fits whole instead of running past the window.
        collisionAvoidance={{ side: anchorPoint ? 'shift' : 'flip', align: 'shift' }}
        className="library-image-menu"
        aria-label={t('create.preview.imageActions')}
        onClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.stopPropagation();
        }}
      >
        {fullscreen && (
          <MenuItem onSelect={() => run(fullscreen.toggle)}>
            <FullscreenIcon width={15} />
            {fullscreen.active ? t('viewer.exitFullscreen') : t('viewer.enterFullscreen')}
          </MenuItem>
        )}
        {onRelight ? (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onRelight)}>
            <Sun width={15} />
            {t('viewer.relight')}
          </MenuItem>
        ) : null}
        {onReference ? (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onReference)}>
            <PlusCircle width={15} />
            {t('imageMenu.useAsReference')}
          </MenuItem>
        ) : null}
        {onEditImage && !isSvg ? (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onEditImage)}>
            <Brush width={15} />
            {t('imageMenu.editMask')}
          </MenuItem>
        ) : null}
        {onContinueGoogle && image.googleInteractionId ? (
          <MenuItem onSelect={() => run(onContinueGoogle)}>
            <Sparks width={15} />
            {t('imageMenu.continueGoogle')}
          </MenuItem>
        ) : null}
        {onUpscaleGoogle && !isSvg ? (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onUpscaleGoogle)}>
            <Expand width={15} />
            {t('imageMenu.upscaleGoogle')}
          </MenuItem>
        ) : null}
        {isSvg && originalHref ? (
          <MenuItem onSelect={() => run(handleCopySvg)}>
            <Copy width={15} />
            {t('imageMenu.copySvg')}
          </MenuItem>
        ) : null}
        {actions.map(({ extension, action, label }) => {
          const Icon = extensionIcon(extension);
          return (
            <MenuItem
              key={extension.id + ':' + action.id}
              disabled={!hasOriginal}
              onSelect={() =>
                run(() => {
                  runExtensionAction(extension.id, action.id, {
                    imageIds: [image.id],
                    prompt: image.origin === 'input' ? undefined : image.config.prompt?.trim(),
                  });
                })
              }
            >
              <Icon size={15} />
              {label}
            </MenuItem>
          );
        })}
        {onFavorite ? (
          <MenuItem onSelect={() => run(onFavorite)}>
            <FavoriteIcon width={15} />
            {image.isFavorite ? t('imageMenu.removeFavorite') : t('imageMenu.addFavorite')}
          </MenuItem>
        ) : null}
        {(showOrganize ? (['tag', 'collection'] as const) : []).map((kind) => (
          <MenuSub key={kind}>
            <MenuSubTrigger
              label={kind === 'tag' ? t('imageMenu.tags') : t('imageMenu.collections')}
            >
              {kind === 'tag' ? <Hashtag width={15} /> : <Folder width={15} />}
              {kind === 'tag' ? t('imageMenu.tags') : t('imageMenu.collections')}
            </MenuSubTrigger>
            <MenuSubContent
              className="w-[278px] max-h-[min(80vh,480px)] overflow-y-auto"
              aria-label={kind === 'tag' ? t('imageMenu.tags') : t('imageMenu.collections')}
            >
              <ImageOrganizationPicker
                kind={kind}
                workspaceId={workspaceId}
                images={[image]}
                onSaved={onSaved}
                inMenu
              />
            </MenuSubContent>
          </MenuSub>
        ))}
        <MenuSeparator className="first:hidden" />
        {hasPrompt && onCopyPrompt ? (
          <MenuItem disabled={promptPending} onSelect={() => run(onCopyPrompt)}>
            <CopyText width={15} />
            {t('imageMenu.copyPrompt')}
          </MenuItem>
        ) : null}
        {onCopyImage && (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onCopyImage)}>
            <Copy width={15} />
            {t('imageMenu.copyImage')}
          </MenuItem>
        )}
        {originalHref ? (
          <MenuItem
            render={
              <a
                href={originalHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('imageMenu.openNewTab')}
              />
            }
            onSelect={closeMenu}
          >
            <ExternalLink width={15} />
            {t('imageMenu.openNewTab')}
          </MenuItem>
        ) : (
          <MenuItem disabled data-tooltip={t('imageMenu.noBrowserUrl')}>
            <ExternalLink width={15} />
            {t('imageMenu.openNewTab')}
          </MenuItem>
        )}
        <MenuItem
          disabled={!canOpenFolder}
          data-tooltip={canOpenFolder ? undefined : t('imageMenu.openFolderHint')}
          onSelect={() =>
            run(() => {
              void openCatalogImageFolder(image.id).catch((error: unknown) =>
                addToast(
                  error instanceof Error ? error.message : t('imageMenu.openFolderFailed'),
                  'error',
                ),
              );
            })
          }
        >
          <FolderOpen width={15} />
          {t('imageMenu.openFolder')}
        </MenuItem>
        {canRename ? (
          <MenuItem onSelect={() => run(() => openRename?.([image.id]))}>
            <RenameIcon width={15} />
            {t('library.rename.action')}
          </MenuItem>
        ) : null}
        {onDownload ? (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onDownload)}>
            <Download width={15} />
            {t('imageMenu.download')}
          </MenuItem>
        ) : null}
        {onDownloadWithoutMetadata && !isSvg ? (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onDownloadWithoutMetadata)}>
            <Download width={15} />
            {t('imageMenu.downloadWithoutMetadata')}
          </MenuItem>
        ) : null}
        {image.hasModel ? (
          <MenuItem
            onSelect={() =>
              run(() => {
                void exportCatalogModel(image.id).catch(() =>
                  addToast(t('model.exportFailed'), 'error'),
                );
              })
            }
          >
            <Cube width={15} />
            {t('model.export')}
          </MenuItem>
        ) : null}
        {onConvert && (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onConvert)}>
            <MediaImage width={15} />
            {t('imageMenu.convert')}
          </MenuItem>
        )}
        {(hasPrompt && onLoadConfig) || (onLoadFromImage && !isSvg) || regenerate ? (
          <MenuSeparator />
        ) : null}
        {hasPrompt && onLoadConfig ? (
          <MenuItem disabled={promptPending} onSelect={() => run(onLoadConfig)}>
            <Clock width={15} />
            {t('imageMenu.loadConfig')}
          </MenuItem>
        ) : null}
        {onLoadFromImage && !isSvg ? (
          <MenuItem disabled={!hasOriginal} onSelect={() => run(onLoadFromImage)}>
            <FileImport width={15} />
            {t('imageMenu.loadFromImage')}
          </MenuItem>
        ) : null}
        {regenerate ? (
          <MenuItem disabled={promptPending} onSelect={() => run(regenerate)}>
            <Refresh width={15} />
            {t('imageMenu.regenerate')}
          </MenuItem>
        ) : null}
        {onDelete ? <MenuSeparator /> : null}
        {onDelete ? (
          <MenuItem variant="destructive" onSelect={() => run(onDelete)}>
            <Trash width={15} />
            {t('imageMenu.trash')}
          </MenuItem>
        ) : null}
      </MenuContent>
    </Menu>
  );
}
