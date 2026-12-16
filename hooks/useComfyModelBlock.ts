import { useEffect, useRef, useState } from 'react';
import {
  isCustomProviderId,
  isLoopbackHost,
  resolveComfyChoices,
  type ComfyWorkflowControlValues,
} from '../packages/shared/src/customProviders';
import { getProviderManifest } from '../packages/shared/src/providers/registry';
import {
  checkCustomProviderModels,
  listCustomProviders,
  type ComfyProviderCheckView,
} from '../services/studio-api/providers';
import { getComfyLauncher } from '../services/studio-api/comfyLauncher';
import type { GrokImagineGenerateBlock } from '../lib/grokImagineUiPolicy';
import { t } from '../lib/i18n';
import { createStudioEventStream } from '../services/studioEventSource';
import { COMFY_LAUNCHER_EVENT } from '../packages/shared/src/extensionApi/comfyLauncher';
import { localizedServerText } from '../lib/serverText';
import { recheckComfyServer, refreshComfyServer, useComfyServer } from './useComfyServer';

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

const comfyOffBlock = (starting = false): GrokImagineGenerateBlock => ({
  code: 'comfy_not_running',
  ...(starting
    ? { message: t('create.comfyStartingLine') }
    : { message: t('server.detail.comfy.off'), short: t('create.comfyOff') }),
});

/**
 * Create's block for a ComfyUI provider whose server is off or lacks model files or nodes. `off` is
 * the readiness every surface shares. It checks when the provider is chosen, when the server goes on
 * or off and when the window gets focus again, and spends nothing.
 */
export function useComfyModelBlock(
  providerId: string | null | undefined,
  values?: ComfyWorkflowControlValues,
  off = false,
) {
  const comfyServer = useComfyServer();
  const starting = comfyServer?.launcher?.starting;
  const sharedIncomplete = useRef(false);
  const incomplete = Boolean(providerId && comfyServer?.incompleteProviders?.includes(providerId));
  useEffect(() => {
    sharedIncomplete.current = incomplete;
  }, [incomplete]);
  const recheck = useRef<(() => void) | null>(null);
  const sharedOff = useRef(off);
  const afterStart = useRef<((id: string, url: string, handle: string | null) => void) | null>(
    null,
  );
  const [block, setBlock] = useState<{
    providerId: string;
    block: GrokImagineGenerateBlock | null;
    check?: ComfyProviderCheckView;
  } | null>(null);
  const manifest = providerId ? getProviderManifest(providerId) : null;
  const choiceKeys = manifest?.workflowControls
    ?.filter((control) => control.type === 'choice')
    .map((control) => control.key)
    .join(',');
  const local = Boolean(
    providerId && isCustomProviderId(providerId) && manifest?.runtimeKind === 'local_workflow',
  );
  useEffect(() => {
    if (!local || !providerId) return;
    let revision = 0;
    let launched: URL | null = null;
    let ownedHandle: string | null = null;
    const run = async (launcherChanged = false) => {
      const current = ++revision;
      try {
        if (launcherChanged && launched && ownedHandle) {
          const { launcher } = await getComfyLauncher();
          if (current !== revision) return;
          if (!launcher?.servers.some((server) => server.handle === ownedHandle)) launched = null;
        }
        // A busy default port can put the launcher on another port. Jobs must still use
        // the saved provider address (ADR 0017), even if a different server answers there.
        if (launched) {
          const { providers } = await listCustomProviders();
          if (current !== revision) return;
          const saved = providers.find(({ descriptor }) => descriptor.id === providerId);
          const address = saved && new URL(saved.descriptor.baseUrl);
          if (
            !address ||
            !isLoopbackHost(address.hostname) ||
            address.protocol !== launched.protocol ||
            address.port !== launched.port
          ) {
            setBlock({
              providerId,
              block: {
                code: 'comfy_address_mismatch',
                message: t('create.comfyAddressMismatch', {
                  label: manifest?.label ?? providerId,
                  url: launched.origin,
                }),
              },
            });
            return;
          }
        }
        const check = await checkCustomProviderModels(providerId);
        if (current !== revision) return;
        if (check.code !== 'comfy_not_running') launched = null;
        if ((check.code === 'comfy_not_running') !== sharedOff.current) recheckComfyServer();
        else if (
          check.code !== 'comfy_not_running' &&
          BLOCKING.has(check.code) !== sharedIncomplete.current
        )
          refreshComfyServer(true);
        setBlock({
          providerId,
          check,
          block: BLOCKING.has(check.code)
            ? check.code === 'comfy_not_running'
              ? comfyOffBlock()
              : {
                  code: check.code,
                  message: localizedServerText(check.messageText, check.message),
                }
            : null,
        });
      } catch {
        // Keep a known block if the server cannot verify the selected provider.
      }
    };
    afterStart.current = (id, url, handle) => {
      if (id !== providerId) return;
      const endpoint = new URL(url);
      if (endpoint.protocol === 'http:' && isLoopbackHost(endpoint.hostname)) launched = endpoint;
      ownedHandle = handle;
      void run();
    };
    const refresh = () => void run();
    recheck.current = refresh;
    refresh();
    window.addEventListener('focus', refresh);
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
        void run(typed.type === COMFY_LAUNCHER_EVENT);
    });
    return () => {
      revision++;
      afterStart.current = null;
      recheck.current = null;
      window.removeEventListener('focus', refresh);
      off?.();
      stream.close();
    };
  }, [local, providerId, manifest?.label, manifest?.readiness.activeDetail, choiceKeys]);
  useEffect(() => {
    if (sharedOff.current === off) return;
    sharedOff.current = off;
    recheck.current?.();
  }, [off]);
  const current = local && block?.providerId === providerId ? block : null;
  const check = current?.check;
  let issue = current?.block ?? null;
  if (check && (check.code === 'ready' || check.code === 'comfy_models_missing')) {
    const { invalid, missing } = resolveComfyChoices(check, manifest?.workflowControls, values);
    issue = invalid
      ? {
          code: 'comfy_choice_invalid',
          message: t('create.comfyChoiceInvalid', { label: invalid.label }),
        }
      : missing.length
        ? {
            code: 'comfy_models_missing',
            message: t('create.comfyModelsMissing', {
              label: manifest?.label ?? current.providerId,
              count: missing.length,
            }),
            short: t('create.comfyModelsMissingShort', { count: missing.length }),
          }
        : null;
  }
  if ((off && issue?.code !== 'comfy_address_mismatch') || issue?.code === 'comfy_not_running')
    issue = comfyOffBlock(starting);
  return {
    block: issue,
    choices: check?.choices,
    onComfyStarted: (url: string, handle: string | null) => {
      if (providerId) afterStart.current?.(providerId, url, handle);
    },
  };
}
