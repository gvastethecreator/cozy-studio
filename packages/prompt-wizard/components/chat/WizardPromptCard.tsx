import { useState } from 'react';
import { useT } from '../../../../lib/i18n';
import { requestStudioOpen } from '../../../../hooks/useStudioOpenRequest';
import { Button } from '../../../../components/ui/button';
import type { ChatCard } from '../../domain/analysis/contracts';
import { noteCopied, parseChatStyleId, savePromptCard, useChatStore } from '../../store/chatStore';
import { IconCheck, IconCopy, IconSave, IconSparkles } from '../Icons';
import { Tooltip } from '../Tooltip';

/**
 * One card of a Wizard reply. A prompt card offers Copy, Save and Use in Create; an answer card is
 * text only. The buttons are the chat's own, never the model's (ADR 0020).
 */
export function WizardPromptCard({
  card,
  sourceImageId,
  styleIds = [],
}: {
  card: ChatCard;
  /** A variation's original: Create then gets its settings with only the prompt swapped. */
  sourceImageId?: string;
  /** The styles the turn was asked with; Use in Create adds them to Create's style mix. */
  styleIds?: readonly string[];
}) {
  const { t } = useT();
  const imageIds = useChatStore((state) => state.context.imageIds);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const prompt = card.kind === 'prompt';

  const copy = () => {
    void navigator.clipboard.writeText(card.text);
    setCopied(true);
    noteCopied();
    setTimeout(() => setCopied(false), 1_500);
  };
  const save = async () => {
    if (await savePromptCard(card, styleIds)) setSaved(true);
  };
  const useInCreate = () => {
    const taken = sourceImageId
      ? requestStudioOpen({ kind: 'variation', sourceImageId, prompt: card.text })
      : requestStudioOpen({
          kind: 'create',
          prompt: card.text,
          referenceIds: imageIds ?? [],
          referenceUrls: [],
          mode: 'replace',
        });
    // Styles travel by id; Studio's style compiler adds their look (a variation keeps its own).
    if (taken && !sourceImageId)
      for (const id of styleIds) {
        const style = parseChatStyleId(id);
        if (style) requestStudioOpen({ kind: 'style', ...style });
      }
    setNote(taken ? null : t('promptWizard.chat.card.noCreate'));
  };

  return (
    <article className="wizard-chat-card space-y-2 rounded-xl border border-app-line bg-app-surface p-3">
      <header className="flex items-baseline justify-between gap-2">
        <h4 className="min-w-0 truncate text-xs font-semibold text-app-text">{card.title}</h4>
        {card.format && card.format !== 'natural' && (
          <span className="shrink-0 text-[10px] uppercase tracking-wider text-app-muted">
            {card.format}
          </span>
        )}
      </header>
      {card.axis && (
        <p className="text-[11px] text-app-accent">
          {t('promptWizard.chat.card.axis', { axis: card.axis })}
        </p>
      )}
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-app-text">{card.text}</p>
      {prompt && (
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="ghost" size="xs" onClick={copy} aria-live="polite">
            {copied ? <IconCheck className="text-app-success" /> : <IconCopy />}
            {t(copied ? 'promptWizard.chat.card.copied' : 'promptWizard.chat.card.copy')}
          </Button>
          <Tooltip content={t('promptWizard.chat.card.saveHint')}>
            <Button variant="ghost" size="xs" onClick={() => void save()} disabled={saved}>
              {saved ? <IconCheck className="text-app-success" /> : <IconSave />}
              {t(saved ? 'promptWizard.chat.card.saved' : 'promptWizard.chat.card.save')}
            </Button>
          </Tooltip>
          <Tooltip
            content={t(
              sourceImageId
                ? 'promptWizard.chat.card.variationHint'
                : 'promptWizard.chat.card.useInCreateHint',
            )}
          >
            <Button variant="ghost" size="xs" onClick={useInCreate}>
              <IconSparkles />
              {t('promptWizard.chat.card.useInCreate')}
            </Button>
          </Tooltip>
        </div>
      )}
      {note && (
        <p role="status" className="text-[11px] text-app-muted">
          {note}
        </p>
      )}
    </article>
  );
}
