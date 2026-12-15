import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useT } from '../../../../lib/i18n';
import { Button } from '../../../../components/ui/button';
import { Textarea } from '../../../../components/ui/textarea';
import { CHAT_MESSAGE_MAX_CHARS, CHAT_STYLE_NAMES_MAX } from '../../domain/analysis/limits';
import {
  addContextStyle,
  cancelTurn,
  declineCredits,
  removeContext,
  sendTurn,
  setIntent,
  setTyping,
  useChatStore,
} from '../../store/chatStore';
import { sessionImageUrl } from '../../store/workspaceStore';
import type { WizardChatIntent } from '../../types/chat';
import { IconPalette, IconSend, IconX } from '../Icons';
import { Tooltip } from '../Tooltip';

// Cozy's one style catalog, in its pick mode: only the style's ids and name reach the chat.
const WizardStyleCatalog = lazy(
  () => import('../../../../components/prompt-wizard/WizardStyleCatalog'),
);

const INTENTS: readonly WizardChatIntent[] = ['ask', 'prompts', 'variations', 'video'];

function ContextChip({
  label,
  onRemove,
  image,
}: {
  label: string;
  onRemove: () => void;
  image?: string;
}) {
  const { t } = useT();
  return (
    <span className="inline-flex max-w-44 items-center gap-1 rounded-full border border-app-line bg-app-inset py-0.5 pr-1 pl-1 text-xs text-app-muted">
      {image ? (
        <img src={image} alt="" className="size-5 rounded-full object-cover" />
      ) : (
        <span className="pl-1" />
      )}
      <span className="truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={t('promptWizard.chat.context.remove', { name: label })}
        className="rounded-full p-0.5 hover:text-app-text"
      >
        <IconX className="size-3" />
      </button>
    </span>
  );
}

/** ChatGPT asks once per turn before it spends credits. Nothing ran yet. */
function CreditsCard({ onDecline }: { onDecline: (text: string) => void }) {
  const { t } = useT();
  const pending = useChatStore((state) => state.pending);
  const usage = pending?.usage;
  if (!pending || !usage) return null;
  const balance = usage.creditsUnlimited
    ? t('promptWizard.chat.credits.unlimited')
    : usage.creditBalance === null
      ? '—'
      : String(usage.creditBalance);
  return (
    <div
      role="alertdialog"
      aria-labelledby="wizard-chat-credits-title"
      className="space-y-2 rounded-xl border border-app-line bg-app-surface p-3"
    >
      <p id="wizard-chat-credits-title" className="text-sm font-semibold text-app-text">
        {t('promptWizard.chat.credits.title')}
      </p>
      <p className="text-xs text-app-muted">
        {usage.state === 'unknown'
          ? t('promptWizard.chat.credits.unknown')
          : t('promptWizard.chat.credits.body', { balance })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() => {
            const text = pending.text;
            void sendTurn(text, true).then((outcome) => {
              if (outcome === 'refused' || outcome === 'cancelled') onDecline(text);
            });
          }}
        >
          {t('promptWizard.chat.credits.confirm')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onDecline(declineCredits())}>
          {t('promptWizard.chat.credits.decline')}
        </Button>
      </div>
    </div>
  );
}

/** Context chips, the four quick chips and the message box. Enter sends; Shift+Enter breaks a line. */
export function WizardChatComposer() {
  const { t } = useT();
  const context = useChatStore((state) => state.context);
  const intent = useChatStore((state) => state.intent);
  const running = useChatStore((state) => state.running);
  const error = useChatStore((state) => state.error);
  const awaitingCredits = useChatStore((state) => Boolean(state.pending?.usage));
  const [draft, setDraft] = useState('');
  const typingTimer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(typingTimer.current), []);
  const [pickingStyle, setPickingStyle] = useState(false);

  const send = async () => {
    const text = draft;
    setDraft('');
    setTyping(false);
    const outcome = await sendTurn(text);
    // Nothing was stored: the words go back to the box.
    if (outcome === 'refused' || outcome === 'cancelled') setDraft(text);
  };

  const hasChips = Boolean(context.imageIds?.length || context.prompt || context.styles?.length);

  return (
    <div className="space-y-2 border-t border-app-line p-3">
      <CreditsCard onDecline={setDraft} />
      {error && !awaitingCredits && (
        <div role="alert" className="flex items-start gap-2 text-xs text-app-danger">
          <p className="flex-1">{error}</p>
          <button
            type="button"
            aria-label={t('promptWizard.chat.dismiss')}
            onClick={() => useChatStore.setState({ error: null })}
          >
            <IconX className="size-3" />
          </button>
        </div>
      )}
      {hasChips && (
        <div className="flex flex-wrap gap-1">
          {context.imageIds?.map((id, index) => (
            <ContextChip
              key={id}
              label={`${t('promptWizard.chat.context.image')} ${index + 1}`}
              image={sessionImageUrl(id)}
              onRemove={() => removeContext('image', id)}
            />
          ))}
          {context.prompt && (
            <ContextChip
              label={t('promptWizard.chat.context.prompt')}
              onRemove={() => removeContext('prompt')}
            />
          )}
          {context.styles?.map((style) => (
            <ContextChip
              key={style.id}
              label={style.name}
              onRemove={() => removeContext('style', style.id)}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('promptWizard.chat.title')}>
        {INTENTS.map((item) => (
          <Tooltip key={item} content={t(`promptWizard.chat.intent.${item}Hint`)}>
            <Button
              size="xs"
              variant={intent === item ? 'secondary' : 'ghost'}
              aria-pressed={intent === item}
              onClick={() => setIntent(item)}
            >
              {t(`promptWizard.chat.intent.${item}`)}
            </Button>
          </Tooltip>
        ))}
        <Tooltip content={t('promptWizard.chat.context.addStyleHint')}>
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto"
            disabled={(context.styles?.length ?? 0) >= CHAT_STYLE_NAMES_MAX}
            onClick={() => setPickingStyle(true)}
          >
            <IconPalette />
            {t('promptWizard.chat.context.addStyle')}
          </Button>
        </Tooltip>
      </div>
      {pickingStyle && (
        <Suspense fallback={null}>
          <WizardStyleCatalog
            onClose={() => setPickingStyle(false)}
            onPickStyle={addContextStyle}
          />
        </Suspense>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <Textarea
          value={draft}
          size="sm"
          rows={2}
          maxLength={CHAT_MESSAGE_MAX_CHARS}
          containerClassName="flex-1 min-h-0"
          className="max-h-40"
          placeholder={t('promptWizard.chat.placeholder')}
          aria-label={t('promptWizard.chat.placeholder')}
          disabled={awaitingCredits}
          onChange={(event) => {
            setDraft(event.target.value);
            window.clearTimeout(typingTimer.current);
            setTyping(event.target.value.length > 0);
            // The listening pose ends 2 s after the last keystroke.
            typingTimer.current = window.setTimeout(() => setTyping(false), 2000);
          }}
          onBlur={() => {
            window.clearTimeout(typingTimer.current);
            setTyping(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!running) void send();
            }
          }}
        />
        {running ? (
          <Button
            type="button"
            size="icon"
            variant="secondary"
            aria-label={t('promptWizard.chat.cancel')}
            onClick={cancelTurn}
          >
            <IconX aria-hidden="true" />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            aria-label={t('promptWizard.chat.send')}
            disabled={!draft.trim() || awaitingCredits}
          >
            <IconSend aria-hidden="true" />
          </Button>
        )}
      </form>
    </div>
  );
}
