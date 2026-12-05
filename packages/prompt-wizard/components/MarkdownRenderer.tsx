import React, { Fragment, ReactNode, useState } from 'react';
import { useT } from '../../../lib/i18n';
import { IconCheck, IconCopy } from './Icons';

interface MarkdownRendererProps {
  content: unknown;
  className?: string;
  /** Each heading gets a button that copies its section (the heading and what follows it). */
  copySections?: boolean;
}

const INLINE_MARKUP = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
const HEADING = /^(#{1,6})\s+(.*)$/;

const HEADING_CLASSES = [
  'text-base font-semibold text-app-text',
  'text-base font-semibold text-app-text',
  'text-sm font-semibold text-app-text',
  'text-sm font-medium text-app-text',
  'text-sm font-medium text-app-muted',
  'text-sm font-medium text-app-muted',
];

const renderInline = (text: string): ReactNode[] =>
  text.split(INLINE_MARKUP).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={index} className="font-semibold text-app-text">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={index}
          className="rounded border border-app-line bg-app-inset px-1 py-0.5 font-mono text-[0.85em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={index} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <Fragment key={index}>{part}</Fragment>;
  });

type Block = { kind: 'code'; language: string; text: string } | { kind: 'lines'; lines: string[] };

/** Splits fenced code from text. An unclosed fence is read as text. */
function toBlocks(source: string): Block[] {
  return source.split(/(```[^\n]*\n[\s\S]*?```)/g).flatMap((part): Block[] => {
    const fence = /^```([^\n]*)\n([\s\S]*?)```$/.exec(part);
    if (fence) return [{ kind: 'code', language: fence[1]!.trim(), text: fence[2]! }];
    return part ? [{ kind: 'lines', lines: part.split('\n') }] : [];
  });
}

/** The text of a heading's section: from the heading to the next heading of the same or a higher level. */
function sectionText(lines: string[], start: number, level: number) {
  const out = [lines[start]!];
  for (let index = start + 1; index < lines.length; index += 1) {
    const heading = HEADING.exec(lines[index]!.trim());
    if (heading && heading[1]!.length <= level) break;
    out.push(lines[index]!);
  }
  return out.join('\n').trim();
}

/** Copies one section of the report. `label` names it for screen readers. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="studio-ghost-control shrink-0 text-xs"
      aria-label={t('promptWizard.report.copySection', { name: label })}
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? (
        <IconCheck className="size-3.5" aria-hidden="true" />
      ) : (
        <IconCopy className="size-3.5" aria-hidden="true" />
      )}
      {copied ? t('promptWizard.report.copied') : t('promptWizard.report.copy')}
    </button>
  );
}

function renderLines(lines: string[], copySections: boolean, keyPrefix: string) {
  return lines.map((line, i) => {
    const key = `${keyPrefix}-${i}`;
    const trimmed = line.trim();
    if (!trimmed) return <div key={key} className="h-2" aria-hidden="true" />;

    const heading = HEADING.exec(trimmed);
    if (heading) {
      const level = heading[1]!.length;
      const title = heading[2]!;
      const Tag = `h${Math.min(6, level + 2)}` as 'h3';
      return (
        <div key={key} className="mt-4 mb-1 flex items-center justify-between gap-2 first:mt-0">
          <Tag className={HEADING_CLASSES[level - 1]}>{renderInline(title)}</Tag>
          {copySections && (
            <CopyButton text={sectionText(lines, i, level)} label={title.replace(/[*`]/g, '')} />
          )}
        </div>
      );
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      return (
        <div key={key} className="ml-1 flex items-start gap-2">
          <span className="mt-2 size-1 shrink-0 rounded-full bg-app-muted" aria-hidden="true" />
          <span>{renderInline(trimmed.replace(/^[-*•]\s+/, ''))}</span>
        </div>
      );
    }

    const numbered = /^(\d+)[.)]\s+(.*)$/.exec(trimmed);
    if (numbered) {
      return (
        <div key={key} className="ml-1 flex items-start gap-2">
          <span className="shrink-0 tabular-nums text-app-muted">{numbered[1]}.</span>
          <span>{renderInline(numbered[2]!)}</span>
        </div>
      );
    }

    if (trimmed.startsWith('> ')) {
      return (
        <blockquote key={key} className="my-2 border-l-2 border-app-line pl-3 text-app-muted">
          {renderInline(trimmed.slice(2))}
        </blockquote>
      );
    }

    return (
      <p key={key} className="leading-relaxed">
        {renderInline(trimmed)}
      </p>
    );
  });
}

/** Readable Markdown in the UI font: headings of any level, lists, quotes and code blocks. */
export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  className = '',
  copySections = false,
}) => {
  const text =
    typeof content === 'string' ? content : content ? JSON.stringify(content, null, 2) : '';
  if (!text) return null;

  return (
    <div className={`space-y-1 text-sm text-app-text ${className}`}>
      {toBlocks(text).map((block, index) =>
        block.kind === 'code' ? (
          <div key={index} className="my-3 overflow-hidden rounded-lg border border-app-line">
            {block.language && (
              <div className="border-b border-app-line bg-app-inset px-3 py-1 text-xs text-app-muted">
                {block.language}
              </div>
            )}
            <pre className="overflow-x-auto bg-app-inset p-3 font-mono text-xs leading-relaxed">
              <code>{block.text}</code>
            </pre>
          </div>
        ) : (
          <Fragment key={index}>{renderLines(block.lines, copySections, String(index))}</Fragment>
        ),
      )}
    </div>
  );
};
