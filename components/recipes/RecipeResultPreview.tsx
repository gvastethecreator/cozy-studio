import { ProviderBadge } from '../ProviderBadge';
import { imageProvider } from '../../lib/providerBrand';
import { Button } from '@/components/ui/button';
import type { UseCatalogResult } from '../../hooks/useCatalogPage';
import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconCircleHalf2 as ViewOptions,
  IconDots as More,
  IconDownloadFilled as Download,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconLoader2 as Loader,
  IconMinus as Minus,
  IconMaximize as Fit,
  IconPencilFilled as Edit,
  IconPlus as Plus,
  IconSparkles as Variation,
} from '@tabler/icons-react';
import { writeCatalogImageDrag } from '../../lib/catalogImageDrag';

import { buildCarouselThumbnailWindow } from '../../lib/imageCarouselThumbnails';
import { useImagePanZoom } from '../../lib/imagePanZoom';
import { useEnginePlayer } from '../../lib/animation';
import { useImagePresentation } from '../../hooks/useImagePresentation';
import { runProgressText, type RunProgress } from '../../hooks/useRunProgress';
import { useHorizontalDragScroll } from '../../hooks/useHorizontalDragScroll';
import { requestStudioOpen } from '../../hooks/useStudioOpenRequest';
import { useToastUi } from '../../contexts/GlobalContext';
import { useImageConversion } from '../../contexts/ImageConversionContext';
import type { Attachment, GeneratedImageWithConfig } from '../../types';
import { copyImageToClipboard, downloadImage, generateSmartFilename } from '../../utils/fileUtils';
import { formatPercent, t, useT } from '../../lib/i18n';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { useTheme } from '../../hooks/useTheme';
import { EmptyState } from '../EmptyState';
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import Tooltip from '../StudioTooltip';
import { RunPlaces, RunPlacesHeader } from './RunPlaces';
import { useRunStage } from './useRunStage';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { canUseRecipe } from '../../lib/recipeIdentity';
import { getCatalogImageDetail } from '../../services/studio-api/catalog';
import {
  buildGenerationConfigFromCatalogImage,
  getCatalogRegenerateIssue,
} from '../../utils/catalogImageGenerationConfig';

const ImageActionsMenu = React.lazy(() =>
  import('../ImageActionsMenu').then((module) => ({ default: module.ImageActionsMenu })),
);

// How far the thumbnails travel in from their edge when they change position.
const THUMBNAIL_ENTER_OFFSET = 24;

type StageBackground = 'dark' | 'light' | 'checkered';
type NavSide = 'prev' | 'next' | null;

function hasFineHoverPointer() {
  if (typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function useResultCanvasNavigation(isStage: boolean, imageCount: number, selectedIndex: number) {
  const [navSide, setNavSide] = useState<NavSide>(null);
  const [canvasFocused, setCanvasFocused] = useState(false);
  const fineHover = hasFineHoverPointer();
  const canNavigate = isStage && imageCount > 1;
  const showPrevNav =
    canNavigate && selectedIndex > 0 && (!fineHover || canvasFocused || navSide === 'prev');
  const showNextNav =
    canNavigate &&
    selectedIndex >= 0 &&
    selectedIndex < imageCount - 1 &&
    (!fineHover || canvasFocused || navSide === 'next');
  const handleCanvasPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = rect.width || event.currentTarget.clientWidth || 1;
    const x = event.clientX - rect.left;
    setNavSide(x < width / 2 ? 'prev' : 'next');
  }, []);

  return {
    navSide,
    setNavSide,
    setCanvasFocused,
    showPrevNav,
    showNextNav,
    handleCanvasPointerMove,
  };
}

function useRecipeResultSelection(
  images: GeneratedImageWithConfig[],
  history: UseCatalogResult | undefined,
  externalSelectedId: string | null | undefined,
  onSelectId: ((id: string) => void) | undefined,
) {
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const selectedId = externalSelectedId === undefined ? localSelectedId : externalSelectedId;
  const setSelectedId = onSelectId ?? setLocalSelectedId;
  const previousIndex = useRef(0);
  const previousScope = useRef(history?.scopeKey);
  const fallbackIndex =
    previousScope.current === history?.scopeKey
      ? Math.min(previousIndex.current, Math.max(0, images.length - 1))
      : 0;
  const requestedImage = images.find((image) => image.id === selectedId) ?? images[fallbackIndex];
  const selectedIndex = requestedImage
    ? images.findIndex((image) => image.id === requestedImage.id)
    : -1;
  useEffect(() => {
    if (previousScope.current !== history?.scopeKey) {
      previousIndex.current = 0;
      previousScope.current = history?.scopeKey;
    }
    if (selectedIndex >= 0) previousIndex.current = selectedIndex;
  }, [selectedIndex, history?.scopeKey]);
  useEffect(() => {
    if (
      history?.hasMore &&
      !history.isLoading &&
      !history.error &&
      selectedIndex >= images.length - 12
    )
      void history.loadMore();
  }, [history, images.length, selectedIndex]);
  return { requestedImage, selectedIndex, setSelectedId };
}

