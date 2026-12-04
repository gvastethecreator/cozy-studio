import React, { useState, useRef, useEffect } from 'react';
import {
  IconDownload,
  IconX,
  IconMaximize,
  IconMinimize,
  IconRotateCcw,
  IconLayers,
  IconPhoto,
} from './Icons';
import { downloadWithMetadata } from '../services/metadataService';
import { CompareSlider } from './CompareSlider';
import { motion } from 'motion/react';
import { SmartImage } from './ui/SmartImage';

interface ImageModalProps {
  imageUrl: string;
  compareUrl?: string; // If present, enables comparison mode
  sourceId?: string;
  onClose: () => void;
  title?: string;
  prompt?: string;
}

export const ImageModal: React.FC<ImageModalProps> = ({
  imageUrl,
  compareUrl,
  sourceId: _sourceId,
  onClose,
  title,
  prompt,
}) => {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isCompareMode, setIsCompareMode] = useState(!!compareUrl);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const resetTransform = () => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  };

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const filename = `wizard-${Date.now()}.jpg`;

    try {
      if (prompt) {
        await downloadWithMetadata(imageUrl, filename, prompt);
      } else {
        // Simple download fallback for images without prompt metadata
        const response = await fetch(imageUrl);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch {
      // Fallback to direct link if fetch fails
      const a = document.createElement('a');
      a.href = imageUrl;
      a.download = filename;
      a.target = '_blank';
      a.click();
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (isCompareMode) return;
    e.stopPropagation();
    const delta = -e.deltaY * 0.002;
    const newScale = Math.min(Math.max(0.5, scale + delta), 5);
    setScale(newScale);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (isCompareMode) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - position.x, y: e.clientY - position.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging && !isCompareMode) {
      e.preventDefault();
      setPosition({ x: e.clientX - dragStartRef.current.x, y: e.clientY - dragStartRef.current.y });
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/98 backdrop-blur-3xl overflow-hidden"
      onClick={onClose}
      onWheel={handleWheel}
    >
      {/* Toolbar Superior */}
      <div
        className="absolute top-6 left-1/2 -translate-x-1/2 flex items-center gap-3 z-[10000] bg-zinc-900/80 backdrop-blur-xl p-2 rounded-2xl border border-white/5 shadow-[0_20px_50px_rgba(0,0,0,0.5)]"
        onClick={(e) => e.stopPropagation()}
      >
        {compareUrl && (
          <>
            <button
              onClick={() => {
                setIsCompareMode(!isCompareMode);
                resetTransform();
              }}
              className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-[0.2em] transition-all flex items-center gap-2.5 ${isCompareMode ? 'bg-brand-600 text-white shadow-lg' : 'text-zinc-500 hover:text-white'}`}
            >
              <IconLayers className="w-4 h-4" />{' '}
              {isCompareMode ? 'COMPARACIÓN ON' : 'COMPARACIÓN OFF'}
            </button>
            <div className="w-px h-5 bg-white/10 mx-1"></div>
          </>
        )}

        {!isCompareMode && (
          <>
            <button
              onClick={() => setScale((prev) => Math.max(prev - 0.5, 0.5))}
              className="p-2.5 hover:bg-white/10 rounded-xl text-zinc-400 hover:text-white transition-colors"
            >
              <IconMinimize className="w-5 h-5" />
            </button>
            <span className="text-[10px] font-black font-mono text-zinc-500 w-16 text-center">
              {Math.round(scale * 100)}%
            </span>
            <button
              onClick={() => setScale((prev) => Math.min(prev + 0.5, 5))}
              className="p-2.5 hover:bg-white/10 rounded-xl text-zinc-400 hover:text-white transition-colors"
            >
              <IconMaximize className="w-5 h-5" />
            </button>
            <div className="w-px h-5 bg-white/10 mx-1"></div>
            <button
              onClick={resetTransform}
              className="p-2.5 hover:bg-white/10 rounded-xl text-zinc-400 hover:text-white transition-colors"
            >
              <IconRotateCcw className="w-5 h-5" />
            </button>
          </>
        )}
      </div>

      <div
        className="absolute top-6 right-6 flex items-center gap-3 z-[10000]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={handleDownload}
          className="p-4 bg-zinc-900/80 hover:bg-zinc-800 text-white rounded-2xl border border-white/10 backdrop-blur-md transition-all hover:scale-110 shadow-xl"
          title="Descargar"
        >
          <IconDownload className="w-6 h-6" />
        </button>
        <button
          onClick={onClose}
          className="p-4 bg-zinc-900/80 hover:bg-red-900/50 text-white rounded-2xl border border-white/10 backdrop-blur-md transition-all hover:scale-110 shadow-xl group"
        >
          <IconX className="w-6 h-6 group-hover:rotate-90 transition-transform" />
        </button>
      </div>

      {/* Visualizer Area */}
      <div
        ref={containerRef}
        className={`w-full h-full flex items-center justify-center overflow-hidden ${!isCompareMode ? 'cursor-move' : 'cursor-default'}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={(e) => e.stopPropagation()}
      >
        {isCompareMode && compareUrl ? (
          <div className="w-[94vw] h-[85vh] rounded-3xl overflow-hidden border-none shadow-[0_50px_100px_rgba(0,0,0,0.8)] relative">
            <CompareSlider beforeImage={compareUrl} afterImage={imageUrl} />
          </div>
        ) : (
          <motion.div
            style={{ scale, x: position.x, y: position.y }}
            transition={{ type: 'spring', stiffness: 400, damping: 35 }}
          >
            <SmartImage
              src={imageUrl}
              alt="Full Screen"
              draggable={false}
              className="max-w-[94vw] max-h-[90vh] object-contain shadow-[0_50px_100px_rgba(0,0,0,0.8)] rounded-lg"
              onDoubleClick={resetTransform}
            />
          </motion.div>
        )}
      </div>

      {title && (
        <div className="absolute bottom-10 left-10 z-[10000] max-w-2xl pointer-events-none animate-slide-up-fade">
          <div className="bg-zinc-900/60 backdrop-blur-xl p-6 rounded-3xl border border-white/5 shadow-2xl">
            <h3 className="text-sm font-black text-white uppercase tracking-[0.2em] mb-3 flex items-center gap-3">
              {isCompareMode ? (
                <IconLayers className="w-5 h-5 text-brand-400" />
              ) : (
                <IconPhoto className="w-5 h-5 text-brand-400" />
              )}
              {title}
            </h3>
            {prompt && (
              <p className="text-[11px] text-zinc-400 font-mono line-clamp-3 leading-relaxed italic opacity-80 group-hover:opacity-100 transition-opacity">
                "{prompt}"
              </p>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
};
