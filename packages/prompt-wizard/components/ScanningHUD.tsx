import { logger } from '../lib/logger';

import React, { useEffect, useRef } from 'react';

// =============================================================================
// ⚡ HUD CONFIGURATION (RADIAL PERFORMANCE MODE)
// =============================================================================
const HUD_CONFIG = {
  CELL_SIZE: 16,
  SCAN_SPEED: 4.5,
  WAVE_THICKNESS: 600,
  FPS: 60,
  PAUSE_FRAMES: 10,
  CHARS: '⁕⁜※◌○-−+×·⁙⁘⁝',
};

interface OverlayDims {
  width: number;
  height: number;
  top: number;
  left: number;
}

interface ScanningHUDProps {
  isActive: boolean;
  imageUrl?: string;
  overlayDims?: OverlayDims | null;
  onPassComplete?: () => void;
  progress?: number;
}

interface GridCell {
  x: number;
  y: number;
  charIndex: number;
  brightness: number;
  color: [number, number, number];
}

const ScanningHUDComponent: React.FC<ScanningHUDProps> = ({
  isActive,
  imageUrl,
  overlayDims,
  onPassComplete,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>(null);
  const gridRef = useRef<GridCell[]>([]);

  // Animation State
  const stateRef = useRef({
    scanRadius: -HUD_CONFIG.WAVE_THICKNESS,
    maxRadius: 0,
    centerX: 0,
    centerY: 0,
    isDelaying: false,
    delayCounter: 0,
    isLoaded: false,
  });

  const resetScanGeometry = (width: number, height: number) => {
    const marginX = width * 0.2;
    const marginY = height * 0.2;

    const cx = marginX + Math.random() * (width - 2 * marginX);
    const cy = marginY + Math.random() * (height - 2 * marginY);

    const d1 = Math.hypot(cx, cy);
    const d2 = Math.hypot(cx - width, cy);
    const d3 = Math.hypot(cx, cy - height);
    const d4 = Math.hypot(cx - width, cy - height);

    stateRef.current.centerX = cx;
    stateRef.current.centerY = cy;
    stateRef.current.maxRadius = Math.max(d1, d2, d3, d4) + HUD_CONFIG.WAVE_THICKNESS;
    stateRef.current.scanRadius = -HUD_CONFIG.WAVE_THICKNESS;
  };

  useEffect(() => {
    if (!imageUrl || !overlayDims || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    // Set canvas size
    canvas.width = overlayDims.width;
    canvas.height = overlayDims.height;

    let isMounted = true;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!isMounted) return;

      // Process image to grid
      const cols = Math.max(1, Math.ceil(canvas.width / HUD_CONFIG.CELL_SIZE));
      const rows = Math.max(1, Math.ceil(canvas.height / HUD_CONFIG.CELL_SIZE));

      // Draw to offscreen canvas to get pixels
      const offscreen = document.createElement('canvas');
      offscreen.width = cols;
      offscreen.height = rows;
      const offCtx = offscreen.getContext('2d');

      if (offCtx) {
        offCtx.drawImage(img, 0, 0, cols, rows);
        try {
          const imgData = offCtx.getImageData(0, 0, cols, rows);
          const pixels = imgData.data;
          const newGrid: GridCell[] = [];

          for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
              const idx = (y * cols + x) * 4;
              const r = pixels[idx];
              const g = pixels[idx + 1];
              const b = pixels[idx + 2];

              const brightness = r * 0.299 + g * 0.587 + b * 0.114;

              if (brightness > 15) {
                const normB = brightness / 255;
                const charIdx = Math.floor((brightness / 255) * (HUD_CONFIG.CHARS.length - 1));

                newGrid.push({
                  x: x * HUD_CONFIG.CELL_SIZE + HUD_CONFIG.CELL_SIZE / 2,
                  y: y * HUD_CONFIG.CELL_SIZE + HUD_CONFIG.CELL_SIZE / 2,
                  charIndex: Math.max(0, Math.min(HUD_CONFIG.CHARS.length - 1, charIdx)),
                  brightness: normB,
                  color: [r, g, b],
                });
              }
            }
          }
          gridRef.current = newGrid;
          stateRef.current.isLoaded = true;
          resetScanGeometry(canvas.width, canvas.height);
        } catch (e) {
          logger.error('[ScanningHUD] Error reading image data (CORS?):', e);
        }
      }
    };
    img.onerror = (err) => {
      logger.error('[ScanningHUD] Failed to load image:', err);
    };
    img.src = imageUrl;

    return () => {
      isMounted = false;
    };
  }, [imageUrl, overlayDims?.width, overlayDims?.height]);

  useEffect(() => {
    if (!isActive || !canvasRef.current) {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let lastTime = performance.now();
    const frameInterval = 1000 / HUD_CONFIG.FPS;

    const render = (time: number) => {
      animationRef.current = requestAnimationFrame(render);

      const deltaTime = time - lastTime;
      if (deltaTime < frameInterval) return;
      lastTime = time - (deltaTime % frameInterval);

      const state = stateRef.current;
      if (!state.isLoaded) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (state.isDelaying) {
        state.delayCounter++;
        if (state.delayCounter > HUD_CONFIG.PAUSE_FRAMES) {
          state.isDelaying = false;
          resetScanGeometry(canvas.width, canvas.height);
        }
        return;
      }

      state.scanRadius += HUD_CONFIG.SCAN_SPEED;

      if (state.scanRadius > state.maxRadius) {
        state.isDelaying = true;
        state.delayCounter = 0;
        if (onPassComplete) onPassComplete();
      }

      ctx.font = `bold ${HUD_CONFIG.CELL_SIZE * 0.95}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const grid = gridRef.current;
      for (let i = 0; i < grid.length; i++) {
        const cell = grid[i];

        const dx = cell.x - state.centerX;
        const dy = cell.y - state.centerY;
        const dist = Math.sqrt(dx * dx + dy * dy);

        const distDiff = state.scanRadius - dist;

        if (distDiff > 0 && distDiff < HUD_CONFIG.WAVE_THICKNESS) {
          let waveIntensity = 1 - distDiff / HUD_CONFIG.WAVE_THICKNESS;
          waveIntensity = Math.pow(waveIntensity, 3);

          if (waveIntensity > 0.02) {
            const alpha = waveIntensity;
            const boost = 1.0 + waveIntensity * 3.5;

            const r = Math.min(255, cell.color[0] * boost);
            const g = Math.min(255, cell.color[1] * boost);
            const b = Math.min(255, cell.color[2] * boost);

            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;

            let displayChar;
            if (Math.random() < waveIntensity * 0.85) {
              displayChar = HUD_CONFIG.CHARS.charAt(
                Math.floor(Math.random() * HUD_CONFIG.CHARS.length),
              );
            } else {
              displayChar = HUD_CONFIG.CHARS.charAt(cell.charIndex);
            }

            ctx.fillText(displayChar, cell.x, cell.y);
          }
        }
      }
    };

    animationRef.current = requestAnimationFrame(render);

    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [isActive, onPassComplete]);

  if (!overlayDims) return null;

  return (
    <canvas
      ref={canvasRef}
      className="absolute z-50 pointer-events-none transition-opacity duration-700"
      style={{
        top: overlayDims.top,
        left: overlayDims.left,
        width: overlayDims.width,
        height: overlayDims.height,
        opacity: isActive ? 0.8 : 0,
      }}
    />
  );
};

export const ScanningHUD = React.memo(ScanningHUDComponent, (prev, next) => {
  return (
    prev.isActive === next.isActive &&
    prev.imageUrl === next.imageUrl &&
    prev.overlayDims?.width === next.overlayDims?.width &&
    prev.overlayDims?.height === next.overlayDims?.height &&
    prev.overlayDims?.top === next.overlayDims?.top &&
    prev.overlayDims?.left === next.overlayDims?.left
  );
});
