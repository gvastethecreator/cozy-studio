import { Textarea } from '@/components/ui/textarea';
import { Slider } from '@/components/ui/Slider';
import { Button } from '@/components/ui/button';
import { CozyLoader } from './CozyMascot';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import {
  IconArrowBackUp as Undo,
  IconArrowForwardUp as Redo,
  IconBrush as Brush,
  IconBucketDroplet as Fill,
  IconContrast as Invert,
  IconEraser as Eraser,
  IconRestore as Restore,
  IconSparklesFilled as Sparkles,
  IconTrash as Trash,
  IconX as X,
} from '@tabler/icons-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isImageEditorApplyDisabled } from '../lib/grokImagineUiPolicy';
import { useT } from '../lib/i18n';
import { modifierKey } from '../lib/modifierKey';
import type { Attachment } from '../types';
import { useLatestRef } from '../hooks/useLatestRef';
import {
  growMaskArea,
  keepMaskStepsSmall,
  readMask,
  readMaskStep,
  type MaskArea,
  type MaskStep,
} from '../lib/maskHistory';
import { SettingsInfo } from './settings/SettingsLayout';

type BrushPoint = Pick<
  React.PointerEvent<HTMLCanvasElement>,
  'currentTarget' | 'clientX' | 'clientY'
>;
type MaskToolMode = 'brush' | 'eraser';

function maskHasPaintedPixels(mask: ImageData | null) {
  if (!mask) return false;
  for (let offset = 3; offset < mask.data.length; offset += 4) {
    if ((mask.data[offset] ?? 0) > 127) return true;
  }
  return false;
}

export interface ImageEditorDraft {
  prompt: string;
  mask: ImageData | null;
}

interface ImageEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  image: Attachment | null;
  onGenerate: (originalImage: Attachment, maskDataUrl: string, editPrompt: string) => void;
  isGenerating: boolean;
  editsUnavailable?: boolean;
  notice?: string | null;
  requireMask?: boolean;
  onSwitchToNanoBanana3?: () => void;
  backgroundControl?: React.ReactNode;
  draft?: ImageEditorDraft;
  onDraftChange: (draft: ImageEditorDraft | null) => void;
}

