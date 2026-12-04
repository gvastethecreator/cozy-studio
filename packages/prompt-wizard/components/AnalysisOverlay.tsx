import React, { useEffect, useRef, useState, useLayoutEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AnalysisLogEntry, AnalysisMetrics } from '../types';
import { IconTerminal, IconSearch } from './Icons';
import { ScanningHUD } from './ScanningHUD';
import { SmartImage } from './ui/SmartImage';

interface AnalysisOverlayProps {
  progress: number;
  logs: AnalysisLogEntry[];
  metrics: AnalysisMetrics;
  sessionName?: string;
  mediaPreview?: string;
  onDismiss?: () => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const getFocusableElements = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getAttribute('aria-hidden') !== 'true',
  );

const inertOutsideModal = (modal: HTMLElement) => {
  const changedElements: HTMLElement[] = [];
  let current: HTMLElement | null = modal;

  while (
    current?.parentElement &&
    current.parentElement !== document.body &&
    !current.parentElement.classList.contains('prompt-wizard')
  ) {
    const parent: HTMLElement = current.parentElement;
    Array.from(parent.children).forEach((child) => {
      if (child === current || !(child instanceof HTMLElement) || child.inert) return;
      child.inert = true;
      changedElements.push(child);
    });
    current = parent;
  }

  return () => {
    changedElements.reverse().forEach((element) => {
      element.inert = false;
    });
  };
};

