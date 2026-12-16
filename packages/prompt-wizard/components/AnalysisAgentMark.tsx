import {
  IconBrandClaude,
  IconClipboardText,
  IconCpu,
  IconPlugConnected,
  IconServer,
  IconTerminal2,
} from '@tabler/icons-react';
import codexMark from '../../../assets/providers/codex-terminal.svg';

const SIZE = {
  sm: { box: 'size-6', glyph: 14 },
  md: { box: 'size-9', glyph: 20 },
} as const;

/**
 * The mark of an analysis agent, in the same well as Studio's provider marks.
 * Brand glyphs come only from sources the repo may ship: Claude from Tabler's MIT icon set,
 * Codex from Cozy's bundled provider mark (`assets/providers/README.md`). Agents without
 * such a mark keep a plain icon.
 */
export function AnalysisAgentMark({
  id,
  size = 'md',
  className = '',
}: {
  id: string;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const metric = SIZE[size];
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] text-[color:var(--wb-ink)] ${metric.box} ${className}`}
    >
      <AgentGlyph id={id} size={metric.glyph} />
    </span>
  );
}

function AgentGlyph({ id, size }: { id: string; size: number }) {
  switch (id) {
    case 'claude-code':
      return <IconBrandClaude size={size} stroke={1.75} className="text-[#d97757]" />;
    case 'codex':
      return (
        <span
          className="provider-mark provider-mark-codex provider-mark-monochrome"
          style={{ width: size, height: size, maskImage: `url("${codexMark}")` }}
        />
      );
    case 'opencode':
      return <IconTerminal2 size={size} />;
    case 'ollama':
      return <IconServer size={size} />;
    case 'local-model':
      return <IconCpu size={size} />;
    case 'manual':
      return <IconClipboardText size={size} />;
    default:
      return <IconPlugConnected size={size} />;
  }
}
