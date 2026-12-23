import { extensionActions, runExtensionAction, useCodeExtensions } from '../lib/codeExtensionState';
import { extensionIcon } from '../lib/extensionIcons';
import { canUseRecipe } from '../lib/recipeIdentity';
import React from 'react';
import {
  IconArrowsExchange as Move,
  IconArrowsMaximize as Expand,
  IconArrowsMinimize as Minimize,
  IconClipboardFilled as CopyText,
  IconClockFilled as Clock,
  IconCode as Code,
  IconCopyFilled as Copy,
  IconCube as Cube,
  IconCursorText as Rename,
  IconDownloadFilled as Download,
  IconExternalLink as ExternalLink,
  IconFileFilled as File,
  IconFileImport as FileImport,
  IconFolderOpenFilled as FolderOpen,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconPaperclip as Paperclip,
  IconPencilFilled as Brush,
  IconPhotoFilled as Photo,
  IconSparkles as Variation,
  IconSend as Send,
  IconSparklesFilled as Sparks,
  IconSun as Sun,
  IconTagsFilled as Tags,
  IconTrashFilled as Trash,
} from '@tabler/icons-react';
import { DEFAULT_WORKSPACE_ID } from '../packages/shared/src/workspaceContracts';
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
import { useToastUi } from '../contexts/GlobalContext';
import { exportCatalogModel } from './model/exportModel';
import { useT } from '../lib/i18n';
import { openCatalogImageFolder } from '../services/studio-api/catalog';
import { useImageDialogs } from '../contexts/ImageDialogsContext';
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

/** Rows about one thing in a submenu; a row that would be alone in it stays in the menu. */
function submenu(
  key: string,
  label: string,
  icon: React.ReactNode,
  items: (React.ReactElement | null)[],
) {
  const rows = items.filter(Boolean);
  if (rows.length < 2) return rows[0] ?? null;
  return (
    <MenuSub key={key}>
      <MenuSubTrigger label={label}>
        {icon}
        {label}
      </MenuSubTrigger>
      <MenuSubContent className="library-image-menu" aria-label={label}>
        {rows}
      </MenuSubContent>
    </MenuSub>
  );
}

/**
 * The one menu of an image, for Create, the Library and the viewer. Each surface gives only the
 * actions that it does not already show beside the image.
 */