function useRecipeResultPreviewController({
  images,
  reference,
  onOpen,
  onToggleFavorite,
  onUseAsSource,
  variant = 'default',
  emptyTitle = t('create.preview.emptyTitle'),
  isGenerating = false,
  run = null,
  history,
  selectedId: externalSelectedId,
  onSelectId,
}: {
  images: GeneratedImageWithConfig[];
  reference?: Attachment;
  onOpen?: (image: GeneratedImageWithConfig) => void;
  onToggleFavorite?: (id: string) => void;
  onUseAsSource?: (image: GeneratedImageWithConfig) => void;
  variant?: 'default' | 'stage';
  emptyTitle?: string;
  isGenerating?: boolean;
  run?: RunProgress | null;
  history?: UseCatalogResult;
  selectedId?: string | null;
  onSelectId?: (id: string) => void;
}) {
  const { addToast } = useToastUi();
  const openConversion = useImageConversion();
  const [showReference, setShowReference] = useState(false);
  const { appearance } = useTheme();
  // Until the user picks one, the canvas follows the theme.
  const [chosenBackground, setBackground] = useLocalStorage<StageBackground | null>(
    'cozy-studio-canvas-background',
    null,
  );
  const background = chosenBackground ?? (appearance === 'light' ? 'light' : 'dark');
  const [showPrompt, setShowPrompt] = useLocalStorage('cozy-studio-canvas-prompt', false);
  const { requestedImage, selectedIndex, setSelectedId } = useRecipeResultSelection(
    images,
    history,
    externalSelectedId,
    onSelectId,
  );
  const requestedSrc =
    showReference || !requestedImage
      ? reference?.dataUrl
      : (requestedImage.sourceUrl ?? requestedImage.src);
  const presentation = useImagePresentation(
    { image: requestedImage, showReference },
    requestedSrc,
    history?.scopeKey,
  );
  const { image: selected, showReference: displayedReference } = presentation.value;
  const src = presentation.src;
  const isStage = variant === 'stage';
  const runStage = useRunStage(
    isStage ? run : null,
    presentation.pending ? null : (selected?.id ?? null),
    setSelectedId,
  );
  const canCompare = Boolean(isStage && reference && selected);
  const panZoom = useImagePanZoom(isStage && Boolean(src), src);
  const stripRef = useRef<HTMLDivElement>(null);
  const stripDrag = useHorizontalDragScroll(stripRef);
  const { thumbnails } = useContext(RecipeWorkbenchContext);
  // Only the stage has a side column; the inline preview in a workflow page keeps its row.
  const stripPosition = isStage ? (thumbnails?.position ?? 'right') : 'below';
  useThumbnailPositionMotion(stripRef, stripPosition);
  const thumbnailWindow = useMemo(
    () => buildCarouselThumbnailWindow(images, Math.max(selectedIndex, 0)),
    [images, selectedIndex],
  );
  const navigation = useResultCanvasNavigation(isStage, images.length, selectedIndex);
  const requestedImageId = requestedImage?.id;

  // Keep the selected thumbnail inside the strip; only the strip scrolls, never the page.
  useEffect(() => {
    const strip = stripRef.current;
    const thumb = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !thumb || !requestedImageId) return;
    const stripBox = strip.getBoundingClientRect();
    const thumbBox = thumb.getBoundingClientRect();
    const margin = 32;
    const vertical = stripPosition === 'right';
    const start = vertical ? thumbBox.top - stripBox.top : thumbBox.left - stripBox.left;
    const end = vertical ? thumbBox.bottom - stripBox.bottom : thumbBox.right - stripBox.right;
    const delta = start < margin ? start - margin : end > -margin ? end + margin : 0;
    if (!delta) return;
    if (vertical) strip.scrollTop += delta;
    else strip.scrollLeft += delta;
  }, [requestedImageId, stripPosition]);

  const selectIndex = (index: number) => {
    const image = images[index];
    if (!image) return;
    setSelectedId(image.id);
    setShowReference(false);
    runStage.close();
  };

  /** An image of the run may not be in the list of results yet: then the viewer opens it. */
  const selectImage = (imageId: string, imageIds: string[]) => {
    const index = images.findIndex((image) => image.id === imageId);
    if (index >= 0) selectIndex(index);
    else requestStudioOpen({ kind: 'image', imageId, imageIds });
  };

  const handleCopy = async (image?: GeneratedImageWithConfig) => {
    const source = image ? (image.sourceUrl ?? image.src) : src;
    if (!source) return;
    try {
      await copyImageToClipboard(source);
      addToast(t('image.copiedToClipboard'), 'success');
    } catch (error) {
      addToast(error instanceof Error ? error.message : t('viewer.copyImageFailed'), 'error');
    }
  };

  const handleDownload = async (image?: GeneratedImageWithConfig) => {
    const source = image ? (image.sourceUrl ?? image.src) : src;
    const target = image ?? selected;
    if (!source) return;
    try {
      await downloadImage(
        source,
        target
          ? generateSmartFilename(
              target.config.prompt,
              target.id,
              target.config.model,
              target.config.aspectRatio,
              undefined,
              target.mimeType,
              target.localPath,
            )
          : 'reference.png',
      );
    } catch (error) {
      addToast(
        error instanceof Error ? error.message : t('create.preview.downloadFailed'),
        'error',
      );
    }
  };

  return {
    isStage,
    variant,
    background,
    isGenerating,
    run,
    runStage,
    presentation,
    displayedReference,
    selected,
    reference,
    showReference,
    setShowReference,
    onOpen,
    src,
    canCompare,
    handleCopy,
    handleDownload,
    openConversion,
    onToggleFavorite,
    onUseAsSource,
    setBackground,
    showPrompt,
    setShowPrompt,
    panZoom,
    ...navigation,
    images,
    selectedIndex,
    selectIndex,
    selectImage,
    emptyTitle,
    stripRef,
    stripDrag,
    stripPosition,
    setStripPosition: isStage ? thumbnails?.setPosition : undefined,
    thumbnailWindow,
    requestedImage,
  };
}

