import React, { useState } from 'react';
import { VisualAnalysis } from '../types';
import {
  IconCrosshair,
  IconLayers,
  IconCheck,
  IconCopy,
  IconBox,
  IconGrid,
  IconList,
  IconEdit,
  IconSparkles,
  IconMaximize,
  IconUser,
  IconBrush,
  IconCamera,
  IconTrash,
  IconNetwork,
  IconPalette,
  IconCode,
} from './Icons';
import { SpatialHUD } from './SpatialHUD';
import { ViewHeader } from './ViewHeader';
import { useAppStore } from '../contexts/AppContext';
import { ImageModal } from './ImageModal';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SmartImage } from './ui/SmartImage';
import { MediaUploader } from './MediaUploader';

interface ExtractorCardProps {
  title: string;
  description: string;
  prompt: string;
  onToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  type: 'object' | 'texture' | 'character-sheet' | 'portrait' | 'style' | 'environment';
  badge?: string;
  layout: 'grid' | 'list';
  initialResult?: string;
  onPromptUpdate?: (newPrompt: string) => Promise<void> | void;
  onDeleteResult?: () => Promise<void> | void;
  jsonContent?: any; // For structured assets
}

const ExtractorCard: React.FC<ExtractorCardProps> = ({
  title,
  description,
  prompt,
  onToast,
  type,
  badge,
  layout,
  initialResult,
  onPromptUpdate,
  onDeleteResult,
  jsonContent,
}) => {
  const [resultUrl, setResultUrl] = useState<string | null>(initialResult || null);
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editablePrompt, setEditablePrompt] = useState(prompt);
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showJson, setShowJson] = useState(false);

  React.useEffect(() => {
    setResultUrl(initialResult || null);
  }, [initialResult]);

  const handleDelete = async () => {
    if (!resultUrl) return;
    if (!confirm('¿Borrar?')) return;
    setIsDeleting(true);
    try {
      if (onDeleteResult) await onDeleteResult();
      setResultUrl(null);
    } catch {
      onToast('Error.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCopy = (text: string) => {
    void navigator.clipboard.writeText(text);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
    onToast('Copiado al portapapeles', 'success');
  };

  const getIcon = () => {
    switch (type) {
      case 'texture':
        return <IconBrush className="w-10 h-10" />;
      case 'character-sheet':
        return <IconUser className="w-10 h-10" />;
      case 'portrait':
        return <IconCamera className="w-10 h-10" />;
      case 'style':
        return <IconSparkles className="w-10 h-10" />;
      case 'environment':
        return <IconNetwork className="w-10 h-10" />;
      default:
        return <IconBox className="w-10 h-10" />;
    }
  };

  const isHorizontal = layout === 'list';

  return (
    <div
      className={`group/card relative flex rounded-lg overflow-hidden bg-app-surface shadow-lg w-full border border-app-line ${isHorizontal ? 'flex-row' : 'flex-col'}`}
    >
      <div
        className={`relative bg-app-inset group/media overflow-hidden shrink-0 ${isHorizontal ? 'w-[300px]' : 'w-full aspect-square'}`}
      >
        {resultUrl ? (
          <div className="h-full w-full relative">
            <SmartImage
              src={resultUrl}
              className={`w-full h-full object-cover cursor-zoom-in transition-opacity ${isDeleting ? 'opacity-50 grayscale' : 'opacity-100'}`}
              onClick={() => !isDeleting && setShowModal(true)}
              alt={title}
            />
            <div className="absolute inset-0 bg-app-inset opacity-0 group-hover/media:opacity-100 transition-opacity flex items-center justify-center gap-2 pointer-events-auto z-30">
              <button
                onClick={() => setShowModal(true)}
                className="p-2.5 bg-app-surface backdrop-blur-md rounded-lg text-app-text hover:bg-brand-600 shadow-lg transition-all active:scale-95"
              >
                <IconMaximize className="w-5 h-5" />
              </button>
              {onDeleteResult && (
                <button
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="p-2.5 bg-app-surface backdrop-blur-md rounded-lg text-app-text hover:bg-red-500 shadow-lg transition-all active:scale-95"
                >
                  <IconTrash className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center text-app-muted bg-app-surface">
            {getIcon()}
            <span className="text-xs font-black uppercase tracking-widest mt-3 opacity-30">
              Sin imagen
            </span>
          </div>
        )}
        <div className="absolute top-3 left-3 z-40 px-2 py-0.5 bg-app-inset backdrop-blur-md rounded-md text-[8px] font-black text-app-text uppercase tracking-widest border border-app-line">
          {badge || type}
        </div>
      </div>

      <div className="flex-1 flex flex-col p-5 min-w-0 bg-app-surface">
        <div className="flex justify-between items-start mb-3 gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-black text-app-muted uppercase truncate">{title}</h3>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-app-muted">
              {description}
            </p>
            {type === 'style' && (
              <p className="mt-1 font-mono text-xs text-app-accent">Estilo reutilizable</p>
            )}
          </div>
          <div className="flex items-center gap-1">
            {jsonContent && (
              <button
                onClick={() => setShowJson(!showJson)}
                className={`p-1.5 rounded-lg transition-all ${showJson ? 'text-app-accent bg-brand-900/10' : 'text-app-muted hover:text-app-accent hover:bg-app-text/5'}`}
                title="Ver JSON"
              >
                <IconCode className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={() => setIsEditing(!isEditing)}
              className={`p-1.5 rounded-lg transition-all ${isEditing ? 'text-app-accent bg-brand-900/10' : 'text-app-muted hover:text-app-accent hover:bg-app-text/5'}`}
              title="Editar Prompt"
            >
              <IconEdit className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() =>
                handleCopy(showJson ? JSON.stringify(jsonContent, null, 2) : editablePrompt)
              }
              className="p-1.5 rounded-lg text-app-muted hover:text-app-accent hover:bg-app-text/5"
              title="Copiar"
            >
              {copyFeedback ? (
                <IconCheck className="w-3.5 h-3.5 text-app-accent" />
              ) : (
                <IconCopy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        <div
          className={`relative bg-app-inset rounded-lg overflow-hidden flex flex-col mb-4 flex-1 border transition-all ${isEditing ? 'border-brand-500/20 bg-app-inset' : 'border-app-line hover:border-app-line'}`}
        >
          {showJson && jsonContent ? (
            <div className="p-0 h-40 overflow-y-auto custom-scrollbar bg-app-inset">
              <MarkdownRenderer
                className="!bg-transparent !p-3 text-xs"
                content={`\`\`\`json\n${JSON.stringify(jsonContent, null, 2)}\n\`\`\``}
              />
            </div>
          ) : isEditing ? (
            <textarea
              value={editablePrompt}
              onChange={(e) => setEditablePrompt(e.target.value)}
              className="w-full flex-1 min-h-[80px] bg-transparent p-3 text-xs font-mono text-app-text outline-none resize-none leading-relaxed"
              autoFocus
              onBlur={() => {
                setIsEditing(false);
                if (editablePrompt !== prompt && onPromptUpdate)
                  void onPromptUpdate(editablePrompt);
              }}
            />
          ) : (
            <div
              className="p-3 flex-1 overflow-y-auto custom-scrollbar"
              onClick={() => setIsEditing(true)}
            >
              {type === 'style' && jsonContent?.replication_properties ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {jsonContent.replication_properties
                      .slice(0, 10)
                      .map((prop: string, i: number) => (
                        <div
                          key={i}
                          className="text-xs font-mono text-app-muted bg-app-surface px-2 py-1 rounded border border-app-line truncate"
                        >
                          • {prop}
                        </div>
                      ))}
                  </div>
                  <p className="text-xs text-app-muted mt-2 italic border-t border-app-line pt-2">
                    "{jsonContent.magic_prompt_suffix}"
                  </p>
                </div>
              ) : (
                <p className="text-xs font-mono text-app-muted leading-relaxed italic">
                  "{editablePrompt}"
                </p>
              )}
            </div>
          )}
        </div>

        <p className="rounded-lg bg-app-surface p-3 text-xs leading-relaxed text-app-muted">
          Las imágenes ya extraídas siguen aquí. Las generaciones nuevas salen de Cozy Studio, en
          los prompts de imagen.
        </p>
      </div>
      {showModal && resultUrl && (
        <ImageModal imageUrl={resultUrl} title={title} onClose={() => setShowModal(false)} />
      )}
    </div>
  );
};

export const AssetExtractionView: React.FC = () => {
  const { currentSession, updateSession, addToast, deleteGeneratedImage, handleMediaUpload } =
    useAppStore();
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('list');
  const hoveredObjectId = null;

  if (!currentSession) return null;

  const uploadedMedia = currentSession.media;
  const objects = currentSession.spatialData || [];
  const analysis = currentSession.visualAnalysis as VisualAnalysis;

  if (!uploadedMedia) {
    return (
      <div className="relative flex h-full flex-1 flex-col overflow-hidden bg-app-surface animate-fade-in">
        <div className="relative z-10 flex flex-1 flex-col items-center justify-center p-4 sm:p-8 md:p-12">
          <div className="flex min-h-[30rem] w-full max-w-4xl flex-col sm:min-h-[34rem]">
            <div className="mb-5 flex items-center gap-4 sm:mb-8">
              <div className="rounded-xl border border-app-success/15 bg-app-success/10 p-3 text-app-success shadow-xl">
                <IconCrosshair className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-xl font-bold tracking-tight text-app-text sm:text-2xl">
                  Extraer activos de una referencia
                </h2>
                <p className="mt-1 text-sm text-app-muted">
                  Carga una imagen para separar personajes, objetos, texturas y entorno.
                </p>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <MediaUploader
                onUpload={handleMediaUpload}
                currentMedia={null}
                variant="fill"
                showPreview={false}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const performDelete = async (url: string) => {
    if (!currentSession) return;
    await deleteGeneratedImage(currentSession.id, 'extractor', url);
  };

  return (
    <div className="flex-1 flex flex-col animate-fade-in pb-40 w-full">
      <ViewHeader
        icon={<IconCrosshair />}
        title="Extracción"
        subtitle={
          <>
            <span className="w-2 h-2 rounded-full bg-brand-500 animate-pulse"></span>
            Desglose de Escena
          </>
        }
        colorClass="brand"
        actions={
          <div className="flex gap-4">
            <div className="flex items-center gap-1 p-1 bg-app-surface rounded-lg shadow-inner">
              <button
                onClick={() => setLayoutMode('grid')}
                className={`p-2 rounded-md transition-all ${layoutMode === 'grid' ? 'bg-app-surface text-app-text shadow-lg' : 'text-app-muted hover:text-app-text'}`}
              >
                <IconGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setLayoutMode('list')}
                className={`p-2 rounded-md transition-all ${layoutMode === 'list' ? 'bg-app-surface text-app-text shadow-lg' : 'text-app-muted hover:text-app-text'}`}
              >
                <IconList className="w-4 h-4" />
              </button>
            </div>
          </div>
        }
      />

      <div className="px-6 md:px-10 max-w-none mx-auto w-full space-y-12">
        {/* HEADS UP DISPLAY SPATIAL */}
        {uploadedMedia && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full">
            <div className="lg:col-span-8 bg-app-inset rounded-lg overflow-hidden h-[500px] relative border border-app-line shadow-2xl">
              <SpatialHUD
                objects={objects}
                imageUrl={uploadedMedia.previewUrl}
                externalHoveredId={hoveredObjectId}
              />
            </div>
            <div className="lg:col-span-4 bg-app-surface rounded-lg flex flex-col h-[500px] overflow-hidden border border-app-line shadow-xl">
              <div className="p-4 bg-app-surface border-b border-app-line flex justify-between items-center">
                <h3 className="text-xs font-black text-app-text uppercase tracking-widest flex items-center gap-2">
                  <IconPalette className="w-4 h-4 text-app-accent" /> Paleta Extendida
                </h3>
                <span className="text-xs font-mono text-app-muted">
                  {analysis?.extendedPalette?.length || 0} Colores
                </span>
              </div>
              <div className="flex-1 overflow-y-auto custom-scrollbar p-5">
                {analysis?.extendedPalette ? (
                  <div className="grid grid-cols-4 gap-2">
                    {analysis.extendedPalette.map((col, i) => (
                      <div
                        key={i}
                        className="group relative aspect-square rounded-md overflow-hidden cursor-pointer shadow-sm hover:scale-105 transition-transform"
                        style={{ backgroundColor: col.hex }}
                        onClick={() => {
                          void navigator.clipboard.writeText(col.hex);
                          addToast(`${col.hex} copiado`, 'success');
                        }}
                      >
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 bg-app-inset transition-opacity">
                          <IconCopy className="w-4 h-4 text-app-text" />
                        </div>
                        <div className="absolute bottom-0 inset-x-0 bg-app-inset p-1 text-[8px] font-mono text-app-text text-center opacity-0 group-hover:opacity-100 truncate">
                          {col.hex}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-20 opacity-20">
                    <p className="text-xs font-black uppercase">Sin datos de color</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* CASCADE: STRUCTURAL ASSETS */}
        <div className="space-y-8 animate-fade-in">
          <div className="flex items-center gap-3 pb-4 border-b border-app-line">
            <div className="p-2 bg-purple-500/10 rounded-lg text-purple-400 border border-purple-500/20">
              <IconCode className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-black text-app-text uppercase italic tracking-tight">
                Activos Estructurales
              </h3>
              <p className="text-xs text-app-muted font-mono uppercase tracking-widest">
                Estilo, Escenarios y Personajes aislados
              </p>
            </div>
          </div>

          <div
            className={`grid gap-6 ${layoutMode === 'grid' ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1'}`}
          >
            {/* ESTILO GLOBAL */}
            {analysis?.extractedStyle && (
              <ExtractorCard
                type="style"
                layout={layoutMode}
                title="ADN Estilístico"
                badge="CORE STYLE"
                description="Configuración estética abstracta."
                prompt={`[SUBJECT_PLACEHOLDER], ${analysis.extractedStyle.magic_prompt_suffix}`}
                onToast={addToast}
                jsonContent={analysis.extractedStyle}
                initialResult={analysis.extractedStyle.generatedImage}
                onDeleteResult={() => performDelete(analysis.extractedStyle!.generatedImage!)}
              />
            )}

            {/* ESCENARIO */}
            {analysis?.extractedEnvironment && (
              <ExtractorCard
                type="environment"
                layout={layoutMode}
                title="Entorno Vacío"
                badge="ENVIRONMENT"
                description={analysis.extractedEnvironment.spatial_layout}
                prompt={analysis.extractedEnvironment.isolated_prompt}
                onToast={addToast}
                jsonContent={analysis.extractedEnvironment}
                initialResult={analysis.extractedEnvironment.generatedImage}
                onDeleteResult={() => performDelete(analysis.extractedEnvironment!.generatedImage!)}
              />
            )}

            {/* PERSONAJES */}
            {analysis?.extractedCharacters?.map((char, i) => (
              <ExtractorCard
                key={`char-${i}`}
                type="character-sheet"
                layout={layoutMode}
                title={char.name_label}
                badge="CHARACTER"
                description={char.visual_identity.distinctive_features.join(', ')}
                prompt={char.recreation_prompt}
                onToast={addToast}
                jsonContent={char}
                initialResult={char.generatedImage}
                onDeleteResult={() => performDelete(char.generatedImage!)}
              />
            ))}
          </div>
        </div>

        {/* CASCADE: TEXTURES (New Section) */}
        {analysis?.textures && analysis.textures.length > 0 && (
          <div className="space-y-8 animate-fade-in">
            <div className="flex items-center gap-3 pb-4 border-b border-app-line">
              <div className="p-2 bg-pink-500/10 rounded-lg text-pink-400 border border-pink-500/20">
                <IconBrush className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-app-text uppercase italic tracking-tight">
                  Superficies y Texturas
                </h3>
                <p className="text-xs text-app-muted font-mono uppercase tracking-widest">
                  Materiales PBR aislados
                </p>
              </div>
            </div>
            <div
              className={`grid gap-6 ${layoutMode === 'grid' ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4' : 'grid-cols-1'}`}
            >
              {analysis.textures.map((tex, i) => (
                <ExtractorCard
                  key={`tex-${i}`}
                  type="texture"
                  layout={layoutMode}
                  title={tex.label}
                  badge="TEXTURE"
                  description={tex.physical_properties}
                  prompt={tex.macro_prompt}
                  onToast={addToast}
                  jsonContent={tex}
                  initialResult={tex.generatedImage}
                  onPromptUpdate={(p) =>
                    updateSession((prev) => {
                      const newAnalysis = { ...prev.visualAnalysis! };
                      if (newAnalysis.textures && newAnalysis.textures[i]) {
                        newAnalysis.textures[i] = { ...newAnalysis.textures[i], macro_prompt: p };
                      }
                      return { ...prev, visualAnalysis: newAnalysis };
                    })
                  }
                  onDeleteResult={() => performDelete(tex.generatedImage!)}
                />
              ))}
            </div>
          </div>
        )}

        {/* CASCADE: SPATIAL OBJECTS */}
        <div className="space-y-8 animate-fade-in">
          <div className="flex items-center gap-3 pb-4 border-b border-app-line">
            <div className="p-2 bg-app-success/10 rounded-lg text-app-success border border-app-success/20">
              <IconLayers className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-black text-app-text uppercase italic tracking-tight">
                Objetos Detectados
              </h3>
              <p className="text-xs text-app-muted font-mono uppercase tracking-widest">
                Elementos aislados de la composición
              </p>
            </div>
          </div>
          <div
            className={`grid gap-6 ${layoutMode === 'grid' ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'grid-cols-1'}`}
          >
            {objects.map((obj, i) => (
              <ExtractorCard
                key={obj.id || `obj-${i}`}
                type="object"
                layout={layoutMode}
                title={obj.label}
                badge={`#${i + 1}`}
                description={obj.technical_specs?.narrative_signal || ''}
                prompt={obj.technical_specs?.isolated_prompt || ''}
                onToast={addToast}
                initialResult={obj.generatedImage}
                onPromptUpdate={(p) =>
                  updateSession((prev) => {
                    const newObjects = prev.spatialData ? [...prev.spatialData] : [];
                    if (newObjects[i] && newObjects[i].technical_specs) {
                      newObjects[i] = {
                        ...newObjects[i],
                        technical_specs: { ...newObjects[i].technical_specs!, isolated_prompt: p },
                      };
                    }
                    return { ...prev, spatialData: newObjects };
                  })
                }
                onDeleteResult={() => performDelete(obj.generatedImage!)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