interface ImageEditorControlsPanelProps {
  editPrompt: string;
  onEditPromptChange: (v: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  toolMode: MaskToolMode;
  onToolModeChange: (v: MaskToolMode) => void;
  brushSize: number;
  onBrushSizeChange: (v: number) => void;
  maskOpacity: number;
  onMaskOpacityChange: (v: number) => void;
  historyIndex: number;
  /** The current history step holds pixels; a Reset step does not count. */
  hasMask: boolean;
  isGenerating: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onInvert: () => void;
  onFill: () => void;
  onReset: () => void;
  onGenerate: () => void;
  editsUnavailable?: boolean;
  notice?: string | null;
  requireMask?: boolean;
  onSwitchToNanoBanana3?: () => void;
  backgroundControl?: React.ReactNode;
}

function ImageEditorControlsPanel({
  editPrompt,
  onEditPromptChange,
  textareaRef,
  toolMode,
  onToolModeChange,
  brushSize,
  onBrushSizeChange,
  maskOpacity,
  onMaskOpacityChange,
  historyIndex,
  hasMask,
  isGenerating,
  canRedo,
  onUndo,
  onRedo,
  onInvert,
  onFill,
  onReset,
  onGenerate,
  editsUnavailable,
  notice,
  requireMask = true,
  onSwitchToNanoBanana3,
  backgroundControl,
}: ImageEditorControlsPanelProps) {
  const { t } = useT();
  const modKey = modifierKey();
  const missingStep = editsUnavailable
    ? t('imageEditor.unavailable')
    : isGenerating
      ? null
      : requireMask && !hasMask
        ? t('editor.nextStepMask')
        : !editPrompt.trim()
          ? t('editor.nextStepPrompt')
          : null;
  return (
    <div className="studio-inspector flex max-h-[52dvh] w-full flex-col bg-[color:var(--wb-panel)] md:max-h-none md:w-80">
      {/* The controls scroll; the main action below them stays in view. */}
      <div className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 md:p-5">
        {notice ? (
          <div className="space-y-2 rounded-[var(--wb-radius)] border border-border bg-[color:var(--wb-well)] p-3">
            <p
              role="status"
              className="text-2xs font-medium leading-relaxed text-[color:var(--wb-muted)]"
            >
              {notice}
            </p>
            {onSwitchToNanoBanana3 ? (
              <Button
                variant="secondary"
                type="button"
                onClick={onSwitchToNanoBanana3}
                className="w-full text-2xs"
              >
                {t('editor.switchToNb3')}
              </Button>
            ) : null}
          </div>
        ) : null}
        <div>
          <label
            htmlFor="image-editor-prompt"
            className="mb-2.5 block text-xs font-medium text-[color:var(--wb-muted)]"
          >
            {t('imageEditor.promptLabel')}
          </label>
          <Textarea
            id="image-editor-prompt"
            ref={textareaRef}
            value={editPrompt}
            onChange={(e) => onEditPromptChange(e.target.value)}
            placeholder={t('imageEditor.promptPlaceholder')}
            aria-label={t('imageEditor.promptAria')}
            className="w-full min-h-24! max-h-44 bg-[color:var(--wb-well)] rounded-[var(--wb-radius)] p-3 text-ui leading-relaxed resize-none placeholder:text-[color:var(--wb-dim)] custom-scrollbar md:max-h-75"
          />
        </div>

        {requireMask ? (
          <div className="space-y-4">
            <ToggleGroup
              aria-label={t('imageEditor.maskTool')}
              required
              value={[toolMode]}
              onValueChange={(next: string[]) => onToolModeChange(next[0] as MaskToolMode)}
              className="w-full"
            >
              <Toggle value="brush" className="gap-1.5 text-xs">
                <Brush width={16} height={16} aria-hidden="true" />
                {t('editor.brush')}
              </Toggle>
              <Toggle value="eraser" className="gap-1.5 text-xs">
                <Eraser width={16} height={16} aria-hidden="true" />
                {t('editor.eraser')}
              </Toggle>
            </ToggleGroup>

            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{t('imageEditor.brushSize')}</span>
              </div>
              <Slider
                showValue
                aria-label={t('imageEditor.brushSize')}
                value={brushSize}
                min={5}
                max={180}
                step={5}
                onValueChange={onBrushSizeChange}
              />
            </div>

            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{t('editor.maskOpacity')}</span>
              </div>
              <Slider
                showValue
                aria-label={t('editor.maskOpacity')}
                value={maskOpacity}
                min={20}
                max={90}
                step={5}
                onValueChange={onMaskOpacityChange}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" type="button" onClick={onInvert}>
                <Invert aria-hidden="true" />
                {t('editor.invertMask')}
              </Button>
              <Button variant="secondary" size="sm" type="button" onClick={onFill}>
                <Fill aria-hidden="true" />
                {t('editor.fillMask')}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  aria-label={t('editor.undo', { keys: `${modKey}+Z` })}
                  aria-keyshortcuts="Control+Z Meta+Z"
                  data-tooltip={t('editor.undo', { keys: `${modKey}+Z` })}
                  onClick={onUndo}
                  disabled={historyIndex < 0}
                >
                  <Undo aria-hidden="true" />
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  aria-label={t('editor.redo', { keys: `${modKey}+Shift+Z` })}
                  aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
                  data-tooltip={t('editor.redo', { keys: `${modKey}+Shift+Z` })}
                  onClick={onRedo}
                  disabled={!canRedo}
                >
                  <Redo aria-hidden="true" />
                </Button>
              </div>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={onReset}
                disabled={historyIndex < 0}
              >
                <Restore aria-hidden="true" />
                {t('composer.options.workflowReset')}
              </Button>
            </div>
          </div>
        ) : null}

        {backgroundControl}
      </div>
      <div className="shrink-0 border-t border-border p-4 md:px-5">
        {/* A disabled button says nothing on its own, so name the next step. */}
        {missingStep ? (
          <p
            id="image-editor-next-step"
            className="mb-2 text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]"
          >
            {missingStep}
          </p>
        ) : null}
        <Button
          variant="default"
          type="button"
          aria-label={t('imageEditor.generateAria')}
          aria-describedby={missingStep ? 'image-editor-next-step' : undefined}
          onClick={onGenerate}
          disabled={
            editsUnavailable ||
            isImageEditorApplyDisabled({
              isGenerating,
              editPrompt,
              // The policy reads a negative index as "no mask yet": a Reset step is exactly that.
              historyIndex: hasMask ? historyIndex : -1,
              requireMask,
            })
          }
          size="lg"
          className="w-full text-sm"
        >
          {isGenerating ? <CozyLoader size={18} /> : <Sparkles width={18} height={18} />}
          {!isGenerating && <span>{t('imageEditor.generate')}</span>}
        </Button>
      </div>
    </div>
  );
}

function useImageEditor({
  isOpen,
  onClose,
  image,
  onGenerate,
  isGenerating,
  requireMask = true,
  draft,
  onDraftChange,
}: Pick<
  ImageEditorModalProps,
  | 'isOpen'
  | 'onClose'
  | 'image'
  | 'onGenerate'
  | 'isGenerating'
  | 'requireMask'
  | 'draft'
  | 'onDraftChange'
>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const brushCursorRef = useRef<HTMLDivElement>(null);
  const keyboardBrush = useRef({ x: 0.5, y: 0.5, painting: false });

  const savedMask = useRef(draft?.mask ?? null);
  const [editPrompt, setEditPrompt] = useState(draft?.prompt ?? '');
  const promptRef = useLatestRef(editPrompt);
  const onDraftChangeRef = useLatestRef(onDraftChange);
  const saveDraft = useCallback(
    (mask = savedMask.current) => {
      savedMask.current = mask;
      onDraftChangeRef.current({ prompt: promptRef.current, mask });
    },
    [onDraftChangeRef, promptRef],
  );
  const changePrompt = (prompt: string) => {
    setEditPrompt(prompt);
    promptRef.current = prompt;
    saveDraft();
  };
  const [toolMode, setToolMode] = useState<MaskToolMode>('brush');
  const [brushSize, setBrushSize] = useState(40);
  const [maskOpacity, setMaskOpacity] = useState(55);
  const isDrawingRef = useRef(false);
  /** What the stroke under way touched, so its end reads only that part. */
  const strokeAreaRef = useRef<MaskArea | null>(null);
  const historyRef = useRef<MaskStep[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [historyCount, setHistoryCount] = useState(0);
  const [canvasReady, setCanvasReady] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  React.useLayoutEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const scrollHeight = textareaRef.current.scrollHeight;
      textareaRef.current.style.height = `${Math.min(scrollHeight, 300)}px`;
    }
  }, [editPrompt]);

  const setupCanvas = useCallback(() => {
    if (!image || !canvasRef.current || !containerRef.current) return;

    const canvas = canvasRef.current;
    const container = containerRef.current;
    // Strokes need every frame and reads happen only between them, so the canvas stays on the GPU.
    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const containerWidth = container.clientWidth - 48;
      const containerHeight = container.clientHeight - 48;
      const scale = Math.min(
        containerWidth / img.naturalWidth,
        containerHeight / img.naturalHeight,
      );

      const displayWidth = img.naturalWidth * scale;
      const displayHeight = img.naturalHeight * scale;

      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;

      canvas.style.width = `${displayWidth}px`;
      canvas.style.height = `${displayHeight}px`;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // The newest saved mask, not the mount-time draft: a re-run after strokes keeps them,
      // and a reset or undo-to-empty stays empty instead of resurrecting the mount draft.
      const mask = savedMask.current;
      if (
        mask &&
        mask.width === canvas.width &&
        mask.height === canvas.height &&
        maskHasPaintedPixels(mask)
      ) {
        ctx.putImageData(mask, 0, 0);
        historyRef.current = [mask];
        setHistoryCount(1);
        setHistoryIndex(0);
      }
      setCanvasReady(true);
    };
    img.src = image.dataUrl;
    return () => {
      img.onload = null;
    };
    // The same source often arrives as a new object; only its bytes reseat the canvas.
  }, [image?.dataUrl]);

  useEffect(() => {
    return setupCanvas();
  }, [setupCanvas]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const scale = Math.max(
        0,
        Math.min(
          (container.clientWidth - 48) / canvas.width,
          (container.clientHeight - 48) / canvas.height,
        ),
      );
      // Resize only the display. Changing bitmap dimensions would erase the mask.
      canvas.style.width = `${canvas.width * scale}px`;
      canvas.style.height = `${canvas.height * scale}px`;
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [isOpen]);

  const getPointerPos = (e: BrushPoint) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const saveHistory = useCallback(
    (mask?: ImageData | null, area?: MaskArea | null) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      const newHistory = historyRef.current.slice(0, historyIndex + 1);
      if (newHistory.length > 20) newHistory.shift();

      const pixels =
        mask === undefined
          ? readMask(ctx, canvas, readMaskStep(newHistory.at(-1) ?? null), area)
          : mask;
      const snapshot = maskHasPaintedPixels(pixels) ? pixels : null;
      newHistory.push(snapshot);
      keepMaskStepsSmall(newHistory);
      historyRef.current = newHistory;
      setHistoryCount(newHistory.length);
      setHistoryIndex(newHistory.length - 1);
      saveDraft(snapshot);
    },
    [historyIndex, saveDraft],
  );

  function moveBrushCursor({ currentTarget, clientX, clientY }: BrushPoint) {
    const cursor = brushCursorRef.current;
    if (!cursor) return;
    // Pointer capture keeps sending moves beyond the canvas until the stroke ends.
    const rect = currentTarget.getBoundingClientRect();
    cursor.hidden =
      clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom;
    cursor.style.left = `${clientX}px`;
    cursor.style.top = `${clientY}px`;
  }

  const startDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!requireMask) return;
    e.preventDefault();
    finishBrush();
    e.currentTarget.setPointerCapture(e.pointerId);
    // Take the focus from the prompt, so that undo belongs to the area once the user paints.
    e.currentTarget.focus({ preventScroll: true });
    beginStroke(e);
  };

  function beginStroke(e: BrushPoint) {
    moveBrushCursor(e);
    isDrawingRef.current = true;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPointerPos(e);
    ctx.globalCompositeOperation = toolMode === 'eraser' ? 'destination-out' : 'source-over';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.fillStyle = '#ff4d8d';
    const radius =
      (brushSize * (canvasRef.current!.width / canvasRef.current!.getBoundingClientRect().width)) /
      2;
    strokeAreaRef.current = growMaskArea(null, x, y, radius);
    ctx.beginPath();
    // A subpixel dab otherwise disappears at the binary mask's alpha threshold.
    if (radius < 0.5) {
      ctx.fillRect(Math.floor(x), Math.floor(y), 1, 1);
    } else {
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (keyboardBrush.current.painting) return;
    moveBrushCursor(e);
    if (!isDrawingRef.current || !requireMask) return;
    e.preventDefault();
    extendStroke(e);
  };

  function extendStroke(e: BrushPoint) {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;

    const { x, y } = getPointerPos(e);
    const rect = canvasRef.current!.getBoundingClientRect();
    const scale = canvasRef.current!.width / rect.width;

    ctx.globalCompositeOperation = toolMode === 'eraser' ? 'destination-out' : 'source-over';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ff4d8d';
    ctx.lineWidth = Math.max(1, brushSize * scale);
    strokeAreaRef.current = growMaskArea(strokeAreaRef.current, x, y, ctx.lineWidth / 2);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  const stopDrawing = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e && keyboardBrush.current.painting) return;
    if (brushCursorRef.current && e?.type !== 'pointerup') brushCursorRef.current.hidden = true;
    if (e?.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      saveHistory(undefined, strokeAreaRef.current);
    }
  };

  function positionBrush(canvas: HTMLCanvasElement, dx = 0, dy = 0) {
    const rect = canvas.getBoundingClientRect();
    const pos = keyboardBrush.current;
    pos.x = Math.min(1, Math.max(0, pos.x + dx / Math.max(1, rect.width - 1)));
    pos.y = Math.min(1, Math.max(0, pos.y + dy / Math.max(1, rect.height - 1)));
    const point = {
      currentTarget: canvas,
      clientX: rect.left + pos.x * (rect.width - 1),
      clientY: rect.top + pos.y * (rect.height - 1),
    };
    moveBrushCursor(point);
    return point;
  }

  function brushKey(e: React.KeyboardEvent<HTMLCanvasElement>) {
    if (!requireMask || e.altKey || e.ctrlKey || e.metaKey) return;
    const pos = keyboardBrush.current;
    if (isDrawingRef.current && !pos.painting) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) {
        pos.painting = true;
        beginStroke(positionBrush(e.currentTarget));
      }
      return;
    }
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
    if (!dx && !dy) return;
    e.preventDefault();
    const step = e.shiftKey ? 1 : Math.max(1, brushSize / 4);
    const point = positionBrush(e.currentTarget, dx * step, dy * step);
    if (pos.painting) extendStroke(point);
  }

  function finishBrush(canvas?: HTMLCanvasElement) {
    if (keyboardBrush.current.painting) {
      keyboardBrush.current.painting = false;
      stopDrawing();
      if (canvas) positionBrush(canvas);
    } else if (!canvas && brushCursorRef.current) brushCursorRef.current.hidden = true;
  }

  const canRedo = historyIndex + 1 < historyCount;
  // A Reset step is the empty area: the mask exists only when the current step holds pixels.
  const hasMask = historyIndex >= 0 && historyRef.current[historyIndex] != null;

  /** Shows one step of the history; -1 is the empty area before the first step. */
  const showStep = (index: number) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !canvasRef.current) return;
    const mask = readMaskStep(historyRef.current[index] ?? null);
    if (historyRef.current[index]) historyRef.current[index] = mask;
    keepMaskStepsSmall(historyRef.current, index);
    if (mask) ctx.putImageData(mask, 0, 0);
    else ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    setHistoryIndex(index);
    saveDraft(mask);
  };
  const handleUndo = () => {
    if (historyIndex >= 0) showStep(historyIndex - 1);
  };
  const handleRedo = () => {
    if (canRedo) showStep(historyIndex + 1);
  };

  const onShortcut = useLatestRef((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z')
      return;
    // In a text field the keys undo the typing. The sliders hold an input too, but no text.
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('textarea, input:not([type="range"]), select, [contenteditable="true"]'))
      return;
    event.preventDefault();
    if (isDrawingRef.current) return;
    if (event.shiftKey) handleRedo();
    else handleUndo();
  });
  useEffect(() => {
    if (!isOpen || !requireMask) return;
    const listen = (event: KeyboardEvent) => onShortcut.current(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [isOpen, requireMask, onShortcut]);

  const handleClose = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = isDrawingRef.current ? canvas?.getContext('2d') : null;
    const mask =
      canvas && ctx ? ctx.getImageData(0, 0, canvas.width, canvas.height) : savedMask.current;
    saveDraft(maskHasPaintedPixels(mask) ? mask : null);
    onClose();
  }, [onClose, saveDraft]);

  const discardDraft = () => {
    onDraftChangeRef.current(null);
    onClose();
  };

  const handleGenerate = () => {
    if (!image || isGenerating) return;
    if (!requireMask) {
      onGenerate(image, '', editPrompt);
      return;
    }
    if (!canvasRef.current) return;

    const width = canvasRef.current.width;
    const height = canvasRef.current.height;
    const sourceCtx = canvasRef.current.getContext('2d');
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = width;
    tempCanvas.height = height;
    const tCtx = tempCanvas.getContext('2d');
    if (!sourceCtx || !tCtx) return;

    // Export a crisp binary PNG mask (white #FFFFFF = editable, black #000000 = preserved).
    const sourcePixels = sourceCtx.getImageData(0, 0, width, height).data;
    const output = tCtx.createImageData(width, height);
    const outData = output.data;
    for (let offset = 0; offset < sourcePixels.length; offset += 4) {
      const editable = (sourcePixels[offset + 3] ?? 0) > 127 ? 255 : 0;
      outData[offset] = editable;
      outData[offset + 1] = editable;
      outData[offset + 2] = editable;
      outData[offset + 3] = 255;
    }
    tCtx.putImageData(output, 0, 0);

    onGenerate(image, tempCanvas.toDataURL('image/png'), editPrompt);
  };

  const handleReset = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx && canvasRef.current) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    saveHistory(null);
  }, [saveHistory]);

  const handleInvert = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = data.data;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const wasPainted = (pixels[offset + 3] ?? 0) > 127;
      pixels[offset] = 255;
      pixels[offset + 1] = 77;
      pixels[offset + 2] = 141;
      pixels[offset + 3] = wasPainted ? 0 : 255;
    }
    ctx.putImageData(data, 0, 0);
    saveHistory();
  }, [saveHistory]);

  const handleFill = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ff4d8d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    saveHistory();
  }, [saveHistory]);

  return {
    canvasRef,
    canvasReady,
    containerRef,
    brushCursorRef,
    editPrompt,
    setEditPrompt: changePrompt,
    toolMode,
    setToolMode,
    brushSize,
    setBrushSize,
    maskOpacity,
    setMaskOpacity,
    historyIndex,
    hasMask,
    textareaRef,
    handleClose,
    handleGenerate,
    canRedo,
    handleUndo,
    handleRedo,
    handleInvert,
    handleFill,
    handleReset,
    positionBrush,
    brushKey,
    finishBrush,
    startDrawing,
    draw,
    stopDrawing,
    discardDraft,
  };
}

