// Create's helper button (ADR 0021): the helpers that apply to the applied styles, the open
// workflow and the prompt's lists. The user reads each Brief, inserts a recipe line with Use, and
// pins a helper to keep it. Nothing reaches the prompt unless the user presses Use.
import { useState } from 'react';
import {
  IconBook2 as BookIcon,
  IconCornerDownLeft as UseIcon,
  IconPinned as Pinned,
  IconSettings as SettingsIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import Tooltip from '../StudioTooltip';
import { useT } from '../../lib/i18n';
import type { MessageKey } from '../../lib/i18n/en';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { parsePrompt, tokenLabel } from '../../packages/shared/src/wildcards/syntax';
import type { HelperMatchReason } from '../../packages/shared/src/helpers/types';
import { toggleHelperPin } from '../../hooks/useHelpers';
import type { ActiveHelpers } from '../../hooks/useHelpers';
import type { HelperSuggestion } from '../../services/studio-api/helpers';
import { insertIntoCreatePrompt } from './promptInsertBridge';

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

function HelperCard({
  helper,
  onUse,
}: {
  helper: HelperSuggestion;
  onUse: (line: string) => void;
}) {
  const { t } = useT();
  const pinned = helper.match.reason === 'pinned';
  const [busy, setBusy] = useState(false);
  return (
    <article className="helper-card" data-helper-id={helper.id}>
      <header className="helper-card-head">
        <span className="helper-card-title" data-tooltip={`${helper.id}\n${helper.description}`}>
          {helper.title}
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
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void toggleHelperPin(helper.id, !pinned)
              .catch(() => {})
              .finally(() => setBusy(false));
          }}
        >
          <Pinned width={15} height={15} aria-hidden="true" />
        </Button>
      </header>
      <BriefText text={helper.brief} />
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

/** The helper button next to Create's prompt, with the number of helpers that apply. */
export function HelperButton({ active }: { active: ActiveHelpers }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const count = active.matches.filter((match) => match.match.reason !== 'generic').length;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={t('helpers.buttonTooltip')} hidden={open}>
        <PopoverTrigger
          type="button"
          aria-label={t('helpers.button', { count: String(count) })}
          className={`create-icon-button helper-button ${open || active.pinned.length ? 'is-active' : ''}`}
        >
          <BookIcon width={15} height={15} aria-hidden="true" />
          {count ? <span className="helper-button-count">{count}</span> : null}
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="bottom"
        align="start"
        aria-label={t('helpers.title')}
        className="helper-popover w-[min(92vw,24rem)] gap-2 p-2"
      >
        <header className="helper-popover-head">
          <span>{t('helpers.title')}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="ms-auto"
            aria-label={t('helpers.manage')}
            data-tooltip={t('helpers.manage')}
            onClick={() => {
              setOpen(false);
              openStudioSettings('helpers');
            }}
          >
            <SettingsIcon width={15} height={15} aria-hidden="true" />
          </Button>
        </header>
        {active.matches.length === 0 ? (
          <p className="helper-popover-empty">{t('helpers.empty')}</p>
        ) : (
          <div className="helper-popover-list">
            {active.matches.map((helper) => (
              <HelperCard
                key={helper.id}
                helper={helper}
                onUse={(line) => {
                  if (insertIntoCreatePrompt(line)) setOpen(false);
                }}
              />
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