/** Slides the thumbnails in from their new edge when the user moves them. */
function useThumbnailPositionMotion(
  stripRef: React.RefObject<HTMLDivElement | null>,
  position: 'right' | 'below',
) {
  const { play, reduceMotion } = useEnginePlayer();
  const previous = useRef(position);
  useLayoutEffect(() => {
    if (previous.current === position) return;
    previous.current = position;
    const strip = stripRef.current;
    if (!strip || reduceMotion) return;
    const from =
      position === 'right'
        ? { x: THUMBNAIL_ENTER_OFFSET, y: 0 }
        : { x: 0, y: THUMBNAIL_ENTER_OFFSET };
    play(strip, { ...from, opacity: 0 }, { x: 0, y: 0, opacity: 1 });
  }, [position, play, reduceMotion, stripRef]);
}

type RecipeResultPreviewViewModel = ReturnType<typeof useRecipeResultPreviewController>;

/** What Create can do with an image that has its details in the Library. */
function useResultActions(image: GeneratedImageWithConfig | null | undefined) {
  const { imageActions } = useContext(RecipeWorkbenchContext);
  const { addToast } = useToastUi();
  if (!image || !imageActions) return null;
  const withDetail = async (
    action: (config: GeneratedImageWithConfig['config']) => void | Promise<void>,
  ) => {
    try {
      await action(buildGenerationConfigFromCatalogImage(await getCatalogImageDetail(image.id)));
    } catch {
      addToast(t('viewer.actionFailed'), 'error');
    }
  };
  return {
    workspaceId: imageActions.workspaceId,
    copyPrompt: () =>
      void withDetail(async (config) => {
        await navigator.clipboard.writeText(config.prompt ?? '');
        addToast(t('viewer.promptCopied'), 'success');
      }),
    loadConfig: () =>
      void withDetail((config) => imageActions.onLoadConfig(config, { imageId: image.id })),
    regenerate: () =>
      void withDetail((config) => {
        const issue = getCatalogRegenerateIssue(config);
        if (issue) addToast(issue.message, 'info');
        else imageActions.onRegenerate(config);
      }),
    edit: imageActions.onEdit ? () => imageActions.onEdit!(image) : undefined,
    remove: () => imageActions.onDelete(image.id),
  };
}

