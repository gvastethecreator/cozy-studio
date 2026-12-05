import { useEffect, useMemo, useRef, useState } from 'react';
import { List } from 'iconoir-react';
import { useT } from '../../../lib/i18n';
import { requestStudioOpen } from '../../../hooks/useStudioOpenRequest';
import { COZY_ASPECT_RATIOS, isCozyLinkSettled } from '../domain/integrations/cozy';
import {
  MAX_BATCH_ITEMS,
  MAX_IMAGES_PER_ITEM,
  type BatchGenerationItem,
  type BatchGenerationPlan,
  type BatchTarget,
} from '../domain/generation/batch';
import { isVideoGenerationPrompt } from '../domain/analysis/promptPresentation';
import { toCozyGenerationError } from '../services/cozyGeneration';
import {
  COZY_MONITOR_DELAY_MS,
  observeBatchLink,
  resubmitBatchLink,
  useCozyStore,
} from '../store/cozyStore';
import { useSettingsStore } from '../store/settingsStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { CozyGenerationLink } from '../domain/integrations/cozy';
import type { Session } from '../types';
import { Button } from './ui/Button';

function useCurrentSession(): Session | undefined {
  return useWorkspaceStore((state) => {
    for (const workspace of state.workspaces)
      for (const session of workspace.sessions)
        if (session.id === state.currentSessionId && !session.isDeleted) return session;
    return undefined;
  });
}

function sessionAspectRatio(session: Session) {
  const ratio = session.media?.aspectRatio;
  return ratio && (COZY_ASPECT_RATIOS as readonly string[]).includes(ratio) ? ratio : undefined;
}

/** What the batch would send: the selected prompts and the selected pieces. */
export function selectedBatchItems(
  session: Session,
  count: number,
  providerId?: string,
): { items: BatchGenerationItem[]; names: Record<string, string> } {
  const names: Record<string, string> = {};
  const aspectRatio = sessionAspectRatio(session);
  const items: BatchGenerationItem[] = [];
  for (const result of session.results) {
    const prompt = (result.contentT2I || result.content || '').trim();
    if (!result.isSelected || !prompt || isVideoGenerationPrompt(result)) continue;
    const key = `result:${result.id}`;
    names[key] = result.title;
    items.push({
      key,
      sessionId: session.id,
      prompt,
      target: { kind: 'result', resultId: result.id },
      count,
      providerId,
      aspectRatio,
    });
  }
  for (const element of session.elements ?? []) {
    if (!element.selected || !element.prompt.trim()) continue;
    const key = `element:${element.id}`;
    names[key] = element.label;
    items.push({
      key,
      sessionId: session.id,
      prompt: element.prompt.trim(),
      target: { kind: 'element', elementId: element.id },
      count,
      providerId,
      aspectRatio,
    });
  }
  return { items, names };
}

function linksOf(session: Session): { target: BatchTarget; link: CozyGenerationLink }[] {
  return [
    ...session.results.flatMap((result) =>
      (result.cozyGenerations ?? []).map((link) => ({
        target: { kind: 'result', resultId: result.id } as BatchTarget,
        link,
      })),
    ),
    ...(session.elements ?? []).flatMap((element) =>
      element.generations.map((link) => ({
        target: { kind: 'element', elementId: element.id } as BatchTarget,
        link,
      })),
    ),
  ];
}

const needsObserve = (link: CozyGenerationLink) =>
  Boolean(link.batchId) &&
  (link.status === 'queued' ||
    link.status === 'running' ||
    ((link.status === 'completed' || link.status === 'partial') &&
      link.catalogImageIds.length === 0));

