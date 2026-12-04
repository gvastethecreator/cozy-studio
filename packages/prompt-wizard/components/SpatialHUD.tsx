import React, { useState, useRef, useLayoutEffect } from 'react';
import { SpatialObject } from '../types';
import { IconTerminal, IconEye, IconLayers, IconTarget } from './Icons';
import { SmartImage } from './ui/SmartImage';

interface SpatialHUDProps {
  objects: SpatialObject[];
  imageUrl: string;
  externalHoveredId?: string | null;
}

// Cyber-Palette de alto contraste para diferenciación clara
export const HUD_COLORS = [
  '#F472B6', // Pink 400
  '#2DD4BF', // Teal 400
  '#FBBF24', // Amber 400
  '#A78BFA', // Violet 400
  '#34D399', // Emerald 400
  '#60A5FA', // Blue 400
  '#FB7185', // Rose 400
  '#C084FC', // Purple 400
];

export const SpatialHUD: React.FC<SpatialHUDProps> = ({ objects, imageUrl, externalHoveredId }) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showLabels, setShowLabels] = useState(true);
  const [isHUDFilterActive, setIsHUDFilterActive] = useState(false);

  // Geometry State
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [overlayStyle, setOverlayStyle] = useState<React.CSSProperties>({
    opacity: 0, // Hide until calculated
  });

  const activeId = externalHoveredId || hoveredId;

  // --- GEOMETRY CALCULATION ENGINE ---
  // Calculates the exact position of the image within the container (handling object-fit: contain)
  const updateOverlayGeometry = () => {
    const container = containerRef.current;
    const img = imgRef.current;

    if (!container || !img || !img.naturalWidth || !img.naturalHeight) return;

    const cWidth = container.clientWidth;
    const cHeight = container.clientHeight;
    const nWidth = img.naturalWidth;
    const nHeight = img.naturalHeight;

    const cRatio = cWidth / cHeight;
    const nRatio = nWidth / nHeight;

    let renderWidth, renderHeight, top, left;

    if (cRatio > nRatio) {
      // Container is wider than image (Black bars on Left/Right)
      renderHeight = cHeight;
      renderWidth = renderHeight * nRatio;
      top = 0;
      left = (cWidth - renderWidth) / 2;
    } else {
      // Container is taller than image (Black bars on Top/Bottom)
      renderWidth = cWidth;
      renderHeight = renderWidth / nRatio;
      left = 0;
      top = (cHeight - renderHeight) / 2;
    }

    setOverlayStyle({
      position: 'absolute',
      top: `${top}px`,
      left: `${left}px`,
      width: `${renderWidth}px`,
      height: `${renderHeight}px`,
      opacity: 1,
      pointerEvents: 'none', // Allow clicks to pass through to image if needed
    });
  };

  useLayoutEffect(() => {
    // Initial calculation
    updateOverlayGeometry();

    // Listen for container resize
    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(updateOverlayGeometry);
    });

    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => observer.disconnect();
  }, [imageUrl]); // Recalculate if URL changes

  if (!objects || objects.length === 0) {
    return (
      <div className="w-full h-64 flex flex-col items-center justify-center bg-app-inset border border-app-line rounded-2xl relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.03),transparent)]"></div>
        <IconTarget className="w-12 h-12 text-app-muted mb-3" />
        <p className="text-xs font-mono text-app-muted uppercase tracking-widest">
          Esperando telemetría espacial...
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-app-surface rounded-2xl overflow-hidden border border-app-line shadow-2xl group/hud select-none flex items-center justify-center"
    >
      {/* Background Image Reference */}
      <SmartImage
        ref={imgRef}
        src={imageUrl}
        onLoad={updateOverlayGeometry}
        alt="Spatial Reference"
        // FIX: Changed max-w/max-h to w-full h-full.
        // This forces the IMG element to fill the container, allowing object-contain to center the visual pixels.
        // This matches the math in updateOverlayGeometry which assumes perfect centering.
        className={`w-full h-full object-contain transition-all duration-700 block
                    ${
                      isHUDFilterActive
                        ? 'opacity-60 grayscale contrast-125 sepia-[0.2]'
                        : 'opacity-100 grayscale-0 contrast-100'
                    } 
                    ${activeId ? 'opacity-40 blur-[1px]' : ''}
                `}
      />

      {/* SVG Overlay Layer - Now correctly sized/positioned over the image */}
      <div style={overlayStyle} className="z-10">
        {/* Global Scanlines - Conditional */}
        {isHUDFilterActive && (
          <div className="absolute inset-0 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,255,0,0.02)_50%),linear-gradient(90deg,rgba(255,0,0,0.03),rgba(0,255,0,0.01),rgba(0,0,255,0.03))] bg-[length:100%_3px,3px_100%] pointer-events-none animate-pulse-slow" />
        )}

        {/* Data Objects */}
        {objects.map((obj, idx) => {
          if (!obj.box_2d || obj.box_2d.length < 4) return null;
          const safeId = obj.id || `obj-${idx}`;
          const isHovered = activeId === safeId;
          const color = HUD_COLORS[idx % HUD_COLORS.length];

          // Stored boxes use [ymin, xmin, ymax, xmax], normalized 0-1000.
          const [ymin, xmin, ymax, xmax] = obj.box_2d;
          const top = ymin / 10;
          const left = xmin / 10;
          const width = (xmax - xmin) / 10;
          const height = (ymax - ymin) / 10;

          return (
            <div
              key={safeId}
              className="absolute transition-all duration-300 group/box pointer-events-auto"
              style={{
                top: `${top}%`,
                left: `${left}%`,
                width: `${width}%`,
                height: `${height}%`,
                zIndex: isHovered ? 50 : 20,
              }}
              onMouseEnter={() => setHoveredId(safeId)}
              onMouseLeave={() => setHoveredId(null)}
            >
              {/* Bounding Box Render */}
              <div
                className={`absolute inset-0 border transition-all duration-200 ease-out`}
                style={{
                  borderColor: color,
                  borderWidth: isHovered ? '2px' : '1px',
                  backgroundColor: isHovered ? `${color}20` : 'transparent', // Hex alpha 20
                  boxShadow: isHovered ? `0 0 30px ${color}40, inset 0 0 20px ${color}20` : 'none',
                  opacity: activeId && !isHovered ? 0.3 : 1,
                }}
              >
                {/* Precise Corners */}
                <div
                  className="absolute -top-px -left-px w-2 h-2 border-t-2 border-l-2"
                  style={{ borderColor: color }}
                ></div>
                <div
                  className="absolute -top-px -right-px w-2 h-2 border-t-2 border-r-2"
                  style={{ borderColor: color }}
                ></div>
                <div
                  className="absolute -bottom-px -left-px w-2 h-2 border-b-2 border-l-2"
                  style={{ borderColor: color }}
                ></div>
                <div
                  className="absolute -bottom-px -right-px w-2 h-2 border-b-2 border-r-2"
                  style={{ borderColor: color }}
                ></div>

                {/* Center Crosshair (Only on Hover) */}
                {isHovered && (
                  <>
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 border border-app-line rounded-full"></div>
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-0.5 h-full bg-gradient-to-b from-transparent via-white/50 to-transparent"></div>
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-0.5 bg-gradient-to-r from-transparent via-white/50 to-transparent"></div>
                  </>
                )}
              </div>

              {/* Floating Label */}
              {showLabels && (
                <div
                  className={`
                                        absolute -top-7 left-0 px-2 py-1 backdrop-blur-md border-b-0
                                        flex items-center gap-2 transition-all duration-200 z-30 origin-bottom-left
                                        ${isHovered ? 'scale-105 shadow-xl' : 'scale-100'}
                                    `}
                  style={{
                    backgroundColor: isHovered ? color : `${color}DD`, // Slightly transparent if not hovered
                    borderTopLeftRadius: '6px',
                    borderTopRightRadius: '6px',
                    opacity: activeId && !isHovered ? 0.4 : 1,
                  }}
                >
                  <span
                    className={`text-xs font-black uppercase whitespace-nowrap tracking-tight ${isHovered ? 'text-black' : 'text-black/80'}`}
                  >
                    <span className="opacity-60 mr-1">#{idx + 1}</span>
                    {obj.label}
                  </span>
                </div>
              )}

              {/* Technical Hover Card */}
              {isHovered && obj.technical_specs && (
                <div
                  className="absolute left-[102%] top-0 w-60 bg-app-surface border p-4 rounded-lg shadow-[0_10px_40px_rgba(0,0,0,0.9)] z-50 animate-fade-in-right backdrop-blur-xl"
                  style={{ borderColor: `${color}50` }}
                >
                  <div className="flex items-center gap-2 mb-3 pb-2 border-b border-app-line">
                    <IconTerminal className="w-3.5 h-3.5" style={{ color }} />
                    <span className="text-xs font-black text-app-text uppercase tracking-widest">
                      Datos Forenses
                    </span>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <span className="text-[8px] text-app-muted font-bold uppercase block mb-0.5 tracking-wider">
                        Superficie
                      </span>
                      <span className="text-xs text-app-text font-mono leading-tight block">
                        {obj.technical_specs.material || 'N/A'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[8px] text-app-muted font-bold uppercase block mb-0.5 tracking-wider">
                        Incidencia de Luz
                      </span>
                      <span className="text-xs text-app-text font-mono leading-tight block">
                        {obj.technical_specs.lighting || 'N/A'}
                      </span>
                    </div>
                    {obj.technical_specs.narrative_signal && (
                      <div className="mt-3 pt-2 border-t border-app-line">
                        <span
                          className="text-xs font-mono italic leading-relaxed block"
                          style={{ color: `${color}CC` }}
                        >
                          {`> "${obj.technical_specs.narrative_signal}"`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Controls HUD - Positioned absolute to main container, unaffected by image size */}
      <div className="absolute bottom-6 left-6 z-30 flex gap-2">
        <button
          onClick={() => setShowLabels(!showLabels)}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider border transition-all flex items-center gap-2 backdrop-blur-md ${showLabels ? 'bg-app-text/5 text-app-text border-app-line' : 'bg-app-inset text-app-muted border-app-line'}`}
        >
          <IconLayers className="w-3.5 h-3.5" />
          {showLabels ? 'Labels ON' : 'Labels OFF'}
        </button>
        <button
          onClick={() => setIsHUDFilterActive(!isHUDFilterActive)}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider border transition-all flex items-center gap-2 backdrop-blur-md ${isHUDFilterActive ? 'bg-app-success/20 text-app-success border-app-success/40 shadow-[0_0_15px_rgba(16,185,129,0.2)]' : 'bg-app-inset text-app-muted border-app-line'}`}
        >
          <IconEye className="w-3.5 h-3.5" />
          {isHUDFilterActive ? 'CRT Active' : 'CRT Inactive'}
        </button>
        <div className="px-3 py-1.5 rounded-lg bg-app-inset border border-app-line text-xs font-mono text-app-muted backdrop-blur-md flex items-center shadow-lg">
          OBJ: {objects.length}
        </div>
      </div>
    </div>
  );
};
