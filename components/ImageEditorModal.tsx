import { Textarea } from '@/components/ui/textarea';
import { Slider } from '@/components/ui/Slider';
import { Button } from '@/components/ui/button';
import { CozyLoader } from './CozyMascot';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  IconPencilFilled as Brush,
  IconEraser as Eraser,
  IconSparklesFilled as Sparkles,
  IconX as X,
} from '@tabler/icons-react';
import React, { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { isImageEditorApplyDisabled } from '../lib/grokImagineUiPolicy';
import { useT } from '../lib/i18n';
import type { Attachment } from '../types';
import { useLatestRef } from '../hooks/useLatestRef';

type MaskToolMode = 'brush' | 'eraser';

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
  isGenerating: boolean;
  onUndo: () => void;
  onInvert: () => void;
  onFill: () => void;
  onReset: () => void;
  onGenerate: () => void;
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
  isGenerating,
  onUndo,
  onInvert,
  onFill,
  onReset,
  onGenerate,
  notice,
  requireMask = true,
  onSwitchToNanoBanana3,
  backgroundControl,
}: ImageEditorControlsPanelProps) {
  const { t } = useT();
  const missingStep = isGenerating
    ? null
    : requireMask && historyIndex < 0
      ? t('editor.nextStepMask')
      : !editPrompt.trim()
        ? t('editor.nextStepPrompt')
        : null;
  return (
    <div className="studio-inspector custom-scrollbar flex max-h-[44vh] w-full flex-col gap-5 overflow-y-auto bg-[color:var(--wb-panel)] p-4 sm:p-5 md:max-h-none md:w-80 md:gap-6 md:p-5">
      {notice ? (
        <div className="space-y-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
          <p
            role="status"
            className="text-[11px] font-medium leading-relaxed text-[color:var(--wb-muted)]"
          >
            {notice}
          </p>
          {onSwitchToNanoBanana3 ? (
            <Button
              variant="secondary"
              type="button"
              onClick={onSwitchToNanoBanana3}
              className="h-8 w-full justify-center text-[11px]"
            >
              {t('editor.switchToNb3')}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="space-y-3 sm:space-y-4">
        <label
          htmlFor="image-editor-prompt"
          className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] tracking-normal"
        >
          Edit Prompt
        </label>
        <Textarea
          id="image-editor-prompt"
          ref={textareaRef}
          value={editPrompt}
          onChange={(e) => onEditPromptChange(e.target.value)}
          placeholder="Describe the changes..."
          aria-label="Edit prompt"
          className="w-full min-h-24 max-h-44 bg-[color:var(--wb-well)] rounded-[var(--wb-radius)] p-4 text-[13px] font-bold leading-relaxed focus:bg-[color:color-mix(in_srgb,var(--wba-bg)_72%,#000)] transition-colors outline-none resize-none placeholder:text-[color:var(--wb-dim)] custom-scrollbar sm:min-h-40 sm:max-h-75 sm:p-5"
        />
      </div>

      {requireMask ? (
        <div className="space-y-4">
          <div role="group" aria-label="Mask tool" className="grid grid-cols-2 gap-2">
            <Button
              variant={toolMode === 'brush' ? 'default' : 'ghost'}
              type="button"
              aria-pressed={toolMode === 'brush'}
              onClick={() => onToolModeChange('brush')}
              className="h-9 justify-center gap-1.5 text-xs"
            >
              <Brush width={14} height={14} aria-hidden="true" />
              <span>{t('editor.brush')}</span>
            </Button>
            <Button
              variant={toolMode === 'eraser' ? 'default' : 'ghost'}
              type="button"
              aria-pressed={toolMode === 'eraser'}
              onClick={() => onToolModeChange('eraser')}
              className="h-9 justify-center gap-1.5 text-xs"
            >
              <Eraser width={14} height={14} aria-hidden="true" />
              <span>{t('editor.eraser')}</span>
            </Button>
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Brush className="size-4 text-[color:var(--wb-dim)]" aria-hidden="true" />
              <span>Brush Size</span>
            </div>
            <Slider
              showValue
              aria-label="Brush Size"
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
            <Button
              variant="ghost"
              type="button"
              onClick={onInvert}
              className="h-9 justify-center bg-white/3 rounded-[var(--wb-radius)] text-[length:var(--wbp-label)] font-semibold hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]"
            >
              {t('editor.invertMask')}
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={onFill}
              className="h-9 justify-center bg-white/3 rounded-[var(--wb-radius)] text-[length:var(--wbp-label)] font-semibold hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]"
            >
              {t('editor.fillMask')}
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={onUndo}
              disabled={historyIndex < 0}
              className="h-9 justify-center bg-white/3 rounded-[var(--wb-radius)] text-[length:var(--wbp-label)] font-semibold hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]"
            >
              Undo
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={onReset}
              className="h-9 justify-center bg-red-500/5 rounded-[var(--wb-radius)] text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-danger)] hover:text-[color:var(--wb-danger)] hover:bg-red-500/10"
            >
              Reset
            </Button>
          </div>
        </div>
      ) : null}

      {backgroundControl}
      <div className="mt-auto">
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
          size="icon"
          type="button"
          aria-label="Generate image edit"
          aria-describedby={missingStep ? 'image-editor-next-step' : undefined}
          onClick={onGenerate}
          disabled={isImageEditorApplyDisabled({
            isGenerating,
            editPrompt,
            historyIndex,
            requireMask,
          })}
          className=" w-full h-10  disabled:cursor-not-allowed"
        >
          {isGenerating ? <CozyLoader size={18} /> : <Sparkles width={18} height={18} />}
          {!isGenerating && <span>Generate edit</span>}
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

  const initialDraft = useRef(draft);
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
  const historyRef = useRef<(ImageData | null)[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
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
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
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
      const mask = initialDraft.current?.mask;
      if (mask && mask.width === canvas.width && mask.height === canvas.height) {
        ctx.putImageData(mask, 0, 0);
        historyRef.current = [mask];
        setHistoryIndex(0);
      }
    };
    img.src = image.dataUrl;
    return () => {
      img.onload = null;
    };
  }, [image]);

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

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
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
    (mask?: ImageData | null) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      const newHistory = historyRef.current.slice(0, historyIndex + 1);
      if (newHistory.length > 20) newHistory.shift();

      const snapshot =
        mask === undefined ? ctx.getImageData(0, 0, canvas.width, canvas.height) : mask;
      newHistory.push(snapshot);
      historyRef.current = newHistory;
      setHistoryIndex(newHistory.length - 1);
      saveDraft(snapshot);
    },
    [historyIndex, saveDraft],
  );

  const moveBrushCursor = useCallback((clientX: number, clientY: number) => {
    if (!brushCursorRef.current) return;
    brushCursorRef.current.style.left = `${clientX}px`;
    brushCursorRef.current.style.top = `${clientY}px`;
  }, []);

  const startDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!requireMask) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    moveBrushCursor(e.clientX, e.clientY);
    isDrawingRef.current = true;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPointerPos(e);
    ctx.globalCompositeOperation = toolMode === 'eraser' ? 'destination-out' : 'source-over';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.fillStyle = '#ff4d8d';
    ctx.beginPath();
    ctx.arc(
      x,
      y,
      (brushSize * (canvasRef.current!.width / canvasRef.current!.getBoundingClientRect().width)) /
        2,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    moveBrushCursor(e.clientX, e.clientY);
    if (!isDrawingRef.current || !requireMask) return;
    e.preventDefault();
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;

    const { x, y } = getPointerPos(e);
    const rect = canvasRef.current!.getBoundingClientRect();
    const scale = canvasRef.current!.width / rect.width;

    ctx.globalCompositeOperation = toolMode === 'eraser' ? 'destination-out' : 'source-over';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ff4d8d';
    ctx.lineWidth = brushSize * scale;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e?.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      saveHistory();
    }
  };

  const handleUndo = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !canvasRef.current) return;

    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      const mask = historyRef.current[newIndex];
      if (mask) ctx.putImageData(mask, 0, 0);
      else ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      saveDraft(mask);
    } else {
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      setHistoryIndex(-1);
      saveDraft(null);
    }
  };

  const handleClose = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = isDrawingRef.current ? canvas?.getContext('2d') : null;
    saveDraft(
      canvas && ctx ? ctx.getImageData(0, 0, canvas.width, canvas.height) : savedMask.current,
    );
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
    const sourceCtx = canvasRef.current.getContext('2d', { willReadFrequently: true });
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

  const handleWindowPointerMove = useEffectEvent((event: PointerEvent) => {
    moveBrushCursor(event.clientX, event.clientY);
  });

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      handleWindowPointerMove(e);
    };
    if (isOpen) window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, [isOpen]);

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
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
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
    textareaRef,
    handleClose,
    handleGenerate,
    handleUndo,
    handleInvert,
    handleFill,
    handleReset,
    startDrawing,
    draw,
    stopDrawing,
    discardDraft,
  };
}

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  isOpen,
  onClose: onClosed,
  image,
  onGenerate,
  isGenerating,
  notice,
  requireMask = true,
  onSwitchToNanoBanana3,
  backgroundControl,
  draft,
  onDraftChange,
}) => {
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);
  const {
    canvasRef,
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
    textareaRef,
    handleClose,
    handleGenerate,
    handleUndo,
    handleInvert,
    handleFill,
    handleReset,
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
        finalFocus={image ? `[aria-label="Edit ${CSS.escape(image.name)}"]` : undefined}
        aria-label="Image editor"
        className="inset-0 m-0 h-dvh w-screen max-h-none max-w-none sm:max-w-none rounded-none border-0 bg-[color:var(--wba-bg)] gap-0 p-0 studio-image-editor"
      >
        <div className="studio-bar flex shrink-0 min-h-16 w-full items-center justify-between gap-3 border-b border-[color:var(--wb-line)] px-4 py-3 sm:h-20 sm:px-10 sm:py-0">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <div className="rounded-[var(--wb-radius)] bg-accent-500/10 p-2 sm:p-2.5">
              <Sparkles width={18} height={18} className="text-accent-400 sm:size-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-xs font-semibold tracking-normal text-[color:var(--wb-ink)] sm:text-sm">
                {requireMask ? 'Precision Inpaint' : 'Prompt Edit'}
              </h2>
              <p className="hidden text-[length:var(--wbp-label)] text-[color:var(--wb-dim)] font-bold tracking-tight sm:block">
                {requireMask
                  ? 'Edit masked area and regenerate'
                  : 'Describe the change, then apply'}
              </p>
              <p className="text-xs text-[color:var(--wb-muted)]">
                Closing keeps this image's draft in this tab. Discard draft clears it.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" type="button" onClick={discardDraft} disabled={isGenerating}>
              Discard draft
            </Button>
            <Button
              variant="ghost"
              type="button"
              aria-label="Close image editor"
              onClick={handleClose}
              className="rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] p-3 text-[color:var(--wb-dim)] shadow-xl transition-[background-color,color] hover:bg-[color:var(--wb-bar)] hover:text-[color:var(--wb-ink)]"
            >
              <X width={24} height={24} />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div
            className="relative flex min-h-[42vh] min-w-0 flex-1 items-center justify-center overflow-hidden bg-[color:var(--wb-canvas)] p-6"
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
              onPointerDown={startDrawing}
              onPointerMove={draw}
              onPointerUp={stopDrawing}
              onPointerCancel={stopDrawing}
              onPointerLeave={stopDrawing}
              className={`relative z-10 shadow-[0_0_100px_rgba(255,255,255,0.05)] ${requireMask ? 'cursor-none touch-none' : 'pointer-events-none opacity-0'}`}
              style={requireMask ? { opacity: maskOpacity / 100 } : undefined}
            />
            {requireMask ? (
              <div
                ref={brushCursorRef}
                className={`fixed pointer-events-none rounded-full mix-blend-difference z-110 border ${
                  toolMode === 'eraser'
                    ? 'border-dashed border-white'
                    : 'border-[color:var(--wb-line)] shadow-2xl'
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
            isGenerating={isGenerating}
            onUndo={handleUndo}
            onInvert={handleInvert}
            onFill={handleFill}
            onReset={handleReset}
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
