import { t, useT } from '../../lib/i18n';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/Slider';
import {
  IconChevronDown as ChevronDown,
  IconChevronUp as ChevronUp,
  IconLayoutGridFilled as LayoutGrid,
  IconPlayerPauseFilled as Pause,
  IconPlayerPlayFilled as Play,
  IconPlus as Plus,
  IconX as X,
} from '@tabler/icons-react';
import React, { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { workbenchAmbientPortalProps } from '../../lib/workbenchAmbient';
import {
  getStyleThumbnail,
  loadStyleThumbnailPack,
  subscribeStyleThumbnailCatalog,
} from '../../lib/styleThumbnailCatalog';
import { getStyleRuntimePresetDisplayName } from './stylesData';
import { splitStyleDisplayName } from './styles/runtimeTypes';
import { formatCompactStyleStrength } from './compactStyleCatalog';
import type { StylePresetCatalogSearchResult } from './stylePresetManifests';
import { DEFAULT_SELECTED_STYLE_STRENGTH, type SelectedStyleSlot } from './styleLayerComposer';
import {
  SavedStyleMixesSection,
  SaveStyleMixHeaderButton,
  useSavedStyleMixes,
  type SavedStyleMixResolverFn,
} from './SavedStyleMixesSection';

export interface CompactStyleSelectorProps {
  selectedStyles: SelectedStyleSlot[];
  maxSlots: number;
  loadPreview?: (presetId: string, packId: string) => Promise<string | null>;
  onRemove: (presetId: string) => void;
  onSetStrength: (presetId: string, strength: number) => void;
  onToggleEnabled: (presetId: string) => void;
  onMove: (presetId: string, direction: -1 | 1) => void;
  onBrowseCatalog: () => void;
  onCloseCatalog?: () => void;
  catalogOpen?: boolean;
  onApplyMix?: (slots: SelectedStyleSlot[]) => void;
  resolveSavedMix?: SavedStyleMixResolverFn;
}

async function defaultLoadPreview(presetId: string, packId: string) {
  if (/^pack_\d+$/.test(packId)) await loadStyleThumbnailPack(packId);
  return getStyleThumbnail(presetId) ?? null;
}

function useCompactStyleSelectorController({
  selectedStyles,
  maxSlots,
  loadPreview = defaultLoadPreview,
  onRemove,
  onSetStrength,
  onToggleEnabled,
  onMove,
  onBrowseCatalog,
  onCloseCatalog,
  catalogOpen = false,
  onApplyMix,
  resolveSavedMix,
}: CompactStyleSelectorProps) {
  const instanceId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const weightRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewAnchorRef = useRef<HTMLElement | null>(null);
  const [weightId, setWeightId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    result: StylePresetCatalogSearchResult | null;
    pinned: boolean;
    src: string | null;
    status: 'idle' | 'loading' | 'ready' | 'empty';
  }>({ result: null, pinned: false, src: null, status: 'idle' });
  const [, setThumbRevision] = useState(0);
  const hideTimerRef = useRef(0);
  const showTimerRef = useRef(0);
  const keyboardRef = useRef(false);
  const weightIdAttr = `${instanceId}-weight`;
  const previewId = `${instanceId}-preview`;
  const selectedCount = selectedStyles.length;
  const portalProps = workbenchAmbientPortalProps();
  const savedMixes = useSavedStyleMixes({
    selectedStyles,
    maxSlots,
    onApplyMix,
    resolveMix: resolveSavedMix,
  });
  const effectiveWeightId =
    weightId && selectedStyles.some((slot) => slot.preset.id === weightId) ? weightId : null;

  useEffect(() => subscribeStyleThumbnailCatalog(() => setThumbRevision((value) => value + 1)), []);

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- The slot can disappear through the parent; dropping its stale id keeps a re-added style closed.
    if (weightId && !effectiveWeightId) setWeightId(null);
  }, [effectiveWeightId, weightId]);

  const closePreview = useCallback((restore = false) => {
    window.clearTimeout(showTimerRef.current);
    window.clearTimeout(hideTimerRef.current);
    const anchor = previewAnchorRef.current;
    anchor?.removeAttribute('aria-describedby');
    setPreview((current) => ({
      result: null,
      pinned: false,
      src: current.src,
      status: current.src ? 'ready' : 'idle',
    }));
    if (restore) anchor?.focus({ preventScroll: true });
  }, []);

  const closeWeight = useCallback(
    (restoreFocus = true) => {
      const id = weightId;
      setWeightId(null);
      if (restoreFocus && id) {
        rootRef.current
          ?.querySelector<HTMLElement>(`[data-strength="${CSS.escape(id)}"]`)
          ?.focus({ preventScroll: true });
      }
    },
    [weightId],
  );

  const showPreview = useCallback(
    async (result: StylePresetCatalogSearchResult, anchor: HTMLElement, pinned: boolean) => {
      window.clearTimeout(hideTimerRef.current);
      window.clearTimeout(showTimerRef.current);
      previewAnchorRef.current?.removeAttribute('aria-describedby');
      previewAnchorRef.current = anchor;
      anchor.setAttribute('aria-describedby', previewId);
      setPreview((current) => ({
        result,
        pinned,
        src: result.defaultImage || current.src,
        status: current.result?.id === result.id && current.src ? current.status : 'loading',
      }));
      const src = result.defaultImage || (await loadPreview(result.id, result.packId));
      setPreview((current) =>
        current.result?.id === result.id
          ? {
              ...current,
              src: src || null,
              status: src ? 'ready' : 'empty',
            }
          : current,
      );
    },
    [loadPreview, previewId],
  );

  const queuePreview = useCallback(
    (result: StylePresetCatalogSearchResult, anchor: HTMLElement, delay = 220) => {
      window.clearTimeout(hideTimerRef.current);
      window.clearTimeout(showTimerRef.current);
      if (preview.result?.id === result.id) {
        previewAnchorRef.current?.removeAttribute('aria-describedby');
        previewAnchorRef.current = anchor;
        anchor.setAttribute('aria-describedby', previewId);
        setPreview((current) => ({ ...current }));
        return;
      }
      if (preview.result) {
        void showPreview(result, anchor, false);
        return;
      }
      showTimerRef.current = window.setTimeout(() => {
        if (anchor.isConnected) void showPreview(result, anchor, false);
      }, delay);
    },
    [preview.result, previewId, showPreview],
  );

  const deferHidePreview = useCallback(() => {
    if (preview.pinned) return;
    window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (previewRef.current?.matches(':hover')) return;
      closePreview();
    }, 260);
  }, [closePreview, preview.pinned]);

  const handleDocumentPointer = useEffectEvent((event: PointerEvent) => {
    keyboardRef.current = false;
    const target = event.target as Node | null;
    if (!target) return;
    if (
      [rootRef.current, weightRef.current, previewRef.current].some((node) =>
        node?.contains(target),
      )
    ) {
      return;
    }
    closeWeight(false);
    closePreview();
  });

  const handleDocumentKey = useEffectEvent((event: KeyboardEvent) => {
    keyboardRef.current = true;
    if (
      event.altKey &&
      event.key.toLowerCase() === 's' &&
      rootRef.current?.getClientRects().length
    ) {
      event.preventDefault();
      if (catalogOpen) onCloseCatalog?.();
      else onBrowseCatalog();
      return;
    }
    if (event.key !== 'Escape') return;
    if (preview.pinned && preview.result) {
      event.preventDefault();
      event.stopPropagation();
      closePreview(true);
      return;
    }
    if (effectiveWeightId) {
      event.preventDefault();
      event.stopPropagation();
      closeWeight();
      return;
    }
    if (preview.result) {
      event.preventDefault();
      event.stopPropagation();
      closePreview();
    }
  });

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => handleDocumentPointer(event);
    const onKeyDown = (event: KeyboardEvent) => handleDocumentKey(event);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  const toggleCatalog = useCallback(() => {
    closeWeight(false);
    closePreview();
    if (catalogOpen) {
      onCloseCatalog?.();
    } else {
      onBrowseCatalog();
    }
  }, [catalogOpen, closePreview, closeWeight, onBrowseCatalog, onCloseCatalog]);

  const selectedSlot = (id: string) => selectedStyles.find((slot) => slot.preset.id === id);
  const [lastWeightId, setLastWeightId] = useState(weightId);
  if (weightId && weightId !== lastWeightId) setLastWeightId(weightId);
  const displayedWeightId = weightId ?? lastWeightId;
  const weightSlot = displayedWeightId ? selectedSlot(displayedWeightId) : null;
  const weightName = weightSlot ? getStyleRuntimePresetDisplayName(weightSlot.preset) : '';
  const weightIndex = weightSlot
    ? selectedStyles.findIndex((slot) => slot.preset.id === weightSlot.preset.id)
    : -1;
  const weight = createPortal(
    <>
      {weightSlot ? (
        <CompactStyleIntensity
          model={{
            portalProps,
            rootRef,
            weightId: displayedWeightId,
            weightOpen: Boolean(effectiveWeightId),
            closeWeight,
            weightRef,
            weightIdAttr,
            keyboardRef,
            weightSlot,
            onSetStrength,
            weightName,
            onToggleEnabled,
            selectedStyles,
            weightIndex,
            onMove,
          }}
        />
      ) : null}
    </>,
    document.body,
  );

  const previewVisible = Boolean(preview.result);
  const previewPanel = createPortal(
    <CompactStylePreview
      portalProps={portalProps}
      rootRef={rootRef}
      previewAnchorRef={previewAnchorRef}
      previewRef={previewRef}
      previewId={previewId}
      keyboardRef={keyboardRef}
      preview={preview}
      previewVisible={previewVisible}
      hideTimerRef={hideTimerRef}
      deferHidePreview={deferHidePreview}
      closePreview={closePreview}
    />,
    document.body,
  );

  return {
    rootRef,
    selectedCount,
    maxSlots,
    catalogOpen,
    toggleCatalog,
    selectedStyles,
    onToggleEnabled,
    showPreview,
    weightId: effectiveWeightId,
    queuePreview,
    deferHidePreview,
    weightIdAttr,
    setWeightId,
    onRemove,
    weight,
    previewPanel,
    portalProps,
    keyboardRef,
    weightRef,
    weightOpen: Boolean(effectiveWeightId),
    weightSlot,
    onSetStrength,
    weightName,
    weightIndex,
    onMove,
    previewAnchorRef,
    previewRef,
    previewId,
    preview,
    previewVisible,
    hideTimerRef,
    closeWeight,
    closePreview,
    savedMixes,
  };
}

