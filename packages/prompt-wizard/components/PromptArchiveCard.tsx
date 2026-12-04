import React, { useState } from 'react';
import { IconCheck, IconCopy } from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';

interface PromptArchiveCardProps {
  title: string;
  content: string;
  badge?: string;
  generatedVideo?: string;
}

/** Stored prompt or clip. This version does not generate video. */
export const PromptArchiveCard: React.FC<PromptArchiveCardProps> = ({
  title,
  content,
  badge,
  generatedVideo,
}) => {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
          <div className="min-w-0">
            {badge && (
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-indigo-300">
                {badge}
              </p>
            )}
            <h3 className="truncate text-sm font-semibold text-app-text">{title}</h3>
          </div>
          <button
            type="button"
            onClick={copy}
            aria-label="Copiar prompt"
            className="rounded-lg border border-app-line p-2 text-app-muted hover:text-app-text"
          >
            {copied ? (
              <IconCheck className="h-4 w-4 text-app-success" />
            ) : (
              <IconCopy className="h-4 w-4" />
            )}
          </button>
        </div>
        <MarkdownRenderer content={content} className="text-sm leading-relaxed text-app-text" />
        <p className="text-xs leading-relaxed text-app-muted">
          La generación de video queda fuera de esta versión. El texto y los videos ya guardados
          siguen aquí.
        </p>
      </div>
    </article>
  );
};
