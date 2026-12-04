import React, { useState, useMemo, useEffect, useRef } from 'react';
import { PromptResult, UploadedMedia, AspectRatio, ImageSize } from '../types';
import {
  IconCopy,
  IconCheck,
  IconDownload,
  IconHeart,
  IconTrash,
  IconEdit,
  IconLayers,
  IconTerminal,
  IconMaximize,
  IconSliders,
  IconCode,
  IconChevronLeft,
  IconChevronRight,
} from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ExplainTracePanel } from './ExplainTracePanel';
import { CompareSlider } from './CompareSlider';
import { downloadWithMetadata } from '../services/metadataService';
import { useAppStore } from '../contexts/AppContext';
import { Button } from './ui/Button';
import { Select } from './ui/Form';
import { Badge } from './ui/Badge';
import { SmartImage } from './ui/SmartImage';
import { CozyStudioPanel } from './CozyStudioPanel';
import { useWorkspaceStore } from '../store/workspaceStore';

interface ImageGeneratorCardProps {
  prompt: PromptResult;
  originalMedia?: UploadedMedia | null;
  onToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  onViewImage?: (imageUrl: string, options?: { compareUrl?: string }) => void;
  onUpdate?: (
    id: string,
    newContent: string,
    target: 't2i' | 'i2i',
    expectedContent: string,
  ) => void | Promise<void>;
  onDelete?: (id: string) => void;
  onToggleSelect?: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  layout?: 'vertical' | 'horizontal';
}

const FULL_ASPECT_RATIOS = [
  { label: '1:1 (Square)', value: '1:1' },
  { label: '16:9 (Wide)', value: '16:9' },
  { label: '9:16 (Story)', value: '9:16' },
  { label: '4:3 (Photo)', value: '4:3' },
  { label: '3:4 (Portrait)', value: '3:4' },
  { label: '3:2 (35mm)', value: '3:2' },
  { label: '2:3 (Poster)', value: '2:3' },
  { label: '21:9 (Cinema)', value: '21:9' },
  { label: '5:4 (Monitor)', value: '5:4' },
  { label: '4:5 (Insta)', value: '4:5' },
];

const formatLabel = (text: string) => {
  return text
    .replace(/_/g, ' ')
    .replace(/\(.*\)/, '')
    .trim();
};

