import React, { Suspense, lazy, useState, useMemo, useEffect, useRef } from 'react';
import { PromptResult, UploadedMedia, AspectRatio, ImageSize } from '../types';
import {
  IconCopy,
  IconCheck,
  IconDownload,
  IconHeart,
  IconTrash,
  IconEdit,
  IconTerminal,
  IconSliders,
  IconCode,
  IconChevronLeft,
  IconChevronRight,
} from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';
import { useT } from '../../../lib/i18n';
import { analysisPresetLabel, promptFormatLabel } from '../i18n/labels';
import { downloadWithMetadata } from '../services/metadataService';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useSessionProvider } from '../store/cozyStore';
import {
  GOOGLE_EXTENDED_IMAGE_RATIOS,
  getGoogleImageModelOption,
  supportsGoogleExtendedImageRatios,
} from '../../../packages/shared/src/googleImageContract';
import { Button } from './ui/Button';
import { Label, Select } from './ui/Form';
import { RatioPicker } from '../../../components/RatioPicker';
import { Badge } from './ui/Badge';
import { SmartImage } from './ui/SmartImage';
import { CozyStudioPanel } from './CozyStudioPanel';
import { isVideoGenerationPrompt } from '../domain/analysis/promptPresentation';

// V4: the video tab, the trace and the comparison are opened on demand, so each has its own chunk.
const ExplainTracePanel = lazy(() =>
  import('./ExplainTracePanel').then((module) => ({ default: module.ExplainTracePanel })),
);
const VideoPromptTab = lazy(() =>
  import('./VideoPromptTab').then((module) => ({ default: module.VideoPromptTab })),
);
const CompareWithReference = lazy(() =>
  import('./CompareWithReference').then((module) => ({ default: module.CompareWithReference })),
);