function WorkspaceImageMenu({
  model,
  open,
  onOpenChange,
  image: contextImage,
  anchorPoint,
  contextTriggerRef,
}: {
  model: RecipeResultPreviewViewModel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  image?: GeneratedImageWithConfig | null;
  anchorPoint?: { x: number; y: number } | null;
  contextTriggerRef: React.RefObject<HTMLElement | null>;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const image = contextImage ?? model.selected;
  const actions = useResultActions(image);
  if (!image || (!contextImage && model.displayedReference) || !actions) return null;
  // The button of the toolbar leaves out the actions that already sit beside it.
  const whole = Boolean(contextImage);
  return (
    <>
      <Tooltip content={t('viewer.moreActions')}>
        <Button
          variant="ghost"
          size="icon"
          ref={triggerRef}
          type="button"
          aria-label={t('viewer.moreActions')}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => {
            contextTriggerRef.current = null;
            onOpenChange(!open);
          }}
        >
          <More width={16} height={16} />
        </Button>
      </Tooltip>
      <React.Suspense fallback={null}>
        {open && (
          <ImageActionsMenu
            image={image}
            workspaceId={actions.workspaceId}
            open={open}
            onOpenChange={onOpenChange}
            triggerRef={contextTriggerRef.current ? contextTriggerRef : triggerRef}
            anchorPoint={contextTriggerRef.current ? anchorPoint : null}
            onOpen={model.onOpen ? () => model.onOpen!(image) : undefined}
            onRegenerate={whole ? actions.regenerate : undefined}
            onEditImage={whole ? actions.edit : undefined}
            onReference={() => model.onUseAsSource?.(image)}
            onLoadConfig={actions.loadConfig}
            onFavorite={whole ? () => model.onToggleFavorite?.(image.id) : undefined}
            onDownload={whole ? () => void model.handleDownload(image) : undefined}
            onCopyImage={() => void model.handleCopy(image)}
            onCopyPrompt={actions.copyPrompt}
            onConvert={model.openConversion ? () => model.openConversion!([image]) : undefined}
            onDelete={actions.remove}
          />
        )}
      </React.Suspense>
    </>
  );
}

function RecipeResultPreviewView({ model }: { model: RecipeResultPreviewViewModel }) {
  useT();
  const { isStage, variant, background, isGenerating, presentation, src, images, run, runStage } =
    model;
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTarget, setMenuTarget] = useState<{
    image: GeneratedImageWithConfig;
    point: { x: number; y: number } | null;
  } | null>(null);
  const contextTriggerRef = useRef<HTMLElement>(null);
  const openImageMenu = (image: GeneratedImageWithConfig, event: React.MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    contextTriggerRef.current = event.currentTarget.querySelector('button') ?? event.currentTarget;
    setMenuTarget({
      image,
      point: event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null,
    });
    setMenuOpen(true);
  };
  const menu = (
    <WorkspaceImageMenu
      model={model}
      open={menuOpen}
      onOpenChange={(open) => {
        setMenuOpen(open);
        if (!open) setMenuTarget(null);
      }}
      image={menuTarget?.image}
      anchorPoint={menuTarget?.point}
      contextTriggerRef={contextTriggerRef}
    />
  );

  return (
    <section
      className={isStage ? 'recipe-result recipe-result-stage' : 'recipe-result'}
      data-result-variant={variant}
      data-stage-background={isStage ? background : undefined}
      aria-label={t('create.preview.resultPreview')}
      aria-busy={isGenerating || presentation.pending}
      data-image-transition={Boolean(presentation.previousSrc)}
      onContextMenu={(event) => {
        if (model.selected && !model.displayedReference && !runStage.isOpen) {
          openImageMenu(model.selected, event);
        }
      }}
    >
      {isGenerating && !isStage && (
        <div className="recipe-result-progress" role="status">
          {t('recipe.result.generating')}
        </div>
      )}
      {!isStage ? <RecipeResultHeading model={model} /> : null}
      {run && runStage.isOpen ? (
        <>
          <RunPlacesHeader run={run} onBack={src ? runStage.close : undefined} />
          {menuTarget ? menu : null}
        </>
      ) : isStage && src ? (
        <RecipeResultToolbar model={model} menu={menu} />
      ) : (
        menu
      )}
      <div className="recipe-result-body" data-strip-position={model.stripPosition}>
        <RecipeResultCanvas model={model} />
        {images.length > 0 && <RecipeResultStrip model={model} onImageMenu={openImageMenu} />}
      </div>
    </section>
  );
}