/**
 * The editor hides the composer, so the reference's edit button does not exist while the dialog
 * closes. Focus it when it is back, unless something else took the focus first.
 */
function useReturnFocusToReference(name: string | undefined) {
  useEffect(() => {
    if (!name) return;
    return () => {
      let frames = 30;
      const focusWhenBack = () => {
        const active = document.activeElement;
        if (active && active !== document.body) return;
        const button = document.querySelector<HTMLElement>(
          `[data-reference-edit="${CSS.escape(name)}"]`,
        );
        if (button) button.focus();
        else if ((frames -= 1) > 0) requestAnimationFrame(focusWhenBack);
      };
      requestAnimationFrame(focusWhenBack);
    };
  }, [name]);
}

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  isOpen,
  onClose: onClosed,
  image,
  onGenerate,
  isGenerating,
  editsUnavailable,
  notice,
  requireMask = true,
  onSwitchToNanoBanana3,
  backgroundControl,
  draft,
  onDraftChange,
}) => {
  const { t } = useT();
  useReturnFocusToReference(image?.name);
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);
  const title = t(requireMask ? 'imageMenu.editMask' : 'imageEditor.promptEdit');
  const {
    canvasRef,
    canvasReady,
    containerRef,
    brushCursorRef,
    editPrompt,
    setEditPrompt,
    toolMode,
    setToolMode,
    brushSize,
    setBrushSize,
    maskOpacity,
    setMaskOpacity,
    historyIndex,
    hasMask,
    textareaRef,
    handleClose,
    handleGenerate,
    canRedo,
    handleUndo,
    handleRedo,
    handleInvert,
    handleFill,
    handleReset,
    positionBrush,
    brushKey,
    finishBrush,
    startDrawing,
    draw,
    stopDrawing,
    discardDraft,
  } = useImageEditor({
    isOpen,
    onClose,
    image,
    onGenerate,
    isGenerating,
    requireMask,
    draft,
    onDraftChange,
  });

  return (
    <Dialog
      open={isOpen && dialogOpen}
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus="#image-editor-prompt"
        aria-label={title}
        className="inset-0 m-0 h-dvh w-screen max-h-none max-w-none sm:max-w-none rounded-none border-0 bg-[color:var(--wb-bg)] gap-0 p-0 studio-image-editor"
      >
        <div className="studio-bar flex min-h-14 w-full shrink-0 items-center gap-3 border-b border-border px-4 py-2.5 md:px-5">
          <span className="grid size-9 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] shadow-[var(--shadow-raised)]">
            {requireMask ? (
              <Brush aria-hidden="true" className="size-5" />
            ) : (
              <Sparkles aria-hidden="true" className="size-5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <h2 className="truncate text-sm font-semibold text-[color:var(--wb-ink)]">{title}</h2>
              <SettingsInfo label={title} text={t('imageEditor.draftHelp')} />
            </div>
          </div>
          {hasMask || editPrompt.trim() ? (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label={t('imageEditor.discardDraft')}
              data-tooltip={t('imageEditor.discardDraft')}
              onClick={discardDraft}
              disabled={isGenerating}
            >
              <Trash aria-hidden="true" />
              <span className="hidden sm:inline">{t('imageEditor.discardDraft')}</span>
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label={t('imageEditor.close')}
            data-tooltip={t('imageEditor.close')}
            data-icon-action=""
            onClick={handleClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div
            className="relative flex min-h-[30dvh] min-w-0 flex-1 items-center justify-center overflow-hidden bg-[color:var(--wb-bg)] p-6"
            ref={containerRef}
          >
            {image && (
              <img
                src={image.dataUrl}
                alt=""
                className="absolute inset-6 object-contain pointer-events-none opacity-100"
                style={{
                  width: 'calc(100% - 48px)',
                  height: 'calc(100% - 48px)',
                }}
              />
            )}
            <canvas
              ref={canvasRef}
              // It appears with the size of the image, so it never grows into place.
              hidden={!canvasReady}
              tabIndex={requireMask ? 0 : -1}
              aria-label={requireMask ? t('editor.keyboardBrush') : undefined}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) positionBrush(e.currentTarget);
              }}
              onKeyDown={brushKey}
              onKeyUp={(e) => {
                if (e.key === ' ') finishBrush(e.currentTarget);
              }}
              onBlur={() => finishBrush()}
              onPointerDown={startDrawing}
              onPointerMove={draw}
              onPointerUp={stopDrawing}
              onPointerCancel={stopDrawing}
              onPointerLeave={stopDrawing}
              className={`relative z-10 shadow-(--shadow-overlay) ${requireMask ? 'cursor-none touch-none' : 'pointer-events-none opacity-0'}`}
              style={requireMask ? { opacity: maskOpacity / 100 } : undefined}
            />
            {requireMask ? (
              <div
                ref={brushCursorRef}
                hidden
                aria-hidden="true"
                className={`fixed pointer-events-none rounded-full mix-blend-difference z-110 border ${
                  toolMode === 'eraser'
                    ? 'border-dashed border-white'
                    : 'border-border shadow-(--shadow-overlay)'
                }`}
                style={{
                  width: brushSize,
                  height: brushSize,
                  transform: `translate(-50%, -50%)`,
                }}
              />
            ) : null}
          </div>

          <ImageEditorControlsPanel
            editPrompt={editPrompt}
            onEditPromptChange={setEditPrompt}
            textareaRef={textareaRef}
            toolMode={toolMode}
            onToolModeChange={setToolMode}
            brushSize={brushSize}
            onBrushSizeChange={setBrushSize}
            maskOpacity={maskOpacity}
            onMaskOpacityChange={setMaskOpacity}
            historyIndex={historyIndex}
            hasMask={hasMask}
            isGenerating={isGenerating}
            canRedo={canRedo}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onInvert={handleInvert}
            onFill={handleFill}
            onReset={handleReset}
            editsUnavailable={editsUnavailable}
            onGenerate={handleGenerate}
            notice={notice}
            requireMask={requireMask}
            onSwitchToNanoBanana3={onSwitchToNanoBanana3}
            backgroundControl={backgroundControl}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};
