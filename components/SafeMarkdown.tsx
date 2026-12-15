import React from 'react';

/**
 * Release notes are untrusted Markdown. This renders headings, lists, quotes, code, bold, italic
 * and https links as React elements, so raw HTML stays plain text and nothing is injected.
 */
const INLINE =
  /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s<>)]+)/g;

function inline(text: string, keyPrefix: string): React.ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (!part) return null;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2)
      return <code key={key}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
      return <em key={key}>{part.slice(1, -1)}</em>;
    const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(part);
    if (link)
      return (
        <a key={key} href={link[2]} target="_blank" rel="noreferrer">
          {link[1]}
        </a>
      );
    if (part.startsWith('https://'))
      return (
        <a key={key} href={part} target="_blank" rel="noreferrer">
          {part}
        </a>
      );
    return part;
  });
}

export function SafeMarkdown({ source, className }: { source: string; className?: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let list: { ordered: boolean; items: string[] } | null = null;
  let paragraph: string[] = [];
  let code: string[] | null = null;
  let quote: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length)
      blocks.push(
        <p key={`p${blocks.length}`}>{inline(paragraph.join(' '), `p${blocks.length}`)}</p>,
      );
    paragraph = [];
  };
  const flushQuote = () => {
    if (quote.length)
      blocks.push(
        <blockquote key={`q${blocks.length}`}>
          {inline(quote.join(' '), `q${blocks.length}`)}
        </blockquote>,
      );
    quote = [];
  };
  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? 'ol' : 'ul';
    const key = `l${blocks.length}`;
    blocks.push(
      <Tag key={key} className={list.ordered ? 'list-decimal pl-4' : 'list-disc pl-4'}>
        {list.items.map((item, index) => (
          <li key={index}>{inline(item, `${key}-${index}`)}</li>
        ))}
      </Tag>,
    );
    list = null;
  };
  for (const line of lines) {
    if (code) {
      if (line.trim().startsWith('```')) {
        blocks.push(
          <pre key={`c${blocks.length}`}>
            <code>{code.join('\n')}</code>
          </pre>,
        );
        code = null;
      } else code.push(line);
      continue;
    }
    if (line.trim().startsWith('```')) {
      flushParagraph();
      flushList();
      code = [];
      continue;
    }
    if (!line.startsWith('>')) flushQuote();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      const level = Math.min(heading[1].length + 2, 6);
      const Tag = `h${level}` as 'h3';
      blocks.push(<Tag key={`h${blocks.length}`}>{inline(heading[2], `h${blocks.length}`)}</Tag>);
    } else if (bullet) {
      flushParagraph();
      const ordered = /^\s*\d/.test(line);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push(bullet[1]);
    } else if (line.startsWith('>')) {
      flushParagraph();
      flushList();
      quote.push(line.replace(/^>\s?/, '').trim());
    } else if (list && /^\s+\S/.test(line)) {
      // A wrapped line indented under a bullet continues that bullet.
      list.items[list.items.length - 1] += ` ${line.trim()}`;
    } else if (!line.trim()) {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line.trim());
    }
  }
  if (code)
    blocks.push(
      <pre key="c-end">
        <code>{code.join('\n')}</code>
      </pre>,
    );
  flushQuote();
  flushParagraph();
  flushList();
  return <div className={className}>{blocks}</div>;
}
