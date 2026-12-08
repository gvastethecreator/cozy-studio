import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { CozyLoader as Loader2 } from './CozyMascot';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  WarningTriangle as AlertTriangle,
  ElectronicsChip as Bot,
  CheckCircle as CheckCircle2,
  Clock,
  ChatBubble as MessageSquare,
  SendDiagonal as Send,
  User,
  Xmark as X,
} from 'iconoir-react';

import { cn } from '../lib/utils';
import { useLatestRef } from '../hooks/useLatestRef';
import type { ShellActivityJob as StudioJob } from '../lib/shellActivityJob';
import type { ImageGenerationConfig, LogEntry } from '../types';
import { formatTime } from '../lib/i18n';

type GenerateFromChat = (
  promptOverride?: string,
  configOverrides?: Partial<ImageGenerationConfig>,
  options?: { preventModal?: boolean; useCurrentAttachments?: boolean },
) => void;

interface StudioChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onGenerate: GenerateFromChat;
  isGenerating: boolean;
  providerId: string;
  studioJobs: StudioJob[];
  logs: LogEntry[];
}

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
};

const RUNNING_STATUSES = new Set<StudioJob['status']>(['queued', 'running']);

function getJobTime(job: StudioJob) {
  const updated = Date.parse(job.updatedAt);
  if (Number.isFinite(updated)) return updated;
  const created = Date.parse(job.createdAt);
  return Number.isFinite(created) ? created : 0;
}

function getStatusIcon(status: StudioJob['status']) {
  if (status === 'completed') return CheckCircle2;
  if (status === 'failed' || status === 'cancelled' || status === 'needs_review') {
    return AlertTriangle;
  }
  if (status === 'running') return Loader2;
  return Clock;
}

function getStatusClass(status: StudioJob['status']) {
  if (status === 'completed')
    return 'border-emerald-500/2 bg-emerald-500/10 text-[color:var(--wb-success)] ';
  if (status === 'failed' || status === 'cancelled') {
    return 'border-rose-500/2 bg-rose-500/10 text-[color:var(--wb-danger)] ';
  }
  if (status === 'needs_review')
    return 'border-amber-500/2 bg-amber-500/10 text-[color:var(--wb-warning)] ';
  return 'border-accent-500/2 bg-accent-500/10 text-accent-ink';
}