export const AnalysisOverlay: React.FC<AnalysisOverlayProps> = ({
  progress,
  logs,
  metrics,
  sessionName,
  mediaPreview,
  onDismiss,
}) => {
  const logScrollRef = useRef<HTMLDivElement>(null);
  const followLogsRef = useRef(true);
  const imageRef = useRef<HTMLImageElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [overlayDims, setOverlayDims] = useState<{
    width: number;
    height: number;
    top: number;
    left: number;
  } | null>(null);
  const [showForceClose, setShowForceClose] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShowForceClose(true), 15000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const logScroll = logScrollRef.current;
    if (logScroll && followLogsRef.current) logScroll.scrollTop = logScroll.scrollHeight;
  }, [logs]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restoreOutside = inertOutsideModal(overlay);
    const focusInitialElement = () => {
      const firstFocusable = getFocusableElements(overlay)[0];
      (firstFocusable ?? overlay).focus({ preventScroll: true });
    };
    const frameId = requestAnimationFrame(focusInitialElement);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!onDismiss) return;
        event.preventDefault();
        onDismiss();
        return;
      }
      if (event.key !== 'Tab') return;

      if (!overlay.contains(document.activeElement)) {
        event.preventDefault();
        focusInitialElement();
        return;
      }

      const focusableElements = getFocusableElements(overlay);
      if (focusableElements.length === 0) {
        event.preventDefault();
        overlay.focus({ preventScroll: true });
        return;
      }

      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(frameId);
      document.removeEventListener('keydown', handleKeyDown);
      restoreOutside();
      const previousFocus = previousFocusRef.current;
      const canRestorePreviousFocus = Boolean(
        previousFocus?.isConnected &&
        previousFocus !== document.body &&
        !previousFocus.closest('[inert]') &&
        !previousFocus.closest('[aria-hidden="true"]'),
      );
      const returnFocusTarget = canRestorePreviousFocus
        ? previousFocus
        : document.querySelector<HTMLElement>('[data-analysis-return-focus]');
      returnFocusTarget?.focus({ preventScroll: true });
    };
  }, [onDismiss]);

  // Callback kept for future logic if needed, but currently does nothing visual
  const handlePassComplete = useCallback(() => {
    // Animation loop managed internally by ScanningHUD now
  }, []);

  const updateOverlayDimensions = useCallback(() => {
    if (!imageRef.current || !containerRef.current) return;

    const img = imageRef.current;
    const container = containerRef.current;

    if (!img.naturalWidth || !img.naturalHeight) return;

    const naturalRatio = img.naturalWidth / img.naturalHeight;
    const containerRatio = container.clientWidth / container.clientHeight;

    let renderWidth, renderHeight, top, left;

    if (containerRatio > naturalRatio) {
      renderHeight = container.clientHeight;
      renderWidth = renderHeight * naturalRatio;
      top = 0;
      left = (container.clientWidth - renderWidth) / 2;
    } else {
      renderWidth = container.clientWidth;
      renderHeight = renderWidth / naturalRatio;
      left = 0;
      top = (container.clientHeight - renderHeight) / 2;
    }

    const next = {
      width: Math.floor(renderWidth),
      height: Math.floor(renderHeight),
      top: Math.floor(top),
      left: Math.floor(left),
    };

    // Evitar actualizaciones de estado si los números son idénticos
    setOverlayDims((prev) => {
      if (
        prev &&
        prev.width === next.width &&
        prev.height === next.height &&
        prev.left === next.left &&
        prev.top === next.top
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => updateOverlayDimensions());
    if (containerRef.current) observer.observe(containerRef.current);

    if (imageRef.current) {
      if (imageRef.current.complete) updateOverlayDimensions();
      else imageRef.current.onload = updateOverlayDimensions;
    }

    return () => observer.disconnect();
  }, [mediaPreview, updateOverlayDimensions]);

  const logTone: Record<string, string> = {
    ANÁLISIS: 'text-app-accent',
    GENERACIÓN: 'text-app-warning',
    SISTEMA: 'text-app-success',
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={sessionName ? `Análisis de ${sessionName}` : 'Análisis en curso'}
      data-modal="analysis"
      ref={overlayRef}
      tabIndex={-1}
      className="studio-scrim wizard-analysis-overlay absolute inset-0 z-[250] overflow-auto overscroll-contain p-3"
    >
      <div className="wizard-analysis-layout flex min-h-full flex-col gap-3">
        <div className="studio-surface wizard-card flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-1 basis-48 items-center gap-2">
            <div className="relative flex size-10 shrink-0 items-center justify-center">
              <svg viewBox="0 0 52 52" className="w-full h-full transform -rotate-90">
                <circle
                  cx="26"
                  cy="26"
                  r="22"
                  stroke="currentColor"
                  strokeWidth="3"
                  fill="transparent"
                  className="text-app-muted"
                />
                <motion.circle
                  cx="26"
                  cy="26"
                  r="22"
                  stroke="currentColor"
                  strokeWidth="3"
                  fill="transparent"
                  strokeDasharray={138.2}
                  strokeDashoffset={138.2 - (138.2 * progress) / 100}
                  strokeLinecap="round"
                  className="text-app-accent"
                />
              </svg>
              <span className="absolute text-xs font-black text-app-text font-mono">
                {Math.round(progress)}%
              </span>
            </div>
            <div>
              <h2 className="wizard-section-title">
                {progress < 100 ? 'Analizando Imagen' : 'Análisis Completo'}
              </h2>
              <p className="mt-1 text-xs text-app-muted [overflow-wrap:anywhere]">
                {metrics.currentStep || 'Iniciando...'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="studio-list-row px-2 py-1 font-mono text-app-muted">
              {metrics.elapsedTime.toFixed(1)}s
            </div>
            <AnimatePresence>
              {showForceClose && (
                <motion.button
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  type="button"
                  onClick={onDismiss}
                  aria-label="Detener análisis"
                  className="studio-ghost-control wizard-danger"
                >
                  Detener análisis
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="wizard-analysis-body grid min-h-0 flex-1 gap-3">
          <div className="studio-well wizard-card wizard-analysis-media relative min-w-0">
            <div
              className="relative w-full h-full flex items-center justify-center bg-app-inset overflow-hidden"
              ref={containerRef}
            >
              {mediaPreview ? (
                <>
                  <SmartImage
                    ref={imageRef}
                    src={mediaPreview}
                    // FIX: Changed max-w/max-h to w-full h-full so object-contain centers it correctly relative to the wrapper
                    className="w-full h-full object-contain transition-all duration-700 z-10 brightness-[0.4] grayscale"
                    alt="Referencia de análisis"
                    onLoad={updateOverlayDimensions}
                  />
                  {overlayDims && (
                    <ScanningHUD
                      isActive={true}
                      imageUrl={mediaPreview}
                      overlayDims={overlayDims}
                      onPassComplete={handlePassComplete}
                      progress={progress}
                    />
                  )}
                </>
              ) : (
                <div className="absolute inset-0 grid content-center justify-items-center gap-2 text-app-muted">
                  <IconSearch className="size-5" />
                  <span className="text-xs">Cargando vista previa...</span>
                </div>
              )}
            </div>
          </div>

          <section
            className="studio-surface wizard-card wizard-analysis-progress flex min-w-0 flex-col"
            aria-label="Progreso"
          >
            <h3 className="wizard-section-title flex shrink-0 items-center gap-2 border-b border-app-line px-3 py-2">
              <IconTerminal className="size-4" aria-hidden="true" />
              Progreso
            </h3>
            <div
              ref={logScrollRef}
              tabIndex={0}
              role="region"
              aria-label="Registro del análisis"
              className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-3"
              onScroll={(event) => {
                const node = event.currentTarget;
                followLogsRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 16;
              }}
            >
              {logs.map((log) => (
                <div key={log.id} className="studio-list-row space-y-1 p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className={logTone[log.subsystem] ?? 'text-app-muted'}>
                      {log.subsystem}
                    </span>
                    <time
                      dateTime={new Date(log.timestamp).toISOString()}
                      className="font-mono text-app-muted"
                    >
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </time>
                  </div>
                  <p className="text-xs text-app-text [overflow-wrap:anywhere]">{log.message}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </motion.div>
  );
};
