import { useState } from 'react';
import { IconCornerDownLeft as UseIcon, IconPinned as Pinned } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useT } from '../../lib/i18n';
import type { MessageKey } from '../../lib/i18n/en';
import { parsePrompt, tokenLabel } from '../../packages/shared/src/wildcards/syntax';
import { CORE_HELPER_ID } from '../../packages/shared/src/helpers/coreHelperText';
import type { HelperMatchReason } from '../../packages/shared/src/helpers/types';
import { toggleHelperPin } from '../../hooks/useHelpers';
import type { HelperSuggestion } from '../../services/studio-api/helpers';

const REASON_KEYS: Record<HelperMatchReason, MessageKey> = {
  pinned: 'helpers.reason.pinned',
  requested: 'helpers.reason.requested',
  'workflow-default': 'helpers.reason.workflowDefault',
  preset: 'helpers.reason.preset',
  category: 'helpers.reason.category',
  pack: 'helpers.reason.pack',
  workflow: 'helpers.reason.workflow',
  list: 'helpers.reason.list',
  generic: 'helpers.reason.generic',
};

/** A recipe line with its tokens drawn as chips, read only. */
function RecipeText({ text }: { text: string }) {
  return (
    <span className="helper-recipe-text">
      {parsePrompt(text).map((segment) =>
        segment.type === 'token' ? (
          <span
            key={segment.start}
            className="prompt-chip"
            data-slot="badge"
            data-pinned={segment.token.value !== null || undefined}
          >
            {tokenLabel(segment.token)}
          </span>
        ) : (
          <span key={segment.start}>{segment.type === 'text' ? segment.text : segment.raw}</span>
        ),
      )}
    </span>
  );
}

/** A Brief: its `- ` lines as a list, other lines as paragraphs, tokens as chips. */
function BriefText({ text }: { text: string }) {
  const blocks: { kind: 'list' | 'text'; lines: string[] }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const item = /^[-*]\s+(.*)$/.exec(line);
    const kind = item ? 'list' : 'text';
    const last = blocks.at(-1);
    if (last?.kind === kind) last.lines.push(item ? item[1]! : line);
    else blocks.push({ kind, lines: [item ? item[1]! : line] });
  }
  return (
    <div className="helper-card-brief">
      {blocks.map((block, index) =>
        block.kind === 'list' ? (
          <ul key={index}>
            {block.lines.map((line, at) => (
              <li key={at}>
                <RecipeText text={line} />
              </li>
            ))}
          </ul>
        ) : (
          block.lines.map((line, at) => (
            <p key={`${index}-${at}`}>
              <RecipeText text={line} />
            </p>
          ))
        ),
      )}
    </div>
  );
}

export default function HelperCard({
  helper,
  onUse,
}: {
  helper: HelperSuggestion;
  onUse: (line: string) => void;
}) {
  const { t } = useT();
  // Studio's own guide is the one whose words Studio can translate.
  const core = helper.id === CORE_HELPER_ID;
  const pinned = helper.match.reason === 'pinned';
  const [pinState, setPinState] = useState<'idle' | 'saving' | 'failed'>('idle');
  return (
    <article className="helper-card" data-helper-id={helper.id}>
      <header className="helper-card-head">
        <span
          className="helper-card-title"
          data-tooltip-title={core ? t('helpers.core.title') : helper.title}
          data-tooltip={helper.description}
        >
          {core ? t('helpers.core.title') : helper.title}
        </span>
        <span className="helper-card-reason">{t(REASON_KEYS[helper.match.reason])}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="ms-auto shrink-0 aria-pressed:bg-[color:var(--accent-tint)]"
          aria-pressed={pinned}
          aria-label={t(pinned ? 'helpers.unpin' : 'helpers.pin')}
          data-tooltip={t(pinned ? 'helpers.unpinTooltip' : 'helpers.pinTooltip')}
          disabled={pinState === 'saving'}
          aria-busy={pinState === 'saving'}
          onClick={() => {
            setPinState('saving');
            void toggleHelperPin(helper.id, !pinned).then(
              () => setPinState('idle'),
              () => setPinState('failed'),
            );
          }}
        >
          <Pinned width={15} height={15} aria-hidden="true" />
        </Button>
      </header>
      {pinState === 'failed' ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {t('helpers.pinFailed')}
        </p>
      ) : null}
      <BriefText text={core ? t('helpers.core.brief') : helper.brief} />
      {helper.recipes.length ? (
        <ul className="helper-recipes" aria-label={t('helpers.recipes')}>
          {helper.recipes.map((line) => (
            <li key={line} className="helper-recipe">
              <RecipeText text={line} />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="helper-recipe-use"
                data-tooltip={t('helpers.useTooltip')}
                onClick={() => onUse(line)}
              >
                <UseIcon width={13} height={13} aria-hidden="true" />
                {t('helpers.use')}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