export const StudioChatPanel: React.FC<StudioChatPanelProps> = ({
  isOpen,
  onClose,
  onGenerate,
  isGenerating,
  providerId,
  studioJobs,
  logs,
}) => {
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'assistant-ready',
      role: 'assistant',
      text: 'Ready for a generation prompt.',
      createdAt: Date.now(),
    },
  ]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useLatestRef(onClose);

  const latestJobs = useMemo(
    () => studioJobs.toSorted((a, b) => getJobTime(b) - getJobTime(a)).slice(0, 6),
    [studioJobs],
  );
  const activeCount = latestJobs.filter((job) => RUNNING_STATUSES.has(job.status)).length;
  const latestLogs = useMemo(() => logs.slice(-5).reverse(), [logs]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCloseRef]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages.length]);

  if (!isOpen) return null;

  const submit = () => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const now = Date.now();
    setMessages((current) => [
      ...current,
      { id: `user-${now}`, role: 'user', text: trimmed, createdAt: now },
    ]);
    onGenerate(trimmed, undefined, { preventModal: true });
    setPrompt('');
  };

  return (
    <dialog
      className="fixed inset-0 z-50 m-0 h-full w-full max-h-none max-w-none bg-transparent p-0"
      aria-labelledby="studio-chat-panel-title"
      aria-modal="true"
      open
    >
      <Button
        variant="ghost"
        type="button"
        aria-label="Close Codex chat"
        onClick={onClose}
        className="absolute inset-0 h-full w-full studio-scrim backdrop-blur-sm"
      />

      <section className="studio-dialog absolute inset-x-3 bottom-3 top-3 mx-auto flex max-w-5xl overflow-hidden sm:inset-x-6 sm:bottom-6 sm:top-6">
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-[color:var(--wb-line)] px-5 py-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-accent-500/2 bg-accent-500/10 text-accent-ink">
                <MessageSquare width={18} height={18} />
              </div>
              <div className="min-w-0">
                <h2
                  id="studio-chat-panel-title"
                  className="truncate text-lg font-semibold text-[color:var(--wb-ink)]"
                >
                  Codex Chat
                </h2>
                <p className="mt-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                  {activeCount > 0
                    ? `${activeCount} live job${activeCount === 1 ? '' : 's'}`
                    : 'Idle'}
                </p>
              </div>
            </div>
            <Button
              variant="ghost"
              type="button"
              onClick={onClose}
              aria-label="Close Codex chat"
              className="rounded-full border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] p-2.5 text-[color:var(--wb-ink)] transition-colors hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
            >
              <X width={18} height={18} />
            </Button>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px]">
            <main className="flex min-h-0 flex-col">
              <div
                ref={scrollRef}
                className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-6"
              >
                {messages.map((message) => {
                  const Icon = message.role === 'user' ? User : Bot;
                  return (
                    <div
                      key={message.id}
                      className={cn(
                        'flex gap-3',
                        message.role === 'user' ? 'justify-end' : 'justify-start',
                      )}
                    >
                      {message.role === 'assistant' ? (
                        <div className="mt-1 grid size-8 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-accent-500/2 bg-accent-500/10 text-accent-ink">
                          <Icon width={15} height={15} />
                        </div>
                      ) : null}
                      <div
                        className={cn(
                          'max-w-[min(680px,88%)] rounded-[var(--wb-radius)] border px-4 py-3',
                          message.role === 'user'
                            ? 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] text-[color:var(--wb-ink)]'
                            : 'border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-ink)]',
                        )}
                      >
                        <p className="whitespace-pre-wrap text-sm leading-6">{message.text}</p>
                        <div className="mt-2 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
                          {formatTime(message.createdAt, { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-[color:var(--wb-line)] p-4 sm:p-5">
                <div className="flex min-h-14 items-end gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2">
                  <Textarea
                    ref={textareaRef}
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        submit();
                      }
                    }}
                    rows={2}
                    placeholder="Describe the image..."
                    aria-label="Codex chat prompt"
                    className="custom-scrollbar max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm leading-6 text-[color:var(--wb-ink)] outline-none placeholder:text-[color:var(--wb-dim)]"
                  />
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={submit}
                    disabled={!prompt.trim()}
                    aria-label="Send generation prompt"
                    className="grid size-11 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-accent-500/2 bg-accent-600 text-[color:var(--wb-ink)] transition-colors hover:bg-accent-500 disabled:cursor-not-allowed disabled:border-[color:var(--wb-line)] disabled:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] disabled:text-[color:var(--wb-dim)]"
                  >
                    {isGenerating ? (
                      <Loader2 size={17} className="animate-spin" />
                    ) : (
                      <Send width={17} height={17} />
                    )}
                  </Button>
                </div>
              </div>
            </main>

            <aside className="hidden min-h-0 flex-col border-l border-[color:var(--wb-line)] bg-[color:var(--wb-well)] xl:flex">
              <div className="border-b border-[color:var(--wb-line)] px-4 py-3">
                <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                  Live jobs
                </div>
              </div>
              <div className="custom-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                {latestJobs.length > 0 ? (
                  latestJobs.map((job) => {
                    const Icon = getStatusIcon(job.status);
                    return (
                      <div
                        key={job.id}
                        className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-[var(--wb-radius)] border px-2 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal',
                              getStatusClass(job.status),
                            )}
                          >
                            <Icon
                              size={12}
                              className={job.status === 'running' ? 'animate-spin' : undefined}
                            />
                            {job.status}
                          </span>
                          <span className="text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                            #{job.id.slice(0, 8)}
                          </span>
                        </div>
                        <p className="mt-2 line-clamp-3 text-[11px] leading-5 text-[color:var(--wb-ink)]">
                          {job.originalPrompt}
                        </p>
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-4 text-xs text-[color:var(--wb-dim)]">
                    No jobs yet.
                  </div>
                )}
              </div>
              <div className="border-t border-[color:var(--wb-line)] p-3">
                <div className="mb-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                  Recent logs
                </div>
                <div className="space-y-1.5">
                  {latestLogs.length > 0 ? (
                    latestLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] px-3 py-2"
                      >
                        <div className="line-clamp-2 text-[length:var(--wbp-label)] leading-4 text-[color:var(--wb-muted)]">
                          {log.message}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                      No logs yet.
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </dialog>
  );
};
