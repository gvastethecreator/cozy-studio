import { useMemo, useState } from 'react';
import { IconList as List, IconX as Xmark } from '@tabler/icons-react';
import { useT } from '../../../lib/i18n';
import { openStudioSettings } from '../../../lib/studioSettingsDomains';
import { requestStudioOpen } from '../../../hooks/useStudioOpenRequest';
import { COZY_ASPECT_RATIOS, isCozyLinkSettled } from '../domain/integrations/cozy';
import {
  MAX_BATCH_ITEMS,
  MAX_IMAGES_PER_ITEM,
  type BatchGenerationItem,
  type BatchGenerationPlan,
} from '../domain/generation/batch';
import { isVideoGenerationPrompt } from '../domain/analysis/promptPresentation';
import { useCozyBatch } from '../hooks/useCozyBatch';
import {
  describeBatchFailure,
  receiptsOf,
  retryReceipts,
  useCozyStore,
  useSessionProvider,
  type BatchBlocker,
  type BatchFailure,
} from '../store/cozyStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { Session } from '../types';
import { Button } from './ui/Button';
import { Select } from './ui/Form';

type Translate = ReturnType<typeof useT>['t'];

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

/**
 * What the batch would send: the selected prompts and pieces. A selected piece without a prompt
 * is not sent; its name goes to `empty`, so the bar can say why.
 */