export function ImageActionsMenu({
  image,
  workspaceId,
  open,
  onOpenChange,
  triggerRef,
  anchorPoint,
  shortcuts = false,
  onOpen,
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
  /** Shows the keys that do the same thing on the surface behind the menu. */
  shortcuts?: boolean;
  onOpen?: () => void;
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
  /** Tags and collections; off where the caller shows organization itself. */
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
  const dialogs = useImageDialogs();
  const ownWorkspace =
    image.workspaceId || (workspaceId === '@all' ? DEFAULT_WORKSPACE_ID : workspaceId);
  // Uploaded references keep the name they arrived with.
  const canRename = hasOriginal && image.origin !== 'input';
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
  // One group for each question: what to make from the image, where it lives, and what leaves it.
  const create = [
    fullscreen ? (
      <MenuItem key="fullscreen" onSelect={() => run(fullscreen.toggle)}>
        <FullscreenIcon width={15} />
        {fullscreen.active ? t('viewer.exitFullscreen') : t('viewer.enterFullscreen')}
      </MenuItem>
    ) : null,
    onRelight ? (
      <MenuItem key="relight" disabled={!hasOriginal} onSelect={() => run(onRelight)}>
        <Sun width={15} />
        {t('viewer.relight')}
      </MenuItem>
    ) : null,
    onOpen ? (
      <MenuItem key="open" shortcut={shortcuts ? '↵' : undefined} onSelect={() => run(onOpen)}>
        <Expand width={15} />
        {t('imageMenu.open')}
      </MenuItem>
    ) : null,
    regenerate ? (
      <MenuItem key="regenerate" disabled={promptPending} onSelect={() => run(regenerate)}>
        <Variation width={15} />
        {t('imageMenu.regenerate')}
      </MenuItem>
    ) : null,
    onEditImage && !isSvg ? (
      <MenuItem key="edit" disabled={!hasOriginal} onSelect={() => run(onEditImage)}>
        <Brush width={15} />
        {t('imageMenu.editMask')}
      </MenuItem>
    ) : null,
    onReference ? (
      <MenuItem key="reference" disabled={!hasOriginal} onSelect={() => run(onReference)}>
        <Paperclip width={15} />
        {t('imageMenu.useAsReference')}
      </MenuItem>
    ) : null,
    hasPrompt && onLoadConfig ? (
      <MenuItem key="reuse" disabled={promptPending} onSelect={() => run(onLoadConfig)}>
        <Clock width={15} />
        {t('imageMenu.loadConfig')}
      </MenuItem>
    ) : null,
    onContinueGoogle && image.googleInteractionId ? (
      <MenuItem key="continue-google" onSelect={() => run(onContinueGoogle)}>
        <Sparks width={15} />
        {t('imageMenu.continueGoogle')}
      </MenuItem>
    ) : null,
    onUpscaleGoogle && !isSvg ? (
      <MenuItem key="upscale-google" disabled={!hasOriginal} onSelect={() => run(onUpscaleGoogle)}>
        <Expand width={15} />
        {t('imageMenu.upscaleGoogle')}
      </MenuItem>
    ) : null,
  ];
  const keep = [
    onFavorite ? (
      <MenuItem key="favorite" onSelect={() => run(onFavorite)}>
        <FavoriteIcon width={15} />
        {image.isFavorite ? t('imageMenu.removeFavorite') : t('imageMenu.addFavorite')}
      </MenuItem>
    ) : null,
    dialogs && showOrganize ? (
      <MenuItem
        key="organize"
        onSelect={() => run(() => dialogs.organize(image, ownWorkspace, onSaved))}
      >
        <Tags width={15} />
        {t('imageMenu.organize')}
      </MenuItem>
    ) : null,
    dialogs && hasOriginal && !image.deletedAt ? (
      <MenuItem key="move" onSelect={() => run(() => dialogs.move(image.id, ownWorkspace))}>
        <Move width={15} />
        {t('imageMenu.move')}
      </MenuItem>
    ) : null,
    dialogs && canRename ? (
      <MenuItem
        key="rename"
        shortcut={shortcuts ? 'F2' : undefined}
        onSelect={() => run(() => dialogs.rename([image.id]))}
      >
        <Rename width={15} />
        {t('library.rename.action')}
      </MenuItem>
    ) : null,
  ];
  const copies = [
    onCopyImage ? (
      <MenuItem key="copy-image" disabled={!hasOriginal} onSelect={() => run(onCopyImage)}>
        <Photo width={15} />
        {t('imageMenu.copyImage')}
      </MenuItem>
    ) : null,
    hasPrompt && onCopyPrompt ? (
      <MenuItem key="copy-prompt" disabled={promptPending} onSelect={() => run(onCopyPrompt)}>
        <CopyText width={15} />
        {t('imageMenu.copyPrompt')}
      </MenuItem>
    ) : null,
    isSvg && originalHref ? (
      <MenuItem key="copy-svg" onSelect={() => run(handleCopySvg)}>
        <Code width={15} />
        {t('imageMenu.copySvg')}
      </MenuItem>
    ) : null,
  ];
  const sends = actions.map(({ extension, action, label }) => {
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
  });
  const file = [
    onConvert ? (
      <MenuItem key="convert" disabled={!hasOriginal} onSelect={() => run(onConvert)}>
        <Photo width={15} />
        {t('imageMenu.convert')}
      </MenuItem>
    ) : null,
    onDownloadWithoutMetadata && !isSvg ? (
      <MenuItem
        key="download-plain"
        disabled={!hasOriginal}
        onSelect={() => run(onDownloadWithoutMetadata)}
      >
        <Download width={15} />
        {t('imageMenu.downloadWithoutMetadata')}
      </MenuItem>
    ) : null,
    image.hasModel ? (
      <MenuItem
        key="export-model"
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
    ) : null,
    onLoadFromImage && !isSvg ? (
      <MenuItem key="load-setup" disabled={!hasOriginal} onSelect={() => run(onLoadFromImage)}>
        <FileImport width={15} />
        {t('imageMenu.loadFromImage')}
      </MenuItem>
    ) : null,
    originalHref ? (
      <MenuItem
        key="new-tab"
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
      <MenuItem key="new-tab" disabled data-tooltip={t('imageMenu.noBrowserUrl')}>
        <ExternalLink width={15} />
        {t('imageMenu.openNewTab')}
      </MenuItem>
    ),
    <MenuItem
      key="folder"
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
    </MenuItem>,
  ];
  const take = [
    onDownload ? (
      <MenuItem key="download" disabled={!hasOriginal} onSelect={() => run(onDownload)}>
        <Download width={15} />
        {t('imageMenu.download')}
      </MenuItem>
    ) : null,
    submenu('copy', t('imageMenu.copy'), <Copy width={15} />, copies),
    submenu('send', t('imageMenu.sendTo'), <Send width={15} />, sends),
    submenu('file', t('imageMenu.file'), <File width={15} />, file),
  ];
  const groups = [
    create,
    keep,
    take,
    [
      onDelete ? (
        <MenuItem
          key="trash"
          variant="destructive"
          shortcut={shortcuts ? t('imageMenu.deleteKey') : undefined}
          onSelect={() => run(onDelete)}
        >
          <Trash width={15} />
          {t('imageMenu.trash')}
        </MenuItem>
      ) : null,
    ],
  ].filter((rows) => rows.some(Boolean));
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
        // It moves to where it fits whole instead of running past the window.
        collisionAvoidance={{ side: anchorPoint ? 'shift' : 'flip', align: 'shift' }}
        className="library-image-menu"
        aria-label={t('create.preview.imageActions')}
        onClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.stopPropagation();
        }}
      >
        {groups.map((rows, index) => (
          <React.Fragment key={index}>
            {index ? <MenuSeparator /> : null}
            {rows}
          </React.Fragment>
        ))}
      </MenuContent>
    </Menu>
  );
}
