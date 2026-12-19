import { useLayoutEffect, useRef, useState } from 'react';
import { useLatestRef } from '../../hooks/useLatestRef';
import { localizedChatgptUsage } from '../../lib/chatgptUsageCopy';
import { t } from '../../lib/i18n';
import { getChatgptUsage, getAntigravityUsageStatus } from '../../services/studio-api/providers';
import { getLocalCodexSession } from '../../services/studio-api/codex';

import type { GenerationProviderId } from '../../packages/shared/src';
import type {
  ImageGenerationConfig,
  GenerationExecutionOutcome,
  GeneratedImageWithConfig,
} from '../../types';
export interface WorkflowQueueProps {
  config: ImageGenerationConfig;
  activeProviderId?: GenerationProviderId | null;
  images?: GeneratedImageWithConfig[];
  isGenerating: boolean;
  onGenerate: (
    prompt: string,
    overrides: Partial<ImageGenerationConfig>,
    options: {
      preventModal: boolean;
      useCurrentAttachments: boolean;
      suppressSuccessToast: boolean;
    },
  ) => void | Promise<GenerationExecutionOutcome | void>;
}
async function checkWindow(provider: WorkflowQueueProps['activeProviderId']) {
  if (provider === 'chatgpt' || provider === 'codex') {
    const usage =
      provider === 'chatgpt' ? await getChatgptUsage() : (await getLocalCodexSession()).usageStatus;
    // Stop automatic runs at the window boundary, before a switch to paid credits.
    if (usage.state === 'unknown') throw new Error(t('usageCopy.unknownUsage'));
    if (usage.state !== 'window')
      throw new Error(localizedChatgptUsage(usage, 'stop').line ?? t('usageCopy.limitReached'));
  } else if (provider === 'antigravity') {
    const usage = await getAntigravityUsageStatus({ force: true });
    if (usage.tightestPercentLeft === null) throw new Error(t('usageCopy.unknownUsage'));
    if (usage.tightestPercentLeft <= 0) throw new Error(t('usageCopy.limitReached'));
  }
}

interface QueueOptions<R> extends WorkflowQueueProps {
  run: R | null;
  prepare: () => Promise<R>;
  apply: (run: R) => void;
  select: (id: string) => void;
  blocked: string | null;
  error: (value: string | null) => void;
}
export function useWorkflowQueue<R extends { id: string }>(
  options: QueueOptions<R>,
  recipe: string,
) {
  const latest = useLatestRef(options);
  const control = useRef<{ stop: boolean } | null>(null);
  const [phase, setPhase] = useState<'running' | 'stopping' | 'compose' | 'qa' | null>(null);
  const [attempt, setAttempt] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useLayoutEffect(
    () => () => {
      control.current = null;
    },
    [],
  );

  function stop() {
    if (control.current) {
      control.current.stop = true;
      setPhase('stopping');
    }
  }

  async function start(
    process: (
      run: R,
      control: {
        alive: () => boolean;
        stopped: () => boolean;
        select: (id: string | null) => void;
        images: () => GeneratedImageWithConfig[];
        setPhase: (phase: 'compose' | 'qa') => void;
        send: (
          prompt: string,
          config: Partial<ImageGenerationConfig>,
        ) => Promise<GenerationExecutionOutcome | void>;
      },
    ) => Promise<void>,
  ) {
    if (control.current || options.isGenerating) return;
    const token = { stop: false };
    control.current = token;
    const alive = () => control.current === token;
    const stopped = () =>
      !alive() || token.stop || latest.current.activeProviderId !== options.activeProviderId;

    const { activeProviderId: provider, config } = options;
    let current: string | null = null;
    setPhase('running');
    setFailed(null);
    options.error(null);
    try {
      const initial = options.run ?? (await options.prepare());
      if (!alive()) return;
      if (!options.run) options.apply(initial);
      const execute = () =>
        process(initial, {
          alive,
          stopped,
          setPhase,
          images: () => latest.current.images ?? [],
          select(id) {
            current = id;
            setAttempt(id);
            if (id) options.select(id);
          },
          async send(prompt, overrides) {
            if (stopped()) return;
            if (latest.current.blocked) throw new Error(latest.current.blocked);
            await checkWindow(provider);
            if (stopped()) return;
            if (latest.current.blocked) throw new Error(latest.current.blocked);
            if (!provider) throw new Error(t('recipe.queue.chooseProvider'));
            // One batch requestId per handoff. Lost acknowledgements belong to the pipeline.
            return latest.current.onGenerate(
              prompt,
              {
                ...overrides,
                recipeId: recipe,
                wildcardMode:
                  config.wildcardMode === 'everyCombination' ? 'perImage' : config.wildcardMode,
              },
              { preventModal: true, useCurrentAttachments: false, suppressSuccessToast: true },
            );
          },
        });
      if (navigator.locks)
        await navigator.locks.request(
          recipe + ':' + initial.id,
          { ifAvailable: true },
          async (lock) => {
            if (!lock)
              throw new Error(
                t(
                  'recipe.queue.otherTab',
                ),
              );
            if (!stopped()) await execute();
          },
        );
      else if (!stopped()) await execute();
    } catch (error) {
      if (alive()) {
        setFailed(current);
        options.error(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (alive()) {
        control.current = null;
        setPhase(null);
        setAttempt(null);
      }
    }
  }
  return { phase, attempt, failed, start, stop };
}