type CompactStyleSelectorViewModel = ReturnType<typeof useCompactStyleSelectorController>;

function CompactStyleSelectorView({ model }: { model: CompactStyleSelectorViewModel }) {
  useT();
  const {
    rootRef,
    selectedCount,
    maxSlots,
    catalogOpen,
    toggleCatalog,
    selectedStyles,
    onToggleEnabled,
    showPreview,
    weightId,
    queuePreview,
    deferHidePreview,
    weightIdAttr,
    setWeightId,
    onRemove,
    weight,
    previewPanel,
    closePreview,
    savedMixes,
  } = model;

  return (
    <div ref={rootRef} className="cs-root min-w-0" data-compact-style-selector>
      <div className="cs-heading flex-wrap">
        <div className="flex shrink-0 items-center gap-2">
          <h2 className="whitespace-nowrap">{t('styleCatalog.mix')}</h2>
          <span
            className="cs-count whitespace-nowrap shrink-0"
            aria-label={t('styleCatalog.slots', { selected: selectedCount, max: maxSlots })}
          >
            {selectedCount} / {maxSlots}
          </span>
        </div>
        <SaveStyleMixHeaderButton
          visible={savedMixes.enabled && selectedCount > 0}
          onClick={savedMixes.openSaveDialog}
        />
      </div>
      <div className="cs-rows min-w-0">
        {selectedCount === 0 ? (
          <Button
            variant="ghost"
            type="button"
            data-add=""
            data-open-style-catalog=""
            aria-expanded={catalogOpen}
            aria-pressed={catalogOpen}
            aria-label={catalogOpen ? t('styleCatalog.hideCatalog') : t('styleCatalog.add')}
            onClick={toggleCatalog}
            className="cs-empty"
          >
            {catalogOpen ? <X width={14} height={14} /> : <Plus width={14} height={14} />}
            <span>{catalogOpen ? t('styleCatalog.hide') : t('styleCatalog.add')}</span>
          </Button>
        ) : (
          selectedStyles.map((slot) => {
            const name = getStyleRuntimePresetDisplayName(slot.preset);
            const enabled = slot.enabled !== false;
            const result: StylePresetCatalogSearchResult = {
              id: slot.preset.id,
              name,
              ref: slot.preset.id,
              packId: slot.packId,
              packName: slot.packName,
              categoryId: slot.preset.category ?? '',
              categoryName: slot.preset.category ?? slot.packName,
              tags: [],
              supportedTasks: [],
            };
            return (
              <div
                key={slot.preset.id}
                className="cs-row"
                data-style-id={slot.preset.id}
                data-enabled={String(enabled)}
              >
                <Button
                  variant="ghost"
                  type="button"
                  data-preview={slot.preset.id}
                  aria-label={t('styleCatalog.previewName', { name })}
                  onClick={(event) => void showPreview(result, event.currentTarget, true)}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'touch' || weightId) return;
                    queuePreview(result, event.currentTarget);
                  }}
                  onPointerLeave={() => deferHidePreview()}
                  className="cs-name"
                >
                  {getStyleThumbnail(slot.preset.id) ? (
                    <img src={getStyleThumbnail(slot.preset.id)} alt="" loading="lazy" />
                  ) : (
                    <span className="cs-thumbnail-empty" aria-hidden="true">
                      <LayoutGrid width={16} height={16} />
                    </span>
                  )}
                  <span className="cs-name-text" data-tooltip={name}>
                    {splitStyleDisplayName(name).title}
                  </span>
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  data-strength={slot.preset.id}
                  aria-haspopup="dialog"
                  aria-expanded={weightId === slot.preset.id}
                  aria-controls={weightIdAttr}
                  aria-label={t('styleCatalog.intensityValue', {
                    name,
                    percent: Math.round(slot.strength * 100),
                  })}
                  onClick={() => {
                    closePreview();
                    setWeightId((current) => (current === slot.preset.id ? null : slot.preset.id));
                  }}
                  className="cs-strength"
                >
                  {formatCompactStyleStrength(slot.strength)}
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  aria-pressed={enabled}
                  aria-label={t(enabled ? 'styleCatalog.pauseName' : 'styleCatalog.enableName', {
                    name,
                  })}
                  data-tooltip={t(enabled ? 'styleCatalog.pause' : 'styleCatalog.enable')}
                  onClick={() => onToggleEnabled(slot.preset.id)}
                  className="cs-enable"
                >
                  {enabled ? (
                    <Pause width={12} height={12} aria-hidden="true" />
                  ) : (
                    <Play width={12} height={12} aria-hidden="true" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  aria-label={t('styleCatalog.removeName', { name })}
                  onClick={() => onRemove(slot.preset.id)}
                  className="cs-remove"
                >
                  <X width={13} height={13} />
                </Button>
              </div>
            );
          })
        )}
      </div>
      <Button
        variant="ghost"
        type="button"
        data-add=""
        data-open-style-catalog=""
        hidden={selectedCount === 0}
        aria-expanded={catalogOpen}
        aria-pressed={catalogOpen}
        aria-label={catalogOpen ? t('styleCatalog.hideCatalog') : t('styleCatalog.browse')}
        onClick={toggleCatalog}
        className="cs-add"
      >
        {catalogOpen ? <X width={14} height={14} /> : <Plus width={14} height={14} />}
        <span>{catalogOpen ? t('styleCatalog.hide') : t('styleCatalog.add')}</span>
      </Button>
      <div className="cs-live sr-only" role="status" aria-live="polite" aria-atomic="true">
        {t('styleCatalog.selectionCount', { count: selectedCount, max: maxSlots })}
      </div>
      {savedMixes.enabled ? <SavedStyleMixesSection model={savedMixes} /> : null}
      {weight}
      {previewPanel}
    </div>
  );
}