function selectedBatchItems(
  session: Session,
  count: number,
  providerId?: string,
): { items: BatchGenerationItem[]; names: Record<string, string>; empty: string[] } {
  const names: Record<string, string> = {};
  const empty: string[] = [];
  const aspectRatio = sessionAspectRatio(session);
  const items: BatchGenerationItem[] = [];
  for (const result of session.results) {
    const prompt = (result.contentT2I || result.content || '').trim();
    if (!result.isSelected || isVideoGenerationPrompt(result)) continue;
    if (!prompt) {
      empty.push(result.title);
      continue;
    }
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
    if (!element.selected) continue;
    if (!element.prompt.trim()) {
      empty.push(element.label);
      continue;
    }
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
  return { items, names, empty };
}

/** The cause in words. Shared by the bar and every prompt card. */
export function batchBlockerMessage(t: Translate, blocker: BatchBlocker): string {
  switch (blocker.code) {
    case 'studio_checking':
      return t('promptWizard.generate.checking');
    case 'studio_unavailable':
      return t('promptWizard.generate.error.unavailable');
    case 'nothing_selected':
      return t('promptWizard.batch.blocked.nothing');
    case 'no_prompt':
      return blocker.names.length
        ? t('promptWizard.batch.blocked.noPrompt', {
            count: blocker.names.length,
            names: blocker.names.join(', '),
          })
        : t('promptWizard.generate.blocked.noPrompt');
    case 'too_many':
      return t('promptWizard.batch.blocked.tooMany', { max: blocker.max });
    case 'busy':
      return t('promptWizard.generate.blocked.busy');
    case 'provider_missing':
      return t('promptWizard.provider.missing');
    case 'provider_sign_in':
      return t('promptWizard.provider.signIn', { name: blocker.provider });
    case 'provider_setup':
      return t('promptWizard.provider.setup', { name: blocker.provider });
  }
}

/** The cause, with a way out when the fix is in Cozy's Settings. */
export function BatchBlockerText({ blocker }: { blocker: BatchBlocker }) {
  const { t } = useT();
  const settings = blocker.code === 'provider_sign_in' || blocker.code === 'provider_setup';
  return (
    <p role="status" className="min-w-0 text-xs leading-relaxed text-app-warning">
      {batchBlockerMessage(t, blocker)}
      {settings && (
        <>
          {' '}
          <button
            type="button"
            onClick={() => openStudioSettings('providers')}
            className="font-semibold text-app-accent underline underline-offset-2"
          >
            {t('promptWizard.provider.openSettings')}
          </button>
        </>
      )}
    </p>
  );
}

export function BatchFailureText({ failure }: { failure: BatchFailure }) {
  const { t } = useT();
  if (failure.kind === 'blocked') return <BatchBlockerText blocker={failure.blocker} />;
  return (
    <p role="alert" className="text-xs leading-relaxed text-app-danger">
      {failure.kind === 'save'
        ? t('promptWizard.generate.error.save')
        : t(`promptWizard.generate.error.${failure.code}`)}
    </p>
  );
}

/** "1 prompt + 2 pieces = 3 images", with "× N" when each gets more than one. */
function imageEquation(t: Translate, prompts: number, pieces: number, each: number) {
  const parts = [
    prompts ? t('promptWizard.batch.prompts', { count: prompts }) : null,
    pieces ? t('promptWizard.batch.pieces', { count: pieces }) : null,
  ]
    .filter(Boolean)
    .join(' + ');
  const images = t('promptWizard.batch.images', { count: (prompts + pieces) * each });
  return each > 1
    ? t('promptWizard.batch.equationEach', { parts, each, images })
    : t('promptWizard.batch.equation', { parts, images });
}

/**
 * "Generate N of each" over the selected prompts and pieces, with the plan first. It is
 * the session's one provider control and mounts the receipt monitor.
 */
export function BatchGenerateBar() {
  const { t } = useT();
  const session = useCurrentSession();
  useCozyBatch(session);
  const {
    providers,
    provider,
    blocker: providerCause,
    setProvider,
  } = useSessionProvider(session?.id);
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState<'plan' | 'send' | 'retry' | null>(null);
  const [failure, setFailure] = useState<BatchFailure | null>(null);
  const [planned, setPlanned] = useState<{ signature: string; plan: BatchGenerationPlan } | null>(
    null,
  );
  const [sent, setSent] = useState<{ ok: number; failed: number } | null>(null);
  const [open, setOpen] = useState(false);

  const providerId = provider?.providerId;
  const { items, names, empty } = useMemo(
    () =>
      session
        ? selectedBatchItems(session, count, providerId)
        : { items: [], names: {}, empty: [] },
    [session, count, providerId],
  );
  const signature = JSON.stringify(
    items.map((item) => [item.key, item.prompt, item.count, item.providerId]),
  );
  const plan = planned?.signature === signature ? planned.plan : null;
  const stale = planned !== null && planned.signature !== signature;

  const unconfirmed = useMemo(
    () =>
      session
        ? receiptsOf(session).filter(
            ({ link }) =>
              !link.batchId && link.status === 'unknown' && link.lastError?.code !== 'conflict',
          )
        : [],
    [session],
  );

  if (!session || (!session.results.length && !session.elements?.length && !unconfirmed.length))
    return null;

  const cause: BatchBlocker | null = empty.length
    ? { code: 'no_prompt', names: empty }
    : !items.length
      ? { code: 'nothing_selected' }
      : items.length > MAX_BATCH_ITEMS
        ? { code: 'too_many', max: MAX_BATCH_ITEMS }
        : providerCause;
  const causeText = cause ? batchBlockerMessage(t, cause) : undefined;

  const run = async (name: 'plan' | 'send' | 'retry', action: () => Promise<void>) => {
    if (busy) return;
    setBusy(name);
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure(describeBatchFailure(error));
      setOpen(true);
    } finally {
      setBusy(null);
    }
  };

  const checkPlan = () =>
    run('plan', async () => {
      setSent(null);
      const result = await useCozyStore.getState().planBatch(items);
      setPlanned({ signature, plan: result });
      setOpen(true);
    });

  const send = () =>
    run('send', async () => {
      const receipt = await useCozyStore.getState().generateBatch(items);
      const failed = receipt.items.filter((item) => !item.link.batchId).length;
      setSent({ ok: receipt.items.length - failed, failed });
      setPlanned(null);
      setOpen(true);
    });

  const retry = () =>
    run('retry', async () => {
      await retryReceipts(unconfirmed);
    });

  const batchIds = receiptsOf(session)
    .filter(({ link }) => link.batchId && !isCozyLinkSettled(link))
    .map(({ link }) => link.batchId!);
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const prompts = items.filter((item) => item.target.kind === 'result').length;
  const providerName = (id: string) =>
    providers.find((candidate) => candidate.providerId === id)?.label ?? id;
  const floating = open && Boolean(plan || stale || sent || failure);

  return (
    <section
      aria-label={t('promptWizard.batch.region')}
      className="sticky bottom-0 z-[60] border-t border-app-line bg-app-surface px-3 py-2 shadow-2xl"
    >
      {floating && (
        // The plan floats over the content above the bar and never pushes it.
        <div
          role="dialog"
          aria-label={t('promptWizard.batch.planTitle')}
          className="absolute right-3 bottom-full mb-2 max-h-[50vh] w-[min(28rem,calc(100%-1.5rem))] space-y-1 overflow-y-auto rounded-xl border border-app-line bg-app-surface p-3 text-xs text-app-text shadow-2xl"
        >
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 font-semibold">
              {plan ? t('promptWizard.batch.planTitle') : t('promptWizard.batch.region')}
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('promptWizard.batch.close')}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-app-muted hover:bg-app-inset hover:text-app-text"
            >
              <Xmark className="h-4 w-4" />
            </button>
          </div>
          {plan && (
            <>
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
              <p className="font-semibold">
                {imageEquation(t, prompts, items.length - prompts, count)}
              </p>
            </>
          )}
          {stale && <p className="text-app-warning/80">{t('promptWizard.batch.planStale')}</p>}
          {sent && (
            <p role="status" className="text-app-muted">
              {sent.ok > 0 && t('promptWizard.batch.sent', { count: sent.ok })}{' '}
              {sent.failed > 0 && t('promptWizard.batch.partial', { count: sent.failed })}
            </p>
          )}
          {failure && <BatchFailureText failure={failure} />}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          {cause ? (
            <BatchBlockerText blocker={cause} />
          ) : (
            <p className="text-xs text-app-text">
              {imageEquation(t, prompts, items.length - prompts, count)}
            </p>
          )}
        </div>
        {items.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-app-muted">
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
              className="min-h-11 w-16 rounded-lg border border-app-line bg-app-inset px-2 text-sm text-app-text"
            />
          </label>
        )}
        {providers.length > 0 && (
          <div className="flex items-center gap-2 text-xs text-app-muted">
            {t('promptWizard.batch.provider')}
            <Select
              aria-label={t('promptWizard.batch.provider')}
              value={providerId ?? ''}
              onValueChange={setProvider}
              disabled={Boolean(busy)}
              className="min-h-11 max-w-48"
              containerClassName="min-w-0"
              options={providers.map((option) => ({
                value: option.providerId,
                label:
                  option.state === 'ready'
                    ? option.label
                    : t(
                        option.state === 'sign_in'
                          ? 'promptWizard.provider.optionSignIn'
                          : 'promptWizard.generate.providerNotSetUp',
                        { name: option.label },
                      ),
              }))}
            />
          </div>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          onClick={() => void checkPlan()}
          isLoading={busy === 'plan'}
          disabled={Boolean(busy) || Boolean(cause)}
          title={causeText}
        >
          {busy === 'plan' ? t('promptWizard.batch.planning') : t('promptWizard.batch.plan')}
        </Button>
        <Button
          type="button"
          size="sm"
          className="min-h-11"
          onClick={() => void send()}
          isLoading={busy === 'send'}
          disabled={Boolean(busy) || Boolean(cause) || !plan}
          title={causeText ?? (plan ? undefined : t('promptWizard.batch.planFirst'))}
        >
          {busy === 'send'
            ? t('promptWizard.batch.sending')
            : t('promptWizard.batch.generate', { count: total })}
        </Button>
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
    </section>
  );
}
