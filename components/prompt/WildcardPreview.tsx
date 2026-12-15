// The dice preview of the Create prompt (ADR 0021): three sample prompts the wildcards turn into,
// before anything is generated. It asks the same resolve route agents use, costs nothing and
// never fixes the seed of the real run.
import { IconDice as Dice, IconRefresh as Refresh } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useT } from '../../lib/i18n';
import { resolveWildcardPrompt } from '../../services/studio-api/wildcards';
import type {
  WildcardIssue,
  WildcardMode,
  WildcardPick,
  WildcardRankContext,
} from '../../packages/shared/src/wildcards/types';
import Tooltip from '../StudioTooltip';

const SAMPLES = 3;

interface Sample {
  index: number;
  text: string;
  picks: WildcardPick[];
}

type Preview =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'issues'; issues: WildcardIssue[] }
  | { status: 'ready'; samples: Sample[]; combinations: number };

const WORD_CHAR = '[\\p{L}\\p{N}]';

/**
 * Wraps the words the wildcards picked, so the eye finds them in the sentence. A pick marks only
 * whole words or phrases: a letter or digit (any script) next to it is not a boundary.
 */
function highlightPicks(text: string, picks: WildcardPick[]): ReactNode {
  const values = new Set<string>();
  for (const pick of picks) {
    for (const selection of pick.selections ?? [pick]) {
      if (selection.value.trim()) values.add(selection.value);
    }
  }
  if (!values.size) return text;
  const wordy = /[\p{L}\p{N}]/u;
  const alternatives = [...values]
    .sort((a, b) => b.length - a.length)
    .map((value) => {
      const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const first = wordy.test(value[0] ?? '') ? `(?<!${WORD_CHAR})` : '';
      const last = wordy.test(value[value.length - 1] ?? '') ? `(?!${WORD_CHAR})` : '';
      return `${first}${escaped}${last}`;
    });
  const pattern = new RegExp(`(${alternatives.join('|')})`, 'u');
  return text
    .split(pattern)
    .map((part, position) =>
      values.has(part) ? <mark key={position}>{part}</mark> : <span key={position}>{part}</span>,
    );
}

export function WildcardPreview({
  prompt,
  mode,
  context,
  problem,
}: {
  prompt: string;
  /** The picks mode this run uses. */
  mode: WildcardMode;
  context: WildcardRankContext | undefined;
  /** The notice Create already shows for a missing list or undefined variable, translated. */
  problem: string | null;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview>({ status: 'loading' });
  // True while a roll is in flight after the first one: the previous samples stay, dimmed.
  const [rolling, setRolling] = useState(false);
  const [rolls, setRolls] = useState(0);
  const latest = useRef(0);
  const contextRef = useRef(context);
  contextRef.current = context;

  useEffect(() => {
    if (!open || problem) return;
    const ticket = ++latest.current;
    setRolling(true);
    // Typing while the popover is open rolls once the prompt settles.
    const timer = window.setTimeout(() => {
      resolveWildcardPrompt({
        prompt,
        mode,
        count: SAMPLES,
        context: contextRef.current,
      }).then(
        (response) => {
          if (ticket !== latest.current) return;
          setRolling(false);
          setPreview(
            response.issues.length
              ? { status: 'issues', issues: response.issues }
              : {
                  status: 'ready',
                  samples: response.results.slice(0, mode === 'perBatch' ? 1 : SAMPLES),
                  combinations: response.combinations.count,
                },
          );
        },
        () => {
          if (ticket !== latest.current) return;
          setRolling(false);
          setPreview({ status: 'error' });
        },
      );
    }, 150);
    return () => window.clearTimeout(timer);
  }, [open, prompt, mode, rolls, problem]);

  const reroll = useCallback(() => setRolls((count) => count + 1), []);
  // Nothing to roll while every combination is listed or the prompt has a problem.
  const rerolls = mode === 'everyCombination' || problem ? null : reroll;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip
        content={t('wildcards.preview.tip')}
        position="top"
        hidden={open}
        className="create-wildcard-preview-anchor"
      >
        <PopoverTrigger
          type="button"
          className="create-wildcard-preview-trigger"
          aria-label={t('wildcards.preview.label')}
        >
          <Dice width={16} height={16} aria-hidden="true" />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="top"
        align="start"
        initialFocus={rerolls ? '.create-wildcard-preview-roll' : undefined}
        sideOffset={8}
        aria-label={t('wildcards.preview.label')}
        className="create-wildcard-preview w-[min(92vw,26rem)]"
      >
        <div className="create-wildcard-preview-head">
          <span>
            {mode === 'perBatch'
              ? t('wildcards.preview.shared')
              : mode === 'everyCombination' && preview.status === 'ready'
                ? t('wildcards.preview.first', {
                    shown: preview.samples.length,
                    count: preview.combinations,
                  })
                : t('wildcards.preview.title')}
          </span>
          {rerolls ? (
            <Tooltip
              content={t('wildcards.preview.rollTip')}
              position="top"
              className="create-wildcard-preview-roll-anchor"
            >
              <button
                type="button"
                className="create-wildcard-preview-roll"
                aria-label={t('wildcards.preview.roll')}
                onClick={rerolls}
              >
                <Refresh width={16} height={16} aria-hidden="true" />
              </button>
            </Tooltip>
          ) : null}
        </div>
        <div
          className="create-wildcard-preview-body"
          aria-live="polite"
          aria-busy={rolling}
          data-rolling={rolling && !problem ? '' : undefined}
        >
          {problem ? (
            <p className="create-wildcard-preview-state" data-tone="danger">
              {problem}
            </p>
          ) : preview.status === 'loading' ? (
            <p className="create-wildcard-preview-state">{t('wildcards.preview.loading')}</p>
          ) : preview.status === 'error' ? (
            <p className="create-wildcard-preview-state" data-tone="danger">
              {t('wildcards.preview.error')}
            </p>
          ) : preview.status === 'issues' ? (
            preview.issues.slice(0, 2).map((issue) => (
              <p
                key={`${issue.code}:${issue.list ?? issue.reason}`}
                className="create-wildcard-preview-state"
                data-tone="danger"
              >
                {issue.code === 'wildcard_unknown' && issue.list
                  ? t('wildcards.preview.missing', { list: issue.list })
                  : issue.reason}
              </p>
            ))
          ) : (
            <ol className="create-wildcard-preview-list">
              {preview.samples.map((sample) => (
                <li key={sample.index}>{highlightPicks(sample.text, sample.picks)}</li>
              ))}
            </ol>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