export const CompactStyleSelector: React.FC<CompactStyleSelectorProps> = (props) => {
  const view = useCompactStyleSelectorController(props);
  return <CompactStyleSelectorView model={view} />;
};

function CompactStyleIntensity({
  model,
}: {
  model: Pick<
    CompactStyleSelectorViewModel,
    | 'portalProps'
    | 'rootRef'
    | 'weightId'
    | 'weightOpen'
    | 'closeWeight'
    | 'weightRef'
    | 'weightIdAttr'
    | 'keyboardRef'
    | 'weightSlot'
    | 'onSetStrength'
    | 'weightName'
    | 'onToggleEnabled'
    | 'selectedStyles'
    | 'weightIndex'
    | 'onMove'
  >;
}): React.ReactElement | null {
  const {
    portalProps,
    rootRef,
    weightId,
    weightOpen,
    closeWeight,
    weightRef,
    weightIdAttr,
    keyboardRef,
    weightSlot,
    onSetStrength,
    weightName,
    onToggleEnabled,
    selectedStyles,
    weightIndex,
    onMove,
  } = model;

  if (!weightSlot) return null;
  return (
    <Popover
      open={weightOpen}
      dismissible={false}
      modal={false}
      onOpenChange={(open) => {
        if (!open) closeWeight();
      }}
    >
      <PopoverContent
        anchor={
          rootRef.current?.querySelector<HTMLElement>(
            `[data-strength="${CSS.escape(weightId ?? '')}"]`,
          ) ?? undefined
        }
        side="bottom"
        align="end"
        initialFocus="none"
        finalFocus="none"
        {...portalProps}
        ref={weightRef}
        id={weightIdAttr}
        className={`${portalProps.className.replace(' studio-popover', '')} cs-weight gap-0`}
        data-keyboard={keyboardRef.current || undefined}
        aria-label={t('styleCatalog.intensityTitle')}
      >
        <div className="cs-weight-head">
          <strong>{t('styleCatalog.intensity')}</strong>
          <Button
            variant="ghost"
            type="button"
            disabled={weightSlot.strength === DEFAULT_SELECTED_STYLE_STRENGTH}
            onClick={() => onSetStrength(weightSlot.preset.id, DEFAULT_SELECTED_STYLE_STRENGTH)}
          >
            {t('composer.options.workflowReset')}
          </Button>
        </div>
        <p className="cs-weight-name">{weightName}</p>
        <div className="cs-range-line">
          <Slider
            min={10}
            max={100}
            step={1}
            value={Math.round(weightSlot.strength * 100)}
            aria-label={t('styleCatalog.intensityName', { name: weightName })}
            onValueChange={(nextValue) => onSetStrength(weightSlot.preset.id, nextValue / 100)}
          />
          <output>{formatCompactStyleStrength(weightSlot.strength)}</output>
        </div>
        <div className="cs-range-labels">
          <span>{formatCompactStyleStrength(0.1)}</span>
          <span>{formatCompactStyleStrength(1)}</span>
        </div>
        <div className="cs-weight-bottom">
          <Button
            variant="ghost"
            type="button"
            onClick={() => onToggleEnabled(weightSlot.preset.id)}
            className="cs-pause-button"
          >
            {weightSlot.enabled === false ? (
              <Play width={12} height={12} />
            ) : (
              <Pause width={12} height={12} />
            )}
            {weightSlot.enabled === false ? t('styleCatalog.enable') : t('styleCatalog.pause')}
          </Button>
          <div
            className="cs-order"
            role="group"
            aria-label={t('styleCatalog.order')}
            hidden={selectedStyles.length < 2}
          >
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('styleCatalog.up')}
              disabled={weightIndex <= 0}
              onClick={() => onMove(weightSlot.preset.id, -1)}
            >
              <ChevronUp width={12} height={12} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('styleCatalog.down')}
              disabled={weightIndex >= selectedStyles.length - 1}
              onClick={() => onMove(weightSlot.preset.id, 1)}
            >
              <ChevronDown width={12} height={12} />
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CompactStylePreview({
  portalProps,
  rootRef,
  previewAnchorRef,
  previewRef,
  previewId,
  keyboardRef,
  preview: currentPreview,
  previewVisible,
  hideTimerRef,
  deferHidePreview,
  closePreview,
}: Pick<
  CompactStyleSelectorViewModel,
  | 'portalProps'
  | 'rootRef'
  | 'previewAnchorRef'
  | 'previewRef'
  | 'previewId'
  | 'keyboardRef'
  | 'preview'
  | 'previewVisible'
  | 'hideTimerRef'
  | 'deferHidePreview'
  | 'closePreview'
>): React.ReactElement {
  const [lastPreview, setLastPreview] = useState(currentPreview);
  if (currentPreview.result && currentPreview !== lastPreview) setLastPreview(currentPreview);
  const preview = currentPreview.result ? currentPreview : lastPreview;
  const anchor = previewAnchorRef.current;
  const boundary = rootRef.current;
  const positionAnchor =
    anchor && boundary
      ? {
          getBoundingClientRect: () => {
            const rect = boundary.getBoundingClientRect();
            const row = anchor.getBoundingClientRect();
            return new DOMRect(rect.left, row.top, rect.width, row.height);
          },
        }
      : undefined;
  return (
    <Popover open={previewVisible} dismissible={false} modal={false}>
      <PopoverContent
        anchor={positionAnchor}
        keepMounted
        side="right"
        align="center"
        initialFocus="none"
        finalFocus="none"
        {...portalProps}
        ref={previewRef}
        id={previewId}
        className={`${portalProps.className.replace(' studio-popover', '')} cs-preview gap-0`}
        data-keyboard={keyboardRef.current || undefined}
        data-pinned={String(preview.pinned)}
        role={preview.pinned ? 'dialog' : 'tooltip'}
        aria-label={
          preview.pinned && preview.result
            ? t('styleCatalog.previewName', { name: preview.result.name })
            : undefined
        }
        onPointerEnter={() => window.clearTimeout(hideTimerRef.current)}
        onPointerLeave={() => deferHidePreview()}
      >
        <Button
          variant="ghost"
          type="button"
          aria-label={t('styleCatalog.closePreview')}
          data-icon-action=""
          onClick={() => closePreview(true)}
          className="cs-preview-close"
        >
          <X width={14} height={14} />
        </Button>
        <div className="cs-preview-image">
          {preview.src ? (
            <img src={preview.src} alt="" />
          ) : (
            <span className="cs-no-preview">
              {preview.status === 'loading'
                ? t('styleCatalog.loadingPreview')
                : t('styleCatalog.noPreviewAvailable')}
            </span>
          )}
        </div>
        <div className="cs-preview-body">
          <h3>{preview.result?.name ?? ''}</h3>
          <p>
            {preview.result?.packName}
            {preview.result ? <br /> : null}
            {preview.result?.categoryName}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
