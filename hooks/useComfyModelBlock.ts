import { useEffect, useState } from 'react';
import { isCustomProviderId } from '../packages/shared/src/customProviders';
import { getProviderManifest } from '../packages/shared/src/providers/registry';
import { checkCustomProviderModels } from '../services/studio-api/providers';
import type { GrokImagineGenerateBlock } from '../lib/grokImagineUiPolicy';
import { t } from '../lib/i18n';
import { createStudioEventStream } from '../services/studioEventSource';
import { COMFY_LAUNCHER_EVENT } from '../packages/shared/src/extensionApi/comfyLauncher';

/**
 * Answers that keep a ComfyUI provider from running until the user fixes the server. A job on a
 * server that does not answer fails before it queues, so Create says so first; an enabled launcher
 * extension adds Start ComfyUI next to it (API 1.6.0).
 */
const BLOCKING = new Set([
  'comfy_models_missing',
  'comfy_nodes_missing',
  'comfy_too_old',
  'comfy_not_running',
]);

/**
 * Create's block for a ComfyUI provider whose server lacks model files or nodes. It checks when
 * the provider is chosen and when the window gets focus again, and spends nothing.
 */
export function useComfyModelBlock(
  providerId: string | null | undefined,
): GrokImagineGenerateBlock | null {
  const [block, setBlock] = useState<{
    providerId: string;
    block: GrokImagineGenerateBlock | null;
  } | null>(null);
  const manifest = providerId ? getProviderManifest(providerId) : null;
  const local = Boolean(
    providerId && isCustomProviderId(providerId) && manifest?.runtimeKind === 'local_workflow',
  );
  useEffect(() => {
    if (!local || !providerId) return;
    let live = true;
    const run = () =>
      checkCustomProviderModels(providerId)
        .then((check) => {
          if (!live) return;
          const missing = check.models.filter((entry) => entry.state === 'missing').length;
          setBlock({
            providerId,
            block: BLOCKING.has(check.code)
              ? {
                  code: check.code,
                  message:
                    check.code === 'comfy_models_missing'
                      ? t('create.comfyModelsMissing', {
                          label: manifest?.label ?? providerId,
                          count: missing,
                        })
                      : check.code === 'comfy_not_running'
                        ? t('create.comfyNotRunning', { label: manifest?.label ?? providerId })
                        : check.message,
                }
              : null,
          });
        })
        .catch(() => live && setBlock({ providerId, block: null }));
    void run();
    window.addEventListener('focus', run);
    // A finished model download changes what ComfyUI lists; a started or stopped server, whether
    // it answers.
    const stream = createStudioEventStream();
    const off = stream.onEvent?.((event) => {
      const typed = event as { type?: string; payload?: { state?: string; providerId?: string } };
      if (
        (typed.type === 'comfy.models' &&
          typed.payload?.state === 'done' &&
          typed.payload.providerId === providerId) ||
        typed.type === COMFY_LAUNCHER_EVENT
      )
        void run();
    });
    return () => {
      live = false;
      window.removeEventListener('focus', run);
      off?.();
      stream.close();
    };
  }, [local, providerId, manifest?.label]);
  return local && block && block.providerId === providerId ? block.block : null;
}