const ImageGeneratorCardComponent: React.FC<ImageGeneratorCardProps> = ({
  prompt,
  originalMedia,
  onToast,
  onViewImage,
  onUpdate,
  onDelete,
  onToggleSelect,
  onToggleFavorite,
  layout = 'vertical',
}) => {
  const { deleteGeneratedImage, currentSessionId } = useAppStore();

  // --- HISTORY & CAROUSEL LOGIC ---
  const history = useMemo(() => {
    const imgs = prompt.images || [];
    const set = new Set(imgs);
    if (prompt.generatedImage) set.add(prompt.generatedImage);
    return Array.from(set).filter(Boolean);
  }, [prompt.images, prompt.generatedImage]);

  const [currentImageIndex, setCurrentImageIndex] = useState(0);

  // Set index to latest when history changes, but only if we weren't navigating
  useEffect(() => {
    if (history.length > 0) {
      setCurrentImageIndex(history.length - 1);
    }
  }, [history.length]);

  const safeIndex = Math.min(currentImageIndex, Math.max(0, history.length - 1));
  const currentImage = history.length > 0 ? history[safeIndex] : null;

  const handleNextImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentImageIndex((prev) => (prev + 1) % history.length);
  };

  const handlePrevImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentImageIndex((prev) => (prev - 1 + history.length) % history.length);
  };

  const [isDeletingAsset, setIsDeletingAsset] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(originalMedia?.aspectRatio || '1:1');
  const [imageSize, setImageSize] = useState<ImageSize>('1K');
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [activeTab, setActiveTab] = useState<'t2i' | 'i2i'>('t2i');

  // Initialize contents with fallback to main content if specific one is missing
  const [editableContentT2I, setEditableContentT2I] = useState(
    prompt.contentT2I || prompt.content || '',
  );
  const [editableContentI2I, setEditableContentI2I] = useState(
    prompt.contentI2I || prompt.content || '',
  );

  const currentEditableContent = activeTab === 't2i' ? editableContentT2I : editableContentI2I;
  const setContent = activeTab === 't2i' ? setEditableContentT2I : setEditableContentI2I;
  const editBaseline = useRef('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  useEffect(() => {
    if (isEditing) return;
    setEditableContentT2I(prompt.contentT2I || prompt.content || '');
    setEditableContentI2I(prompt.contentI2I || prompt.content || '');
  }, [prompt.content, prompt.contentT2I, prompt.contentI2I, isEditing]);
  const beginEdit = () => {
    editBaseline.current =
      activeTab === 't2i'
        ? prompt.contentT2I || prompt.content || ''
        : prompt.contentI2I || prompt.content || '';
    setContent(editBaseline.current);
    setEditError('');
    setIsEditing(true);
  };
  const saveEdit = async () => {
    setSavingEdit(true);
    setEditError('');
    try {
      await onUpdate?.(prompt.id, currentEditableContent, activeTab, editBaseline.current);
      setIsEditing(false);
    } catch (error) {
      setEditError(
        error instanceof Error ? error.message : 'No se pudo guardar. Tu texto sigue en el editor.',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const [showTrace, setShowTrace] = useState(false);
  const [isCompareMode, setIsCompareMode] = useState(false);

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentImage) return;

    onToast?.('Preparando descarga...', 'info');
    try {
      await downloadWithMetadata(
        currentImage,
        `wizard-gen-${prompt.id}-${safeIndex}.jpg`,
        currentEditableContent,
      );
      onToast?.('Imagen guardada.', 'success');
    } catch {
      onToast?.('Error al descargar.', 'error');
    }
  };

  const handleDeleteAsset = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentImage || !currentSessionId) return;
    if (!confirm('¿Eliminar esta variante permanentemente?')) return;

    setIsDeletingAsset(true);
    try {
      await deleteGeneratedImage(currentSessionId, prompt.id, currentImage);
    } catch {
      onToast?.('Error al eliminar.', 'error');
    } finally {
      setIsDeletingAsset(false);
    }
  };

  const handleDeleteCard = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('¿Eliminar todo el grupo de prompts y sus imágenes?')) {
      onDelete?.(prompt.id);
    }
  };

  const isHorizontal = layout === 'horizontal' && Boolean(currentImage);

  return (
    <div
      className={`flex min-w-0 bg-app-surface backdrop-blur-sm border border-app-line rounded-[1.5rem] overflow-hidden shadow-2xl w-full group/card transition-all hover:border-app-line ${isHorizontal ? 'flex-col xl:flex-row' : 'flex-col'}`}
    >
      {/* --- VISUALIZER AREA --- */}
      {currentImage && (
        <div
          className={`relative bg-app-inset shrink-0 flex flex-col justify-center overflow-hidden border-r border-app-line ${isHorizontal ? 'w-full aspect-square xl:w-2/5 xl:max-w-[400px] xl:aspect-auto' : 'w-full aspect-square'}`}
        >
          <div className="absolute top-4 left-4 z-20 flex gap-2">
            {history.length > 1 && (
              <div className="px-2.5 py-1 bg-black/60 backdrop-blur-md border border-white/10 rounded-lg text-xs font-black text-white flex items-center shadow-lg">
                <span className="text-app-muted mr-1">VAR</span> {safeIndex + 1}/{history.length}
              </div>
            )}
          </div>

          <div className="absolute top-4 right-4 z-20 opacity-0 group-hover/card:opacity-100 transition-opacity flex gap-2">
            {originalMedia && currentImage && (
              <button
                onClick={() => setIsCompareMode(!isCompareMode)}
                className={`p-2 rounded-lg backdrop-blur-md border transition-all ${isCompareMode ? 'bg-[var(--wb-accent-fill)] text-[var(--wb-on-fill)] border-brand-500' : 'bg-black/60 text-zinc-400 border-white/10 hover:text-[var(--wb-on-fill)]'}`}
                title="Comparar con Original"
              >
                <IconLayers className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="w-full h-full relative group/media">
            {isCompareMode && originalMedia ? (
              <CompareSlider
                beforeImage={originalMedia.previewUrl}
                afterImage={currentImage}
                className="w-full h-full"
              />
            ) : (
              <SmartImage
                src={currentImage}
                className="w-full h-full object-contain"
                onClick={() =>
                  onViewImage?.(currentImage, { compareUrl: originalMedia?.previewUrl })
                }
                alt="Resultado"
              />
            )}

            {!isCompareMode && history.length > 1 && (
              <>
                <button
                  onClick={handlePrevImage}
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-2 bg-black/40 hover:bg-black/80 text-white rounded-full opacity-0 group-hover/media:opacity-100 transition-all z-20 backdrop-blur-sm"
                >
                  <IconChevronLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={handleNextImage}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-black/40 hover:bg-black/80 text-white rounded-full opacity-0 group-hover/media:opacity-100 transition-all z-20 backdrop-blur-sm"
                >
                  <IconChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            <div
              className={`absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 p-1.5 bg-app-inset backdrop-blur-md rounded-2xl border border-app-line transition-all duration-300 z-20 ${isCompareMode ? 'opacity-0 pointer-events-none' : 'opacity-0 translate-y-4 group-hover/media:opacity-100 group-hover/media:translate-y-0'}`}
            >
              <button
                onClick={handleDownload}
                className="p-2.5 hover:bg-app-text/5 rounded-xl text-app-text transition-colors"
                title="Descargar"
              >
                <IconDownload className="w-4 h-4" />
              </button>
              <button
                onClick={() =>
                  onViewImage?.(currentImage, { compareUrl: originalMedia?.previewUrl })
                }
                className="p-2.5 hover:bg-app-text/5 rounded-xl text-app-text transition-colors"
                title="Pantalla Completa"
              >
                <IconMaximize className="w-4 h-4" />
              </button>
              <div className="w-px h-4 bg-app-text/5"></div>
              <button
                onClick={handleDeleteAsset}
                disabled={isDeletingAsset}
                className="p-2.5 hover:bg-app-danger/20 text-app-text hover:text-app-danger rounded-xl transition-colors"
                title="Eliminar Variante"
              >
                <IconTrash className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- CONTENT AREA --- */}
      <div className="flex-1 flex flex-col min-w-0 relative">
        <div className="px-6 py-4 border-b border-app-line flex flex-wrap gap-2 items-center bg-app-surface">
          <button
            type="button"
            aria-label="Seleccionar prompt"
            aria-pressed={Boolean(prompt.isSelected)}
            onClick={() => onToggleSelect?.(prompt.id)}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border ${prompt.isSelected ? 'border-brand-400 bg-brand-500/20 text-app-accent' : 'border-app-line text-app-muted'}`}
          >
            {prompt.isSelected ? (
              <IconCheck className="h-4 w-4" />
            ) : (
              <span className="h-3 w-3 rounded-sm border border-current" />
            )}
          </button>
          {prompt.origin?.format && (
            <Badge
              label={prompt.origin.format}
              variant="indigo"
              icon={<IconCode className="w-3 h-3" />}
            />
          )}
          {prompt.origin?.preset && (
            <Badge
              label={formatLabel(prompt.origin.preset)}
              variant="zinc"
              icon={<IconSliders className="w-3 h-3" />}
            />
          )}
          <div className="flex-1"></div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Eliminar prompt"
              onClick={handleDeleteCard}
              className="p-2 text-app-muted hover:text-app-danger"
            >
              <IconTrash className="h-4 w-4" />
            </button>
            <button
              onClick={() => setShowTrace(!showTrace)}
              className={`p-1.5 rounded-lg transition-all ${showTrace ? 'text-app-accent bg-brand-500/10' : 'text-app-muted hover:text-app-text'}`}
              title="Ver Traza"
            >
              <IconTerminal className="w-4 h-4" />
            </button>
            <button
              onClick={() => onToggleFavorite?.(prompt.id)}
              className={`p-1.5 rounded-lg transition-all ${prompt.isFavorite ? 'text-pink-500 bg-pink-500/10' : 'text-app-muted hover:text-pink-400'}`}
              title="Favorito"
            >
              <IconHeart className="w-4 h-4" filled={prompt.isFavorite} />
            </button>
          </div>
        </div>

        <div className="flex-1 flex flex-col relative group/editor">
          <div className="flex justify-end gap-1 border-b border-app-line p-2">
            <button
              disabled={isEditing}
              onClick={() => setActiveTab('t2i')}
              className={`px-3 py-1 text-[8px] font-black uppercase transition-all rounded-md ${activeTab === 't2i' ? 'bg-app-surface text-app-text' : 'text-app-muted hover:text-app-text'}`}
            >
              Txt
            </button>
            <button
              disabled={isEditing}
              onClick={() => setActiveTab('i2i')}
              className={`px-3 py-1 text-[8px] font-black uppercase transition-all rounded-md ${activeTab === 'i2i' ? 'bg-app-surface text-app-text' : 'text-app-muted hover:text-app-text'}`}
            >
              Img
            </button>
          </div>

          <div
            className={`flex-1 p-6 min-h-[140px] transition-all relative ${isEditing ? 'bg-app-inset shadow-inner' : ''}`}
          >
            {isEditing ? (
              <textarea
                value={currentEditableContent}
                onChange={(e) => setContent(e.target.value)}
                className="w-full min-h-40 h-48 text-sm text-app-text bg-transparent outline-none resize-y leading-relaxed custom-scrollbar"
                autoFocus
                spellCheck={false}
                aria-label="Texto del prompt"
                disabled={savingEdit}
              />
            ) : (
              <div
                className="cursor-text"
                role="button"
                tabIndex={0}
                aria-label="Editar prompt de imagen"
                onClick={beginEdit}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    beginEdit();
                  }
                }}
              >
                <MarkdownRenderer
                  content={currentEditableContent}
                  className="text-sm leading-relaxed text-app-text"
                />
              </div>
            )}

            {editError && (
              <p role="alert" className="mt-3 text-sm text-app-warning">
                {editError} Tu borrador sigue aquí; puedes copiarlo antes de cancelar.
              </p>
            )}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              {isEditing ? (
                <>
                  <Button size="sm" onClick={() => void saveEdit()} isLoading={savingEdit}>
                    Guardar prompt
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={savingEdit}
                    onClick={() => {
                      setIsEditing(false);
                      setEditError('');
                    }}
                  >
                    Cancelar edición
                  </Button>
                </>
              ) : (
                <button
                  aria-label="Editar texto del prompt"
                  onClick={beginEdit}
                  className="p-2 text-app-muted hover:text-app-text"
                >
                  <IconEdit className="h-4 w-4" />
                </button>
              )}
              <button
                aria-label="Copiar prompt"
                onClick={() => {
                  void navigator.clipboard.writeText(currentEditableContent);
                  setCopyFeedback(true);
                  setTimeout(() => setCopyFeedback(false), 2000);
                }}
                className="p-2 bg-app-surface border border-app-line rounded-lg text-app-muted hover:text-app-accent transition-colors"
              >
                {copyFeedback ? (
                  <IconCheck className="w-3.5 h-3.5 text-app-success" />
                ) : (
                  <IconCopy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {showTrace && prompt.trace && (
            <div className="absolute inset-0 bg-app-surface z-40 overflow-y-auto custom-scrollbar animate-fade-in p-2">
              <ExplainTracePanel trace={prompt.trace} onClose={() => setShowTrace(false)} />
            </div>
          )}
        </div>

        <div className="p-4 bg-app-surface border-t border-app-line space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Proporción"
              aria-label="Proporción en Cozy Studio"
              value={aspectRatio}
              onChange={(event) => setAspectRatio(event.target.value as AspectRatio)}
              options={FULL_ASPECT_RATIOS}
              className="min-h-11 !bg-app-inset !text-xs"
            />
            <Select
              label="Tamaño"
              aria-label="Tamaño en Cozy Studio"
              value={imageSize}
              onChange={(event) => setImageSize(event.target.value as ImageSize)}
              options={[
                { label: '1K', value: '1K' },
                { label: '2K', value: '2K' },
                { label: '4K', value: '4K' },
              ]}
              className="min-h-11 !bg-app-inset !text-xs"
            />
          </div>
          <CozyStudioPanel
            referenceImage={originalMedia}
            promptId={prompt.id}
            prompt={currentEditableContent}
            analysisId={currentSessionId}
            aspectRatio={aspectRatio}
            imageSize={imageSize}
            link={prompt.cozyGenerations?.at(-1)}
            disabled={isEditing}
            onLinkChange={async (link) => {
              const originalSessionId = link.analysisId;
              if (!originalSessionId)
                throw new Error('No hay una sesión para guardar la generación.');
              await useWorkspaceStore.getState().updateSessionById(originalSessionId, (session) => {
                if (!session.results.some((result) => result.id === prompt.id))
                  throw new Error('La prompt original ya no existe.');
                return {
                  ...session,
                  updatedAt: Date.now(),
                  results: session.results.map((result) => {
                    if (result.id !== prompt.id) return result;
                    const previous = result.cozyGenerations ?? [];
                    const exists = previous.some((item) => item.requestId === link.requestId);
                    return {
                      ...result,
                      cozyGenerations: exists
                        ? previous.map((item) => (item.requestId === link.requestId ? link : item))
                        : [...previous, link],
                    };
                  }),
                };
              });
            }}
          />
        </div>
      </div>
    </div>
  );
};

export const ImageGeneratorCard = React.memo(ImageGeneratorCardComponent);
