import { useEffect, useState } from 'react';
import { useT } from '../../../../lib/i18n';
import { openWizardChatPanel } from '../../../../components/prompt-wizard/chatPanelState';
import { Button } from '../../../../components/ui/button';
import { callLibrary } from '../../services/storage';
import { newChat, openChat, useChatStore } from '../../store/chatStore';
import type { WizardChat } from '../../types/chat';
import { IconPlus } from '../Icons';

/** A project's chats on its dashboard. Each opens in Cozy's chat dock. */
export function ProjectChats({ workspaceId }: { workspaceId: string }) {
  const { t, formatDate } = useT();
  const [chats, setChats] = useState<WizardChat[]>([]);
  // Reload when the chat store's list changes, so a new turn shows here too.
  const revision = useChatStore((state) => state.chats);

  useEffect(() => {
    let live = true;
    void callLibrary<WizardChat[]>('chat.list', { workspaceId })
      .then((list) => live && setChats(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [workspaceId, revision]);

  const start = () => {
    const started = newChat();
    openWizardChatPanel(started ? { context: { workspaceId } } : undefined);
  };

  return (
    <section aria-labelledby="project-chats-title" className="wizard-section">
      <div className="mb-3 flex items-end justify-between gap-4">
        <h2 id="project-chats-title" className="wizard-section-title">
          {t('promptWizard.chat.history')}
        </h2>
        <Button size="sm" variant="ghost" onClick={start}>
          <IconPlus />
          {t('promptWizard.chat.newChat')}
        </Button>
      </div>
      {chats.length === 0 ? (
        <p className="text-sm text-app-muted">{t('promptWizard.chat.historyEmpty')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-app-line rounded-[var(--wb-radius)] border border-app-line">
          {chats.map((chat) => (
            <li key={chat.id}>
              <button
                type="button"
                onClick={() =>
                  void openChat(chat.id).then((opened) => {
                    openWizardChatPanel(opened ? { context: { workspaceId } } : undefined);
                  })
                }
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-app-inset"
              >
                <span className="min-w-0 truncate text-app-text">{chat.title}</span>
                <span className="shrink-0 text-xs text-app-muted">
                  {formatDate(chat.updatedAt, { day: '2-digit', month: 'short' })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
