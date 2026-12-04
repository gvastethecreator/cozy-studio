import React, { Fragment, ReactNode } from 'react';

interface MarkdownRendererProps {
  content: any;
  className?: string;
}

const INLINE_MARKUP = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;

const renderInline = (text: string): ReactNode[] =>
  text.split(INLINE_MARKUP).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={index} className="font-bold text-app-text">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={index}
          className="rounded border border-app-line bg-app-surface px-1.5 py-0.5 text-xs text-app-accent"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return (
        <em key={index} className="italic text-app-muted">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <Fragment key={index}>{part}</Fragment>;
  });

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, className = '' }) => {
  // Safety check: ensure content is a valid string before attempting string operations
  const normalizedContent =
    typeof content === 'string' ? content : content ? JSON.stringify(content, null, 2) : '';

  if (!normalizedContent) return null;

  // Split by code blocks first to avoid messing up internal formatting
  const parts = normalizedContent.split(/(```(?:\w+)?[\s\S]*?```)/g);

  return (
    <div className={`font-mono text-sm space-y-2 ${className}`}>
      {parts.map((part, index) => {
        // Handle Code Blocks
        if (part.startsWith('```') && part.endsWith('```')) {
          const firstLineBreak = part.indexOf('\n');
          let language = 'text';
          let codeContent = '';

          if (firstLineBreak > -1) {
            language = part.substring(3, firstLineBreak).trim() || 'text';
            codeContent = part.substring(firstLineBreak + 1, part.length - 3);
          } else {
            codeContent = part.substring(3, part.length - 3);
          }

          return (
            <div
              key={index}
              className="my-4 rounded-lg overflow-hidden border border-app-line bg-app-surface shadow-2xl"
            >
              <div className="flex items-center justify-between px-3 py-2 bg-app-surface border-b border-app-line select-none">
                <div className="flex items-center gap-1.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-app-danger/20 border border-app-danger/50"></div>
                  <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/20 border border-yellow-500/50"></div>
                  <div className="w-2.5 h-2.5 rounded-full bg-app-success/20 border border-app-success/50"></div>
                </div>
                <div className="text-xs font-sans font-medium text-app-muted uppercase tracking-widest">
                  {language}
                </div>
                <div className="w-8"></div>
              </div>
              <div className="p-4 overflow-x-auto custom-scrollbar">
                <pre className="text-xs leading-relaxed text-app-accent font-mono whitespace-pre tab-4">
                  <code>{codeContent}</code>
                </pre>
              </div>
            </div>
          );
        }

        return <div key={index}>{renderMarkdownLines(part)}</div>;
      })}
    </div>
  );
};

const renderMarkdownLines = (textBlock: string) => {
  return textBlock.split('\n').map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-2" />;

    if (trimmed.startsWith('## ')) {
      return (
        <h4
          key={i}
          className="text-app-accent font-bold mt-4 mb-2 text-sm uppercase tracking-wider"
        >
          {renderInline(trimmed.substring(3))}
        </h4>
      );
    }
    if (trimmed.startsWith('### ')) {
      return (
        <h5 key={i} className="text-app-text font-semibold mt-3 mb-1 text-xs">
          {renderInline(trimmed.substring(4))}
        </h5>
      );
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      return (
        <div key={i} className="flex items-start gap-2 mb-1 ml-1">
          <span className="text-app-accent mt-1.5 text-[6px] flex-shrink-0">•</span>
          <span className="text-app-text">{renderInline(trimmed.substring(2))}</span>
        </div>
      );
    }

    if (/^\d+\.\s/.test(trimmed)) {
      const dotIndex = trimmed.indexOf('.');
      const num = trimmed.substring(0, dotIndex);
      const text = trimmed.substring(dotIndex + 1);
      return (
        <div key={i} className="flex items-start gap-2 mb-1 ml-1">
          <span className="text-app-muted font-mono text-xs mt-0.5">{num}.</span>
          <span className="text-app-text">{renderInline(text)}</span>
        </div>
      );
    }

    if (trimmed.startsWith('> ')) {
      return (
        <div
          key={i}
          className="border-l-2 border-brand-500/50 pl-3 py-1 my-2 italic text-app-muted bg-app-surface rounded-r"
        >
          {renderInline(trimmed.substring(2))}
        </div>
      );
    }

    if (trimmed.includes(':') && !trimmed.startsWith('http') && trimmed.length < 150) {
      const firstColon = trimmed.indexOf(':');
      const key = trimmed.substring(0, firstColon);
      const value = trimmed.substring(firstColon + 1);
      if (key.length < 40 && !key.includes('.')) {
        return (
          <p key={i} className="mb-1">
            <span className="text-app-muted font-bold text-xs uppercase mr-1 tracking-wider">
              {renderInline(key)}:
            </span>
            <span className="text-app-text">{renderInline(value)}</span>
          </p>
        );
      }
    }

    return (
      <p key={i} className="mb-2 leading-relaxed text-app-text">
        {renderInline(line)}
      </p>
    );
  });
};
