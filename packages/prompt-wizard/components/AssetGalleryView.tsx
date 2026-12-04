import { navigateWizard, readWizardNavigation } from '../store/navigation';
import { logger } from '../lib/logger';
import React, { useState, useMemo, useEffect } from 'react';
import { SessionMode } from '../types';
import {
  IconCopy,
  IconDownload,
  IconSparkles,
  IconPhoto,
  IconHeart,
  IconCode,
  IconLoader,
  IconTrash,
  IconArrowRight,
  IconFilm,
  IconSearch,
  IconCrosshair,
} from './Icons';
import { ViewHeader } from './ViewHeader';
import { useAppStore } from '../contexts/AppContext';
import { downloadWithMetadata } from '../services/metadataService';
import { SmartImage } from './ui/SmartImage';

interface GalleryItem {
  id: string;
  resultId: string;
  sessionId: string;
  sessionMode: SessionMode;
  imageUrl?: string;
  prompt: string;
  tags: string[];
  timestamp: number;
  sessionName: string;
  sourceImage?: string;
  isFavorite: boolean;
}

const GROUPS_PER_PAGE = 5;

export const AssetGalleryView: React.FC<{ onViewImage: (url: string) => void }> = ({
  onViewImage,
}) => {
  const { activeWorkspace, addToast, deleteGeneratedImage } = useAppStore();
  const sessions = activeWorkspace?.sessions || [];
  const [filterText, setFilterText] = useState('');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [visibleGroupsCount, setVisibleGroupsCount] = useState(GROUPS_PER_PAGE);
  const [deletingItems, setDeletingItems] = useState<Set<string>>(new Set());

  useEffect(() => {
    setVisibleGroupsCount(GROUPS_PER_PAGE);
  }, [filterText, showFavoritesOnly, sessions]);

  const items: GalleryItem[] = useMemo(() => {
    if (!sessions) return [];
    const galleryItems: GalleryItem[] = [];
    sessions.forEach((session) => {
      if (session.isDeleted) return;

      const sourceImage = session.media?.previewUrl;
      const addItem = (imgUrl: string, res: any, suffix = '') => {
        galleryItems.push({
          id: `${res.id}${suffix}`,
          resultId: res.id,
          sessionId: session.id,
          sessionMode: session.mode,
          imageUrl: imgUrl,
          prompt: res.content || '',
          tags: Array.isArray(res.tags) ? res.tags : [],
          timestamp: res.timestamp || session.timestamp,
          sessionName: session.name,
          sourceImage,
          isFavorite: !!res.isFavorite,
        });
      };
      if (session.mode === SessionMode.ANALYZER || session.mode === SessionMode.VIDEO_ANALYZER) {
        session.results.forEach((result) => {
          if (result.images?.length)
            result.images.forEach((img, idx) => addItem(img, result, `-v${idx}`));
          else if (result.generatedImage) addItem(result.generatedImage, result);
        });
      }
      if (session.mode === SessionMode.EXTRACTOR) {
        if (session.spatialData) {
          session.spatialData.forEach((obj, idx) => {
            if (obj.generatedImage)
              addItem(obj.generatedImage, {
                id: obj.id || `spatial-${idx}`,
                content: obj.label,
                tags: ['Object'],
              });
          });
        }
        if (session.visualAnalysis?.characterDesigns) {
          session.visualAnalysis.characterDesigns.forEach((char, idx) => {
            if (char.generatedImage)
              addItem(char.generatedImage, {
                id: `char-sheet-${idx}`,
                content: char.label,
                tags: ['Character'],
              });
            if (char.generatedPortrait)
              addItem(char.generatedPortrait, {
                id: `char-port-${idx}`,
                content: char.label + ' Portrait',
                tags: ['Portrait'],
              });
          });
        }
        if (session.visualAnalysis?.textures) {
          session.visualAnalysis.textures.forEach((tex, idx) => {
            if (tex.generatedImage)
              addItem(tex.generatedImage, {
                id: `tex-${idx}`,
                content: tex.label,
                tags: ['Texture'],
              });
          });
        }
      }
      if (session.mode === SessionMode.LABORATORY && session.labChat) {
        session.labChat.forEach((msg) => {
          if (msg.role === 'model' && msg.generatedImage)
            addItem(msg.generatedImage, {
              id: msg.id,
              content: msg.generatedPrompt,
              tags: ['Chat'],
            });
        });
      }
    });
    return galleryItems.sort((a, b) => b.timestamp - a.timestamp);
  }, [sessions]);

  const groupedSessions = useMemo(() => {
    let filtered = items;
    if (showFavoritesOnly) filtered = filtered.filter((item) => item.isFavorite);
    if (filterText) {
      const low = filterText.toLowerCase();
      filtered = filtered.filter(
        (i) =>
          i.prompt.toLowerCase().includes(low) ||
          i.sessionName.toLowerCase().includes(low) ||
          i.tags.some((t) => t.toLowerCase().includes(low)),
      );
    }
    const groups: Record<string, { meta: GalleryItem; items: GalleryItem[] }> = {};
    filtered.forEach((item) => {
      if (!groups[item.sessionId]) groups[item.sessionId] = { meta: item, items: [] };
      groups[item.sessionId].items.push(item);
    });
    return Object.values(groups).sort((a, b) => b.meta.timestamp - a.meta.timestamp);
  }, [items, filterText, showFavoritesOnly]);

  const visibleGroups = groupedSessions.slice(0, visibleGroupsCount);

  const handleDownload = async (e: React.MouseEvent, item: GalleryItem) => {
    e.stopPropagation();
    if (!item.imageUrl) return;

    addToast('Preparando descarga...', 'info');
    try {
      await downloadWithMetadata(item.imageUrl, `asset-${item.id}.jpg`, item.prompt);
      addToast('Descarga completada.', 'success');
    } catch {
      addToast('Error al descargar.', 'error');
    }
  };

  const handleDelete = async (e: React.MouseEvent, item: GalleryItem) => {
    e.preventDefault();
    e.stopPropagation();

    if (!item.imageUrl) return;
    if (!confirm('¿Mover este activo a la papelera?')) return;

    const assetId = item.id;
    setDeletingItems((prev) => new Set(prev).add(assetId));

    try {
      await deleteGeneratedImage(item.sessionId, item.resultId, item.imageUrl);
      // Don't remove from deletingItems immediately, wait for re-render to remove item
    } catch (error) {
      logger.error('Delete asset failed:', error);
      setDeletingItems((prev) => {
        const next = new Set(prev);
        next.delete(assetId);
        return next;
      });
      addToast('Error al eliminar imagen.', 'error');
    }
  };

  return (
    <div className="h-full flex flex-col bg-app-base animate-fade-in w-full relative">
      <ViewHeader
        icon={<IconPhoto />}
        title="Archivo de Activos"
        subtitle={
          <>
            <span className="text-app-accent font-bold">{items.length} elementos</span>
            en {Object.keys(groupedSessions).length} sesiones activas
          </>
        }
        colorClass="pink"
        actions={
          <>
            <button
              type="button"
              aria-pressed={showFavoritesOnly}
              onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${showFavoritesOnly ? 'bg-app-danger/10 text-app-danger border-app-danger/50' : 'bg-app-surface border-app-line text-app-muted hover:text-app-text'}`}
            >
              <IconHeart className="w-3.5 h-3.5" filled={showFavoritesOnly} />{' '}
              {showFavoritesOnly ? 'Favoritos ON' : 'Todos'}
            </button>
            <div className="relative min-w-0 flex-1 sm:w-72 sm:flex-none md:w-80">
              <label htmlFor="asset-search" className="sr-only">
                Buscar activos
              </label>
              <input
                id="asset-search"
                type="search"
                placeholder="Buscar activos..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                className="w-full rounded-xl border border-app-line bg-app-surface px-4 py-2.5 pr-10 text-xs text-app-text shadow-inner outline-none transition-colors placeholder:text-app-muted focus:border-brand-500"
              />
              <IconSearch className="w-4 h-4 text-app-muted absolute right-4 top-2.5" />
            </div>
          </>
        }
      />

      <div className="relative z-10 mx-auto w-full max-w-7xl flex-1 overflow-y-auto p-4 pt-0 custom-scrollbar sm:p-8 sm:pt-0">
        {visibleGroups.length === 0 ? (
          <div className="relative flex h-full min-h-80 flex-col items-center justify-center overflow-hidden rounded-2xl text-app-muted">
            <div className="z-10 flex max-w-md flex-col items-center rounded-2xl border border-dashed border-app-line bg-app-inset p-8 text-center backdrop-blur-sm sm:p-12">
              <IconSparkles className="mb-4 h-10 w-10 text-app-muted" />
              <h3 className="text-lg font-bold text-app-text">Todavía no hay activos guardados</h3>
              <p className="mt-2 text-sm leading-6 text-app-muted">
                Las imágenes generadas y marcadas desde tus sesiones aparecerán aquí.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-16">
            {visibleGroups.map((group) => (
              <div key={group.meta.sessionId} className="animate-fade-in-up">
                <div className="flex items-center justify-between mb-8 border-b border-app-line pb-4 sticky top-0 bg-app-base/95 backdrop-blur-xl z-20 pt-4">
                  <div className="flex items-center gap-4">
                    <div className="p-2.5 rounded-xl bg-app-surface border border-app-line text-app-muted">
                      {group.meta.sessionMode === SessionMode.VIDEO_ANALYZER ? (
                        <IconFilm className="w-4 h-4" />
                      ) : group.meta.sessionMode === SessionMode.EXTRACTOR ? (
                        <IconCrosshair className="w-4 h-4" />
                      ) : (
                        <IconCode className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-app-text uppercase tracking-wider">
                        {group.meta.sessionName}
                      </h3>
                      <p className="text-xs text-app-muted font-mono uppercase mt-1">
                        {new Date(group.meta.timestamp).toLocaleDateString()} • {group.items.length}{' '}
                        activos
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      navigateWizard({
                        ...readWizardNavigation(),
                        session: group.meta.sessionId,
                        view: group.meta.sessionMode,
                      });
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-app-surface hover:bg-[var(--wb-accent-fill)] hover:text-[var(--wb-on-fill)] text-app-muted border border-app-line rounded-xl transition-all text-xs font-black uppercase tracking-widest active:scale-95 shadow-lg"
                  >
                    Abrir Sesión <IconArrowRight className="w-3 h-3" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="group relative bg-app-surface border border-app-line rounded-[1.5rem] overflow-hidden shadow-2xl hover:border-brand-500/50 transition-all duration-500 flex flex-col"
                    >
                      <div
                        className="relative aspect-square overflow-hidden cursor-zoom-in bg-app-surface"
                        onClick={() =>
                          !deletingItems.has(item.id) && item.imageUrl && onViewImage(item.imageUrl)
                        }
                      >
                        {item.imageUrl ? (
                          <>
                            <SmartImage
                              src={item.imageUrl}
                              className={`w-full h-full object-cover transition-all duration-700 ${deletingItems.has(item.id) ? 'opacity-20 grayscale scale-95' : 'group-hover:scale-110'}`}
                              alt={`${item.tags[0] || 'Activo'} de ${item.sessionName}`}
                            />

                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3 pointer-events-auto z-50">
                              {deletingItems.has(item.id) ? (
                                <div className="flex flex-col items-center gap-2">
                                  <IconLoader className="w-6 h-6 text-app-text animate-spin" />
                                  <span className="text-[8px] font-black text-app-text uppercase tracking-widest">
                                    Eliminando
                                  </span>
                                </div>
                              ) : (
                                <>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void navigator.clipboard.writeText(item.prompt);
                                      addToast('Prompt copiado.', 'success');
                                    }}
                                    className="p-3 bg-app-text/5 backdrop-blur-md rounded-xl text-app-text hover:bg-brand-500 transition-all shadow-lg border border-app-line"
                                    title="Copiar Prompt"
                                  >
                                    <IconCopy className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={(e) => handleDownload(e, item)}
                                    className="p-3 bg-app-text/5 backdrop-blur-xl rounded-xl text-app-text hover:bg-brand-500 transition-all shadow-lg border border-app-line"
                                    title="Descargar con Metadata"
                                  >
                                    <IconDownload className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={(e) => handleDelete(e, item)}
                                    className="p-3 bg-app-text/5 backdrop-blur-xl rounded-xl text-app-text hover:bg-red-500 transition-all shadow-lg border border-app-line"
                                    title="Mover a Papelera"
                                  >
                                    <IconTrash className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        ) : (
                          <div className="w-full h-full flex items-center justify-center opacity-10">
                            <IconPhoto className="w-12 h-12" />
                          </div>
                        )}
                      </div>
                      <div className="p-5 bg-app-surface flex-1 flex flex-col relative">
                        <p className="text-xs text-app-muted font-mono line-clamp-3 leading-relaxed italic opacity-70 group-hover:opacity-100 transition-opacity">
                          "{item.prompt}"
                        </p>
                        <div className="mt-auto pt-3 flex gap-2">
                          {item.tags.slice(0, 3).map((tag, i) => (
                            <span
                              key={i}
                              className="text-[8px] bg-app-surface px-1.5 py-0.5 rounded text-app-muted uppercase tracking-tight"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div className="h-20" />
          </div>
        )}
      </div>
    </div>
  );
};
