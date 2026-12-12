import { useEffect, useRef } from 'react';
import { useT } from '../../../../lib/i18n';
import { useChatStore } from '../../store/chatStore';
import type { WizardChatTurn } from '../../types/chat';
import { WizardPromptCard } from './WizardPromptCard';
import { WizardMascot, type WizardMascotState } from './WizardMascot';

function UserBubble({ text }: { text: string }) {
  return (
    <div className="ml-8 self-end rounded-xl rounded-br-sm bg-app-accent/12 px-3 py-2 text-sm whitespace-pre-wrap text-app-text">
      {text}
    </div>
  );
}

function WizardTurn({ turn, askedWith }: { turn: WizardChatTurn; askedWith?: WizardChatTurn }) {
  // A variation keeps the original's settings: its image is the one the question carried.
  const sourceImageId = turn.scope === 'variations' ? askedWith?.imageIds?.[0] : undefined;
  return (
    <div className="mr-4 space-y-2">
      <p
        className={`text-sm leading-relaxed whitespace-pre-wrap ${turn.errorCode ? 'text-app-danger' : 'text-app-text'}`}
      >
        {turn.text}
      </p>
      {turn.cards?.map((card, index) => (
        <WizardPromptCard
          key={`${turn.id}:${index}`}
          card={card}
          styleIds={askedWith?.styleIds ?? []}
          {...(sourceImageId ? { sourceImageId } : {})}
        />
      ))}
    </div>
  );
}

/** The turns of the open chat, newest last; it follows the end while turns arrive. */
export function WizardChatThread({ mascot }: { mascot: WizardMascotState }) {
  const { t } = useT();
  const turns = useChatStore((state) => state.turns);
  const pending = useChatStore((state) => state.pending);
  const running = useChatStore((state) => state.running);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns.length, pending]);

  if (!turns.length && !pending)
    return (
      <p className="m-auto flex max-w-60 flex-col items-center gap-2 px-4 text-center text-sm text-app-muted">
        <WizardMascot className="wizard-empty-mascot" state={mascot} size={96} />
        {t('promptWizard.chat.empty')}
      </p>
    );

  return (
    <div className="flex flex-col gap-4 px-4 py-3" aria-live="polite">
      {turns.map((turn, index) =>
        turn.role === 'user' ? (
          <UserBubble key={turn.id} text={turn.text} />
        ) : (
          <WizardTurn key={turn.id} turn={turn} askedWith={turns[index - 1]} />
        ),
      )}
      {pending && <UserBubble text={pending.text} />}
      {running && (
        <p role="status" className="text-xs text-app-muted">
          {t('promptWizard.chat.thinking')}
        </p>
      )}
      <div ref={end} />
    </div>
  );
}