export const RecipeResultPreview: React.FC<{
  images: GeneratedImageWithConfig[];
  reference?: Attachment;
  onOpen?: (image: GeneratedImageWithConfig) => void;
  onToggleFavorite?: (id: string) => void;
  onUseAsSource?: (image: GeneratedImageWithConfig) => void;
  variant?: 'default' | 'stage';
  emptyTitle?: string;
  isGenerating?: boolean;
  /** The newest run of Create: the canvas keeps a place for each of its images. */
  run?: RunProgress | null;
  history?: UseCatalogResult;
  selectedId?: string | null;
  onSelectId?: (id: string) => void;
}> = (props) => {
  const view = useRecipeResultPreviewController(props);
  return <RecipeResultPreviewView model={view} />;
};

function RecipeResultToolbar({
  model,
  menu,
}: {
  model: RecipeResultPreviewViewModel;
  menu?: React.ReactNode;
}) {
  const { selected, displayedReference, panZoom } = model;
  const zoomRef = useRef<HTMLDivElement>(null);

  return (
    <div className="recipe-result-toolbar">
      <div
        className="recipe-result-toolbar-row"
        role="toolbar"
        aria-label={t('create.preview.selectedActions')}
      >
        {selected && !displayedReference && <ProviderBadge {...imageProvider(selected)} iconOnly />}
        <RecipeResultContext model={model} />
        <RecipeResultImageActions model={model} menu={menu} />
        <div className="result-view-controls">
          <ResultViewMenu model={model} zoomRef={zoomRef} />
          <div
            ref={zoomRef}
            className="recipe-result-zoom"
            role="group"
            aria-label={t('viewer.zoomControls')}
          >
            <Tooltip content={t('viewer.zoomOut')}>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t('viewer.zoomOut')}
                onClick={panZoom.zoomOut}
              >
                <Minus width={14} height={14} />
              </Button>
            </Tooltip>
            <Tooltip content={t('viewer.zoomReset')}>
              <Button
                variant="ghost"
                type="button"
                aria-label={t('viewer.zoomReset')}
                onClick={panZoom.actualSize}
                className="recipe-result-scale"
              >
                {formatPercent(panZoom.scale * 100)}
              </Button>
            </Tooltip>
            <Tooltip content={t('viewer.zoomIn')}>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t('viewer.zoomIn')}
                onClick={panZoom.zoomIn}
              >
                <Plus width={14} height={14} />
              </Button>
            </Tooltip>
            <Tooltip content={t('viewer.fitImage')}>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t('viewer.fitImage')}
                onClick={panZoom.fit}
              >
                <Fit width={15} height={15} />
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>
      {model.showPrompt ? (
        <p
          key={selected?.id}
          className="recipe-result-prompt image-metadata-enter custom-scrollbar"
        >
          {selected?.config.prompt?.trim() || t('create.preview.noPrompt')}
        </p>
      ) : null}
    </div>
  );
}

const STAGE_BACKGROUNDS: readonly StageBackground[] = ['dark', 'light', 'checkered'];

