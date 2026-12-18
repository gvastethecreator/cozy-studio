import type { ReactNode } from 'react';

// Provider errors and user previews can contain diagnostics or Markdown. Keep the readable part.
function plainText(text: string) {
  return text
    .replace(/^\s*(?:#+\s+|[-*•]\s+|\d+[.)]\s+)/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|~~|\*)(.+?)\1/g, '$2')
    .replace(/`+/g, '')
    .replace(/^\w*Error:\s*/i, '')
    .replace(/\b(?:[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|[\da-f]{24,})\b/gi, '')
    .replace(/(?:\{\s*"|\[\s*["{]|\s+at .+:\d+:\d+).*/, '')
    .trim();
}

// Only unbounded previews need a word limit. Authored instructions fit in full.
function preview(row: string) {
  if (row.length <= 150) return row;
  const start = row.slice(0, 145);
  const space = start.lastIndexOf(' ');
  return start.slice(0, space > 100 ? space : 145) + '…';
}

export function TooltipText({ content, title }: { content: ReactNode; title?: string }) {
  if (typeof content !== 'string') return content;
  // Explicit rows take precedence, so an instruction and its fix stay together.
  const separator =
    content.includes('\n') || content.includes(' · ')
      ? /\n|\s+·\s+/
      : /(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚ¿¡])/;
  const lines = content
    .split(separator)
    .map(plainText)
    .filter((line) => line && !/^(?:at\s+.+:\d+|Traceback|File "|".+":|[{}[\]]$)/.test(line));
  const first = lines[0];
  let heading = title && plainText(title);
  if (!heading || heading.length > 48 || heading === first || heading.includes('\n')) {
    heading = first && first.length <= 48 ? lines.shift() : undefined;
  }
  const rows = [...new Set(lines)].slice(0, 3);
  return (
    <span className="grid min-w-0 gap-1 text-left text-pretty whitespace-normal [overflow-wrap:anywhere]">
      {heading ? <strong className="font-semibold">{heading}</strong> : null}
      {rows.map((row) => (
        <span key={row}>{preview(row)}</span>
      ))}
    </span>
  );
}