/** "Generate N of each" over the selected prompts and pieces, with the plan first. */
export function BatchGenerateBar() {
  const { t } = useT();
  const session = useCurrentSession();
  const studio = useCozyStore((state) => state.studio);
  const remembered = useSettingsStore((state) => state.globalSettings.cozyProviderId);
  const [count, setCount] = useState(1);
  const [providerOverride, setProviderOverride] = useState<string | null>(null);
  const [busy, setBusy] = useState<'plan' | 'send' | 'retry' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [planned, setPlanned] = useState<{ signature: string; plan: BatchGenerationPlan } | null>(
    null,
  );
  const [sent, setSent] = useState<{ ok: number; failed: number } | null>(null);
  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  );

  useEffect(() => {
    if (useCozyStore.getState().studio.phase !== 'ready') void useCozyStore.getState().loadStudio();
  }, []);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  const providers = studio.phase === 'ready' ? studio.providers : [];
  const providerId =
    providerOverride ??
    (providers.some((provider) => provider.providerId === remembered)
      ? remembered
      : studio.phase === 'ready'
        ? studio.defaultProviderId
        : undefined);
  const { items, names } = useMemo(
    () => (session ? selectedBatchItems(session, count, providerId) : { items: [], names: {} }),
    [session, count, providerId],
  );
  const signature = JSON.stringify(
    items.map((item) => [item.key, item.prompt, item.count, item.providerId]),
  );
  const plan = planned?.signature === signature ? planned.plan : null;
  const stale = planned !== null && planned.signature !== signature;

  // Receipts of pieces have no card to watch them, so this bar reads their status.
  const pending = useMemo(
    () =>
      session
        ? linksOf(session).filter(
            ({ target, link }) => target.kind === 'element' && needsObserve(link),
          )
        : [],
    [session],
  );
  const pendingKey = pending.map(({ link }) => `${link.requestId}:${link.status}`).join('|');
  const sessionId = session?.id;
  const hydrated = useRef(new Set<string>());
  useEffect(() => {
    if (!visible || !sessionId || !pending.length) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const run = async () => {
      for (const { target, link } of pending) {
        const settled = link.status !== 'queued' && link.status !== 'running';
        if (settled && hydrated.current.has(link.requestId)) continue;
        try {
          await observeBatchLink(sessionId, target, link);
        } catch {
          // The next read tries again; a card shows its own errors.
        }
        if (settled) hydrated.current.add(link.requestId);
      }
      if (!stopped) timer = setTimeout(() => void run(), COZY_MONITOR_DELAY_MS);
    };
    void run();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey, visible, sessionId]);

  const unconfirmed = useMemo(
    () =>
      session
        ? linksOf(session).filter(
            ({ link }) =>
              !link.batchId && link.status === 'unknown' && link.lastError?.code !== 'conflict',
          )
        : [],
    [session],
  );

  if (!session || (!items.length && !unconfirmed.length)) return null;

  const run = async (name: 'plan' | 'send' | 'retry', action: () => Promise<void>) => {
    if (busy) return;
    setBusy(name);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(toCozyGenerationError(failure).code);
    } finally {
      setBusy(null);
    }
  };

  const checkPlan = () =>
    run('plan', async () => {
      setSent(null);
      const result = await useCozyStore.getState().planBatch(items);
      setPlanned({ signature, plan: result });
    });

  const send = () =>
    run('send', async () => {
      const receipt = await useCozyStore.getState().generateBatch(items);
      const failed = receipt.items.filter((item) => !item.link.batchId).length;
      setSent({ ok: receipt.items.length - failed, failed });
      setPlanned(null);
    });

  const retry = () =>
    run('retry', async () => {
      for (const { target, link } of unconfirmed) await resubmitBatchLink(session.id, target, link);
    });

  const batchIds = linksOf(session)
    .filter(({ link }) => link.batchId && !isCozyLinkSettled(link))
    .map(({ link }) => link.batchId!);
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const prompts = items.filter((item) => item.target.kind === 'result').length;
  const providerName = (id: string) =>
    providers.find((provider) => provider.providerId === id)?.label ?? id;

  return (
    <section
      aria-label={t('promptWizard.batch.region')}
      className="sticky bottom-0 z-[60] space-y-2 border-t border-app-line bg-app-surface p-3 shadow-2xl"
    >
      <div className="flex flex-wrap items-end gap-3">
        {items.length > 0 && (
          <p className="min-w-0 flex-1 text-xs text-app-text">
            {t('promptWizard.batch.selected', { prompts, pieces: items.length - prompts })}
          </p>
        )}
        {items.length > 0 && (
          <>
            <label className="text-xs text-app-muted">
              {t('promptWizard.batch.each')}
              <input
                type="number"
                min={1}
                max={MAX_IMAGES_PER_ITEM}
                value={count}
                onChange={(event) =>
                  setCount(
                    Math.min(MAX_IMAGES_PER_ITEM, Math.max(1, Number(event.target.value) || 1)),
                  )
                }
                className="mt-1 block min-h-11 w-20 rounded-lg border border-app-line bg-app-inset px-2 text-sm text-app-text"
              />
            </label>
            {providers.length > 0 && (
              <label className="text-xs text-app-muted">
                {t('promptWizard.batch.provider')}
                <select
                  value={providerId}
                  onChange={(event) => setProviderOverride(event.target.value)}
                  className="mt-1 block min-h-11 rounded-lg border border-app-line bg-app-inset px-2 text-xs text-app-text"
                >
                  {providers.map((provider) => (
                    <option
                      key={provider.providerId}
                      value={provider.providerId}
                      disabled={!provider.canExecute}
                    >
                      {provider.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() => void checkPlan()}
              isLoading={busy === 'plan'}
              disabled={Boolean(busy) || items.length > MAX_BATCH_ITEMS}
            >
              {busy === 'plan' ? t('promptWizard.batch.planning') : t('promptWizard.batch.plan')}
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-11"
              onClick={() => void send()}
              isLoading={busy === 'send'}
              disabled={Boolean(busy) || !plan}
            >
              {busy === 'send'
                ? t('promptWizard.batch.sending')
                : t('promptWizard.batch.generate', { count: total })}
            </Button>
          </>
        )}
        {unconfirmed.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={() => void retry()}
            isLoading={busy === 'retry'}
            disabled={Boolean(busy)}
          >
            {t('promptWizard.batch.retry')}
          </Button>
        )}
        {batchIds.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={() => {
              requestStudioOpen({ kind: 'batch', batchId: batchIds[0]! });
            }}
            icon={<List className="h-3.5 w-3.5" />}
          >
            {t('promptWizard.batch.showInJobs')}
          </Button>
        )}
      </div>
      {plan && (
        <div className="space-y-1 rounded-lg border border-app-line bg-app-inset p-2 text-xs text-app-text">
          <p className="font-semibold">{t('promptWizard.batch.planTitle')}</p>
          <ul className="space-y-0.5">
            {plan.items.map((item) => (
              <li key={item.key}>
                {t('promptWizard.batch.planLine', {
                  name: names[item.key] ?? item.key,
                  count: item.imageCount,
                  provider: providerName(item.providerId),
                })}
              </li>
            ))}
          </ul>
          <p>{t('promptWizard.batch.planTotal', { count: plan.totalImages })}</p>
        </div>
      )}
      {stale && <p className="text-xs text-app-warning/80">{t('promptWizard.batch.planStale')}</p>}
      {sent && (
        <p role="status" className="text-xs text-app-muted">
          {sent.ok > 0 && t('promptWizard.batch.sent', { count: sent.ok })}{' '}
          {sent.failed > 0 && t('promptWizard.batch.partial', { count: sent.failed })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-app-danger">
          {t(`promptWizard.generate.error.${error}` as 'promptWizard.generate.error.http_error')}
        </p>
      )}
    </section>
  );
}