interface ImageGeneratorCardProps {
  prompt: PromptResult;
  originalMedia?: UploadedMedia | null;
  onToast?: (message: string, type: 'success' | 'error' | 'info') => void;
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

const CARD_TABS = [
  ['t2i', 'promptWizard.card.tab.text'],
  ['i2i', 'promptWizard.card.tab.reference'],
  ['video', 'promptWizard.card.tab.video'],
] as const;

const FULL_ASPECT_RATIOS = [
  { label: '1:1', value: '1:1' },
  { label: '16:9', value: '16:9' },
  { label: '9:16', value: '9:16' },
  { label: '4:3', value: '4:3' },
  { label: '3:4', value: '3:4' },
  { label: '3:2', value: '3:2' },
  { label: '2:3', value: '2:3' },
  { label: '21:9', value: '21:9' },
  { label: '5:4', value: '5:4' },
  { label: '4:5', value: '4:5' },
];

const ImageGeneratorCardComponent: React.FC<ImageGeneratorCardProps> = ({
  prompt,
  originalMedia,
  onToast,
  onUpdate,
  onDelete,
  onToggleSelect,
  onToggleFavorite,
  layout = 'vertical',
}) => {
  const { t } = useT();
  const deleteGeneratedImage = useWorkspaceStore((state) => state.deleteGeneratedImage);
  const currentSessionId = useWorkspaceStore((state) => state.currentSessionId);
  const { provider } = useSessionProvider(currentSessionId);
  const googleModel = provider?.providerId === 'google' ? provider.googleImageModel : undefined;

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
  const sizes = googleModel
    ? getGoogleImageModelOption(googleModel).sizes
    : (['1K', '2K', '4K'] as const);
  const ratios =
    googleModel && supportsGoogleExtendedImageRatios(googleModel)
      ? [
          ...FULL_ASPECT_RATIOS,
          ...GOOGLE_EXTENDED_IMAGE_RATIOS.map((ratio) => ({ label: ratio, value: ratio })),
        ]
      : FULL_ASPECT_RATIOS;
  const outputSize = sizes.some((size) => size === imageSize) ? imageSize : '1K';
  const outputRatio = ratios.some((ratio) => ratio.value === aspectRatio) ? aspectRatio : '1:1';
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const hasVideo = Boolean(prompt.contentVideo || prompt.legacyVideoText);
  const isVideoPrompt = isVideoGenerationPrompt(prompt);
  // A result made with the Video format opens on its Video tab.
  const [activeTab, setActiveTab] = useState<'t2i' | 'i2i' | 'video'>(
    isVideoPrompt && hasVideo ? 'video' : 't2i',
  );
  const textTab = activeTab === 'i2i' ? 'i2i' : 't2i';

  // Initialize contents with fallback to main content if specific one is missing
  const [editableContentT2I, setEditableContentT2I] = useState(
    prompt.contentT2I || prompt.content || '',
  );
  const [editableContentI2I, setEditableContentI2I] = useState(
    prompt.contentI2I || prompt.content || '',
  );

  const currentEditableContent = textTab === 't2i' ? editableContentT2I : editableContentI2I;
  const setContent = textTab === 't2i' ? setEditableContentT2I : setEditableContentI2I;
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
      textTab === 't2i'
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
      await onUpdate?.(prompt.id, currentEditableContent, textTab, editBaseline.current);
      setIsEditing(false);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : t('promptWizard.card.saveFailed'));
    } finally {
      setSavingEdit(false);
    }
  };

  const [showTrace, setShowTrace] = useState(false);

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentImage) return;

    onToast?.(t('promptWizard.card.downloading'), 'info');
    try {
      await downloadWithMetadata(
        currentImage,
        `wizard-gen-${prompt.id}-${safeIndex}.jpg`,
        currentEditableContent,
      );
      onToast?.(t('promptWizard.card.downloaded'), 'success');
    } catch {
      onToast?.(t('promptWizard.card.downloadFailed'), 'error');
    }
  };

  const handleDeleteAsset = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentImage || !currentSessionId) return;
    if (!confirm(t('promptWizard.card.confirmDeleteVariant'))) return;

    setIsDeletingAsset(true);
    try {
      await deleteGeneratedImage(currentSessionId, prompt.id, currentImage);
    } catch {
      onToast?.(t('promptWizard.card.deleteVariantFailed'), 'error');
    } finally {
      setIsDeletingAsset(false);
    }
  };

  /** The corrected prompt replaces the text of the open tab, so the next generation uses it. */
  const applyCorrected = async (corrected: string) => {
    try {
      await onUpdate?.(prompt.id, corrected, textTab, currentEditableContent);
      setActiveTab((tab) => (tab === 'video' ? 't2i' : tab));
      onToast?.(t('promptWizard.compare.used'), 'success');
    } catch {
      onToast?.(t('promptWizard.compare.useFailed'), 'error');
    }
  };

  const handleDeleteCard = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm(t('promptWizard.card.confirmDeleteGroup'))) {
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
                {t('promptWizard.card.variant', { index: safeIndex + 1, total: history.length })}
              </div>
            )}
          </div>

          <div className="w-full h-full relative group/media">
            <SmartImage
              src={currentImage}
              className="w-full h-full object-contain"
              alt={t('promptWizard.card.resultAlt')}
            />

            {history.length > 1 && (
              <>
                <button
                  aria-label={t('promptWizard.card.prevImage')}
                  onClick={handlePrevImage}
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-2 bg-black/40 hover:bg-black/80 text-white rounded-full opacity-0 group-hover/media:opacity-100 transition-all z-20 backdrop-blur-sm"
                >
                  <IconChevronLeft className="w-5 h-5" />
                </button>
                <button
                  aria-label={t('promptWizard.card.nextImage')}
                  onClick={handleNextImage}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-black/40 hover:bg-black/80 text-white rounded-full opacity-0 group-hover/media:opacity-100 transition-all z-20 backdrop-blur-sm"
                >
                  <IconChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            <div
              className={`absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 p-1.5 bg-app-inset backdrop-blur-md rounded-2xl border border-app-line transition-all duration-300 z-20 opacity-0 translate-y-4 group-hover/media:opacity-100 group-hover/media:translate-y-0 focus-within:opacity-100 focus-within:translate-y-0`}
            >
              <button
                onClick={handleDownload}
                className="p-2.5 hover:bg-app-text/5 rounded-xl text-app-text transition-colors"
                title={t('promptWizard.card.download')}
                aria-label={t('promptWizard.card.download')}
              >
                <IconDownload className="w-4 h-4" />
              </button>
              <div className="w-px h-4 bg-app-text/5"></div>
              <button
                onClick={handleDeleteAsset}
                disabled={isDeletingAsset}
                className="p-2.5 hover:bg-app-danger/20 text-app-text hover:text-app-danger rounded-xl transition-colors"
                title={t('promptWizard.card.deleteVariant')}
                aria-label={t('promptWizard.card.deleteVariant')}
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
            aria-label={t('promptWizard.card.select')}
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
              label={promptFormatLabel(prompt.origin.format, t)}
              variant="indigo"
              icon={<IconCode className="w-3 h-3" />}
            />
          )}
          {prompt.origin?.preset && (
            <Badge
              label={analysisPresetLabel(prompt.origin.preset, t)}
              variant="zinc"
              icon={<IconSliders className="w-3 h-3" />}
            />
          )}
          <div className="flex-1"></div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={t('promptWizard.card.delete')}
              onClick={handleDeleteCard}
              className="p-2 text-app-muted hover:text-app-danger"
            >
              <IconTrash className="h-4 w-4" />
            </button>
            <button
              onClick={() => setShowTrace(!showTrace)}
              className={`p-1.5 rounded-lg transition-all ${showTrace ? 'text-app-accent bg-brand-500/10' : 'text-app-muted hover:text-app-text'}`}
              title={t('promptWizard.card.trace')}
              aria-label={t('promptWizard.card.trace')}
            >
              <IconTerminal className="w-4 h-4" />
            </button>
            <button
              onClick={() => onToggleFavorite?.(prompt.id)}
              className={`p-1.5 rounded-lg transition-all ${prompt.isFavorite ? 'text-pink-500 bg-pink-500/10' : 'text-app-muted hover:text-pink-400'}`}
              title={t('promptWizard.card.favorite')}
              aria-label={t('promptWizard.card.favorite')}
              aria-pressed={Boolean(prompt.isFavorite)}
            >
              <IconHeart className="w-4 h-4" filled={prompt.isFavorite} />
            </button>
          </div>
        </div>

        <div className="flex-1 flex flex-col relative group/editor">
          <div className="flex justify-end gap-1 border-b border-app-line p-2" role="tablist">
            {CARD_TABS.filter(([tab]) => tab !== 'video' || hasVideo).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                disabled={isEditing}
                onClick={() => setActiveTab(tab)}
                className={`min-h-8 rounded-md px-3 py-1 text-xs font-semibold transition-all ${activeTab === tab ? 'bg-app-inset text-app-text' : 'text-app-muted hover:text-app-text'}`}
              >
                {t(label)}
              </button>
            ))}
          </div>

          {activeTab === 'video' ? (
            <Suspense fallback={null}>
              <VideoPromptTab
                result={prompt}
                sessionId={currentSessionId}
                media={originalMedia}
                onToast={onToast}
              />
            </Suspense>
          ) : (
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
                  aria-label={t('promptWizard.card.promptText')}
                  disabled={savingEdit}
                />
              ) : (
                <div
                  className="cursor-text"
                  role="button"
                  tabIndex={0}
                  aria-label={t('promptWizard.card.editRegion')}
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
                  {editError} {t('promptWizard.card.draftKept')}
                </p>
              )}
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                {isEditing ? (
                  <>
                    <Button size="sm" onClick={() => void saveEdit()} isLoading={savingEdit}>
                      {t('promptWizard.card.save')}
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
                      {t('promptWizard.card.cancelEdit')}
                    </Button>
                  </>
                ) : (
                  <button
                    aria-label={t('promptWizard.card.edit')}
                    onClick={beginEdit}
                    className="p-2 text-app-muted hover:text-app-text"
                  >
                    <IconEdit className="h-4 w-4" />
                  </button>
                )}
                <button
                  aria-label={t('promptWizard.card.copy')}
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
          )}

          {showTrace && prompt.trace && (
            <div className="absolute inset-0 bg-app-surface z-40 overflow-y-auto custom-scrollbar animate-fade-in p-2">
              <Suspense fallback={null}>
                <ExplainTracePanel trace={prompt.trace} onClose={() => setShowTrace(false)} />
              </Suspense>
            </div>
          )}
        </div>

        <div className="p-4 bg-app-surface border-t border-app-line space-y-4">
          {isVideoPrompt && (
            <p className="text-xs leading-relaxed text-app-muted">
              {t('promptWizard.video.imageOnly')}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label label={t('promptWizard.card.ratio')} />
              <RatioPicker
                value={outputRatio}
                ratios={ratios.map((ratio) => ({ ratio: ratio.value }))}
                aria-label={t('promptWizard.card.ratioAria')}
                onValueChange={(ratio) => setAspectRatio(ratio as AspectRatio)}
                className="min-h-11 w-full"
                side="top"
              />
            </div>
            <Select
              label={t('promptWizard.card.size')}
              aria-label={t('promptWizard.card.sizeAria')}
              value={outputSize}
              onValueChange={(size) => setImageSize(size as ImageSize)}
              options={sizes.map((size) => ({ label: size, value: size }))}
              className="min-h-11"
            />
          </div>
          <CozyStudioPanel
            referenceImage={originalMedia}
            promptId={prompt.id}
            prompt={currentEditableContent}
            analysisId={currentSessionId}
            aspectRatio={outputRatio}
            imageSize={outputSize}
            link={prompt.cozyGenerations?.at(-1)}
            disabled={isEditing}
          />
          {originalMedia && (prompt.cozyGenerations?.length || prompt.comparison) && (
            <Suspense fallback={null}>
              <CompareWithReference
                prompt={prompt}
                promptText={currentEditableContent}
                disabled={isEditing}
                onUseCorrected={(corrected) => void applyCorrected(corrected)}
              />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
};

export const ImageGeneratorCard = React.memo(ImageGeneratorCardComponent);
