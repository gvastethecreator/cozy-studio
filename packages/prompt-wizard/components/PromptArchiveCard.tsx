import React, { useState } from 'react';
import { useT } from '../../../lib/i18n';
import { IconCheck, IconCopy, IconHeart, IconPlus, IconX } from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';

interface PromptArchiveCardProps {
  title: string;
  content: string;
  badge?: string;
  generatedVideo?: string;
  /** The session's reference image, read by catalog id. A 404 shows a small `imageMissing` tile. */
  thumbnail?: string;
  /** Line under the title, such as the session name. */
  meta?: string;
  tags?: readonly string[];
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onAddTag?: (tag: string) => void;
  onRemoveTag?: (tag: string) => void;
  /** Buttons after the copy button (open the session, generate…). */
  actions?: React.ReactNode;
  status?: string;
}

/** A stored prompt: in the Prompts view, or a report's saved video text. */
export const PromptArchiveCard: React.FC<PromptArchiveCardProps> = React.memo(
  ({
    title,
    content,
    badge,
    generatedVideo,
    thumbnail,
    meta,
    tags,
    isFavorite,
    onToggleFavorite,
    onAddTag,
    onRemoveTag,
    actions,
    status,
  }) => {
    const { t } = useT();
    const [copied, setCopied] = useState(false);
    const [draftTag, setDraftTag] = useState('');
    const [failedThumb, setFailedThumb] = useState<string | null>(null);
    const copy = () => {
      void navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    };
    const addTag = () => {
      const tag = draftTag.trim();
      if (!tag) return;
      onAddTag?.(tag);
      setDraftTag('');
    };

    return (
      <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-app-line bg-app-surface">
        {generatedVideo && (
          <video
            src={generatedVideo}
            controls
            className="max-h-80 w-full bg-app-inset object-contain"
          />
        )}
        <div className="space-y-3 p-5">
          <div className="flex items-start justify-between gap-3">
            {thumbnail &&
              (failedThumb === thumbnail ? (
                <div
                  role="img"
                  aria-label={t('promptWizard.generate.imageMissing')}
                  title={t('promptWizard.generate.imageMissing')}
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-dashed border-app-line bg-app-inset text-center text-2xs leading-tight text-app-muted"
                >
                  {t('promptWizard.archive.noImage')}
                </div>
              ) : (
                <img
                  src={thumbnail}
                  alt={t('promptWizard.analysis.view.referenceAlt')}
                  loading="lazy"
                  onError={() => setFailedThumb(thumbnail)}
                  className="h-14 w-14 shrink-0 rounded-lg border border-app-line bg-app-inset object-cover"
                />
              ))}
            <div className="min-w-0 flex-1">
              {badge && (
                <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-app-accent">
                  {badge}
                </p>
              )}
              <h3 className="truncate text-sm font-semibold text-app-text">{title}</h3>
              {meta && <p className="truncate text-xs text-app-muted">{meta}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={onToggleFavorite}
                  aria-pressed={Boolean(isFavorite)}
                  aria-label={t(
                    isFavorite
                      ? 'promptWizard.archive.unfavorite'
                      : 'promptWizard.archive.favorite',
                  )}
                  className={`min-h-9 min-w-9 rounded-lg border border-app-line p-2 ${isFavorite ? 'bg-accent-tint text-[color:var(--wb-ink)]' : 'text-app-muted hover:text-app-text'}`}
                >
                  <IconHeart className="h-4 w-4" filled={isFavorite} />
                </button>
              )}
              <button
                type="button"
                onClick={copy}
                aria-label={t('promptWizard.card.copy')}
                className="min-h-9 min-w-9 rounded-lg border border-app-line p-2 text-app-muted hover:text-app-text"
              >
                {copied ? (
                  <IconCheck className="h-4 w-4 text-app-success" />
                ) : (
                  <IconCopy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
          <MarkdownRenderer content={content} className="text-sm leading-relaxed text-app-text" />
          {tags && (
            <div className="flex flex-wrap items-center gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-full border border-app-line px-2 py-0.5 text-xs text-app-muted"
                >
                  {tag}
                  {onRemoveTag && (
                    <button
                      type="button"
                      onClick={() => onRemoveTag(tag)}
                      aria-label={t('promptWizard.archive.removeTag', { tag })}
                      className="hover:text-app-danger"
                    >
                      <IconX className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
              {onAddTag && (
                <form
                  className="inline-flex items-center gap-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    addTag();
                  }}
                >
                  <input
                    value={draftTag}
                    onChange={(event) => setDraftTag(event.target.value)}
                    placeholder={t('promptWizard.archive.addTagPlaceholder')}
                    aria-label={t('promptWizard.archive.addTag')}
                    maxLength={32}
                    className="min-h-8 w-28 rounded-lg border border-app-line bg-app-inset px-2 text-xs text-app-text"
                  />
                  <button
                    type="submit"
                    aria-label={t('promptWizard.archive.addTag')}
                    className="min-h-8 min-w-8 rounded-lg border border-app-line p-1.5 text-app-muted hover:text-app-text"
                  >
                    <IconPlus className="h-3.5 w-3.5" />
                  </button>
                </form>
              )}
            </div>
          )}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          {status && (
            <p role="status" className="text-xs text-app-muted">
              {status}
            </p>
          )}
        </div>
      </article>
    );
  },
);
PromptArchiveCard.displayName = 'PromptArchiveCard';