/** How the canvas shows the image. It takes the zoom rows where the toolbar has no room for them. */
function ResultViewMenu({
  model,
  zoomRef,
}: {
  model: RecipeResultPreviewViewModel;
  zoomRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { background, setBackground, panZoom, stripPosition, setStripPosition } = model;
  const [hasZoom, setHasZoom] = useState(false);
  return (
    <Menu
      modal={false}
      onOpenChange={(open) => {
        if (open) setHasZoom(zoomRef.current?.offsetParent === null);
      }}
    >
      <MenuTrigger
        render={<Button variant="ghost" size="icon" />}
        type="button"
        aria-label={t('create.preview.view')}
        data-tooltip={t('create.preview.view')}
      >
        <ViewOptions width={15} height={15} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent side="bottom" align="end" className="w-56 p-1.5">
        <MenuGroup>
          <MenuLabel>{t('viewer.background')}</MenuLabel>
          <MenuRadioGroup
            value={background}
            onValueChange={(value) => setBackground(value as StageBackground)}
          >
            {STAGE_BACKGROUNDS.map((value) => (
              <MenuRadioItem
                key={value}
                value={value}
                label={t(`viewer.background.${value}`)}
                closeOnSelect={false}
              >
                <span className="result-background-swatch" data-viewer-background={value} />
                {t(`viewer.background.${value}`)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        {setStripPosition ? (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuLabel>{t('create.preview.thumbnails')}</MenuLabel>
              <MenuRadioGroup
                value={stripPosition}
                onValueChange={(value) => setStripPosition(value as 'right' | 'below')}
              >
                {(['right', 'below'] as const).map((value) => (
                  <MenuRadioItem
                    key={value}
                    value={value}
                    label={t(`settings.appearance.side.${value}`)}
                    closeOnSelect={false}
                  >
                    {t(`settings.appearance.side.${value}`)}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuGroup>
          </>
        ) : null}
        <MenuSeparator />
        <MenuCheckboxItem
          checked={model.showPrompt}
          onCheckedChange={(checked) => model.setShowPrompt(checked)}
          label={t('create.preview.showPrompt')}
        >
          {t('create.preview.showPrompt')}
        </MenuCheckboxItem>
        {hasZoom ? (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuLabel>{t('viewer.zoomControls')}</MenuLabel>
              <MenuItem closeOnSelect={false} onSelect={panZoom.zoomIn}>
                {t('viewer.zoomIn')}
              </MenuItem>
              <MenuItem closeOnSelect={false} onSelect={panZoom.zoomOut}>
                {t('viewer.zoomOut')}
              </MenuItem>
              <MenuItem onSelect={panZoom.actualSize} shortcut={formatPercent(panZoom.scale * 100)}>
                {t('viewer.zoomReset')}
              </MenuItem>
              <MenuItem onSelect={panZoom.fit}>{t('viewer.fitImage')}</MenuItem>
            </MenuGroup>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}

function RecipeResultCanvas({
  model,
}: {
  model: Pick<
    RecipeResultPreviewViewModel,
    | 'isStage'
    | 'run'
    | 'runStage'
    | 'selectImage'
    | 'background'
    | 'src'
    | 'navSide'
    | 'panZoom'
    | 'handleCanvasPointerMove'
    | 'setNavSide'
    | 'setCanvasFocused'
    | 'images'
    | 'showPrevNav'
    | 'selectedIndex'
    | 'selectIndex'
    | 'showNextNav'
    | 'presentation'
    | 'displayedReference'
    | 'selected'
    | 'emptyTitle'
  >;
}): React.ReactElement {
  const { run, runStage } = model;
  if (run && runStage.isOpen)
    return (
      <div className="recipe-result-image">
        <RunPlaces run={run} images={runStage.images} onOpenImage={model.selectImage} />
      </div>
    );
  const contents = <RecipeResultCanvasContents model={model} />;
  return model.isStage ? (
    <RecipeResultStageCanvas model={model}>{contents}</RecipeResultStageCanvas>
  ) : (
    <div className="recipe-result-image">{contents}</div>
  );
}

type RecipeResultCanvasModel = React.ComponentProps<typeof RecipeResultCanvas>['model'];

function RecipeResultStageCanvas({
  model,
  children,
}: {
  model: RecipeResultCanvasModel;
  children: React.ReactNode;
}) {
  const {
    background,
    src,
    navSide,
    panZoom,
    handleCanvasPointerMove,
    setNavSide,
    setCanvasFocused,
    run,
    runStage,
  } = model;

  return (
    <div
      className={`recipe-result-image is-${background}`}
      role="group"
      aria-label={t('create.preview.imageCanvas')}
      aria-description={t('recipe.result.panZoomHelp')}
      tabIndex={src ? 0 : undefined}
      data-nav-side={navSide ?? undefined}
      {...panZoom.viewportProps}
      onDoubleClick={panZoom.fit}
      ref={panZoom.viewportRef}
      onPointerMove={(event) => {
        panZoom.viewportProps.onPointerMove(event);
        handleCanvasPointerMove(event);
      }}
      onPointerLeave={() => setNavSide(null)}
      onFocusCapture={() => setCanvasFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setCanvasFocused(false);
        }
      }}
    >
      {children}
      {run?.isActive ? (
        <button
          type="button"
          className="recipe-result-progress"
          data-tooltip={t('create.run.show')}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={runStage.show}
        >
          <Loader
            width={14}
            height={14}
            aria-hidden="true"
            className="shrink-0 animate-spin motion-reduce:animate-none"
          />
          <span role="status">{runProgressText(run)}</span>
        </button>
      ) : null}
    </div>
  );
}

function RecipeResultCanvasContents({ model }: { model: RecipeResultCanvasModel }) {
  const { src, isStage, images, showPrevNav, selectedIndex, selectIndex, showNextNav, emptyTitle } =
    model;
  return (
    <>
      {src ? (
        <>
          {isStage && images.length > 1 ? (
            <>
              <Button
                variant="ghost"
                type="button"
                aria-label={t('create.preview.previousResult')}
                hidden={!showPrevNav}
                disabled={selectedIndex <= 0}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => selectIndex(selectedIndex - 1)}
                className="recipe-result-nav is-prev"
              >
                <ChevronLeft width={22} height={22} />
              </Button>
              <Button
                variant="ghost"
                type="button"
                aria-label={t('create.preview.nextResult')}
                hidden={!showNextNav}
                disabled={selectedIndex >= images.length - 1}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => selectIndex(selectedIndex + 1)}
                className="recipe-result-nav is-next"
              >
                <ChevronRight width={22} height={22} />
              </Button>
            </>
          ) : null}
          <RecipeResultImagePresentation model={model} />
        </>
      ) : (
        <EmptyState
          className="self-stretch justify-self-stretch"
          title={emptyTitle}
          info={t('emptyState.create.info')}
        />
      )}
    </>
  );
}

/** The five actions that people use most; the rest are in the menu. */
function RecipeResultImageActions({
  model,
  menu,
}: {
  model: RecipeResultPreviewViewModel;
  menu?: React.ReactNode;
}): React.ReactElement {
  const { handleDownload, displayedReference, onToggleFavorite } = model;
  const image = displayedReference ? null : model.selected;
  const actions = useResultActions(image);
  const favoriteLabel = image?.isFavorite ? t('viewer.removeFavorite') : t('viewer.addFavorite');

  return (
    <div
      className="result-image-controls"
      role="group"
      aria-label={t('create.preview.imageActions')}
    >
      {actions && canUseRecipe(image?.config.recipeId) ? (
        <Tooltip content={t('create.preview.variationHint')}>
          <Button variant="secondary" type="button" onClick={actions.regenerate}>
            <Variation width={15} height={15} aria-hidden="true" />
            {t('create.preview.variation')}
          </Button>
        </Tooltip>
      ) : null}
      {image && actions?.edit && image.mimeType !== 'image/svg+xml' ? (
        <Tooltip content={t('create.preview.editHint')}>
          <Button
            variant="ghost"
            type="button"
            aria-label={t('create.preview.edit')}
            disabled={image.sourceExists === false}
            onClick={actions.edit}
          >
            <Edit width={15} height={15} aria-hidden="true" />
            <span className="result-action-name">{t('create.preview.edit')}</span>
          </Button>
        </Tooltip>
      ) : null}
      {onToggleFavorite && image ? (
        <Tooltip content={favoriteLabel}>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={favoriteLabel}
            aria-pressed={Boolean(image.isFavorite)}
            onClick={() => onToggleFavorite(image.id)}
          >
            {image.isFavorite ? (
              <HeartSolid width={15} height={15} />
            ) : (
              <Heart width={15} height={15} />
            )}
          </Button>
        </Tooltip>
      ) : null}
      <Tooltip content={t('viewer.downloadImage')}>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={t('viewer.downloadImage')}
          onClick={() => void handleDownload()}
        >
          <Download width={15} height={15} />
        </Button>
      </Tooltip>
      {menu}
    </div>
  );
}

function RecipeResultHeading({
  model,
}: {
  model: React.ComponentProps<typeof RecipeResultPreviewView>['model'];
}) {
  const { displayedReference, selected, reference, showReference, setShowReference, onOpen } =
    model;
  return (
    <div className="recipe-result-heading">
      <span>
        {displayedReference || !selected
          ? t('create.preview.referencePreview')
          : t('create.preview.result')}
      </span>
      {reference && selected && (
        <Button
          variant="ghost"
          type="button"
          aria-pressed={showReference}
          onClick={() => setShowReference(!showReference)}
        >
          {showReference ? t('create.preview.showResult') : t('create.preview.compareReference')}
        </Button>
      )}
      {selected && !showReference && onOpen ? (
        <Button variant="ghost" type="button" onClick={() => onOpen(selected)}>
          {t('create.preview.openResult')}
        </Button>
      ) : null}
    </div>
  );
}

function RecipeResultStrip({
  model,
  onImageMenu,
}: {
  model: React.ComponentProps<typeof RecipeResultPreviewView>['model'];
  onImageMenu: (image: GeneratedImageWithConfig, event: React.MouseEvent<HTMLElement>) => void;
}) {
  const {
    isStage,
    showReference,
    images,
    selectIndex,
    stripRef,
    stripDrag,
    stripPosition,
    thumbnailWindow,
    requestedImage,
  } = model;
  return (
    <div
      ref={stripRef}
      className="recipe-result-strip"
      aria-label={
        isStage ? t('create.preview.libraryResults') : t('create.preview.workflowResults')
      }
      // A column scrolls natively with the wheel and touch; only the row needs drag-to-scroll.
      {...(stripPosition === 'below' ? stripDrag : undefined)}
    >
      {(isStage ? thumbnailWindow.map((entry) => entry.item) : images.slice(0, 20)).map(
        (image, index) => {
          const resultIndex = isStage ? (thumbnailWindow[index]?.index ?? index) : index;
          return (
            <div
              key={image.id}
              className="relative shrink-0"
              onContextMenu={(event) => onImageMenu(image, event)}
            >
              <Button
                variant="ghost"
                size="icon"
                type="button"
                draggable
                onDragStart={(event) => writeCatalogImageDrag(event, image.id)}
                aria-label={t('create.preview.viewResult', { index: resultIndex + 1 })}
                aria-pressed={requestedImage?.id === image.id && !showReference}
                onClick={() => selectIndex(resultIndex)}
              >
                <img src={image.thumbnail || image.src} alt="" draggable={false} />
                <ProviderBadge {...imageProvider(image)} iconOnly />
              </Button>
            </div>
          );
        },
      )}
    </div>
  );
}

/** Says what the canvas shows when it is not simply the newest result, and compares it. */
function RecipeResultContext({ model }: { model: RecipeResultPreviewViewModel }) {
  const { canCompare, showReference, setShowReference } = model;
  const context = describeResultContext(model);
  if (!context && !canCompare) return null;
  return (
    <div
      className="result-context-controls"
      role="group"
      aria-label={t('create.preview.resultContext')}
    >
      {context ? (
        <span className="result-context-label" data-tooltip={context.description}>
          {context.label}
        </span>
      ) : null}
      {canCompare ? (
        <Tooltip
          content={
            showReference ? t('create.preview.showResult') : t('create.preview.compareReference')
          }
        >
          <Button
            variant="ghost"
            size="sm"
            type="button"
            aria-pressed={showReference}
            aria-label={
              showReference ? t('create.preview.showResult') : t('create.preview.compareReference')
            }
            onClick={() => setShowReference((current) => !current)}
          >
            {showReference ? t('create.preview.result') : t('create.preview.compare')}
          </Button>
        </Tooltip>
      ) : null}
    </div>
  );
}

function describeResultContext({
  displayedReference,
  selected,
  isGenerating,
  reference,
}: Pick<
  RecipeResultPreviewViewModel,
  'displayedReference' | 'selected' | 'isGenerating' | 'reference'
>) {
  if (displayedReference || !selected)
    return { label: t('composer.ui.source'), description: t('composer.ui.source') };
  if (isGenerating)
    return {
      label: t('create.preview.previousResult'),
      description: t('create.preview.previousResult'),
    };
  if (reference?.dataUrl === selected.src)
    return {
      label: t('create.preview.usedAsSource'),
      description: t('create.preview.usedAsSourceDescription'),
    };
  return null;
}

function RecipeResultImagePresentation({
  model,
}: {
  model: React.ComponentProps<typeof RecipeResultCanvas>['model'];
}) {
  const { presentation, src, isStage, panZoom, displayedReference, selected } = model;
  return (
    <>
      {[presentation.previousSrc, src]
        .filter((source): source is string => Boolean(source))
        .map((source) => (
          <div
            key={source}
            aria-hidden={source !== src || undefined}
            onTransitionEnd={source === src ? presentation.finishTransition : undefined}
            className={`image-presentation-layer ${source === src ? 'image-swap-enter' : 'image-swap-previous'}`}
          >
            <img
              ref={isStage && source === src ? panZoom.contentRef : undefined}
              onLoad={isStage && source === src ? panZoom.onImageLoad : undefined}
              src={source}
              hidden={source === src && presentation.failed}
              aria-hidden={source !== src || undefined}
              alt={
                source !== src
                  ? ''
                  : displayedReference || !selected
                    ? t('create.preview.referenceImage')
                    : t('queue.history.generatedResult')
              }
              draggable={false}
            />
          </div>
        ))}
      {presentation.failed && (
        <p role="alert" className="image-load-error">
          {t('create.preview.originalUnavailable')}
        </p>
      )}
    </>
  );
}
