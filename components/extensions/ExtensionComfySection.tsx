import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { IconChevronDown, IconX as Revoke } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SettingsInfo } from '../settings/SettingsLayout';
import { useExtensionTitle } from '../../lib/codeExtensionState';
import { useT } from '../../lib/i18n';
import {
  COMFY_LAUNCHER_EVENT,
  type ComfyLaunchGrantRequest,
  type ComfyLaunchStateResponse,
} from '../../packages/shared/src/extensionApi/comfyLauncher';
import {
  answerComfyLaunchRequest,
  getComfyLaunchState,
  getComfyLauncher,
  revokeComfyLaunchGrant,
  startComfyLauncher,
  stopComfyLauncherStart,
} from '../../services/studio-api/comfyLauncher';
import { createStudioEventStream } from '../../services/studioEventSource';
import type { ExtensionNotice } from './CodeExtensionsPanel';
import { ComfyLaunchGrantCard } from './ComfyLaunchGrantCard';

// Settings → Extensions → the ComfyUI launcher of one enabled extension with `comfy.launch`
// (Extension API 1.6.0): its pending grant card, the installs it may start (Revoke) and the servers
// Studio started for it. Core has no Start button here; the extension's own page has it.

const MUTED = 'text-[color:var(--wb-muted)]';
const INK = 'text-[color:var(--wb-ink)]';
const LIST =
  'grid min-w-0 divide-y divide-[color:var(--wb-line)] rounded-[var(--wb-radius)] border border-[color:var(--wb-line)]';
const ROW =
  'flex min-w-0 flex-wrap items-center gap-x-(--space-2) gap-y-1 px-(--space-3) py-(--space-2)';
/** A status chip: tinted fill, no colored border. */
const CHIP_RUNNING =
  'border-transparent bg-[color:color-mix(in_oklab,var(--wb-success)_18%,transparent)] text-[color:var(--wb-ink)]';
const CHIP_IDLE = 'border-transparent bg-[color:var(--wb-line)] text-[color:var(--wb-muted)]';

export function ExtensionComfySection({
  extensionId,
  grantsOnly = false,
  onNotice,
}: {
  extensionId: string;
  grantsOnly?: boolean;
  /** What the closed row says while a start waits for the user's answer. */
  onNotice?: (notice: ExtensionNotice | null) => void;
}) {
  const { t } = useT();
  const extensionTitle = useExtensionTitle();
  const headingId = useId();
  const [state, setState] = useState<ComfyLaunchStateResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const actionSequence = useRef(0);

  const load = useCallback(() => {
    const sequence = ++requestSequence.current;
    getComfyLaunchState().then(
      (next) => {
        if (sequence === requestSequence.current) setState(next);
      },
      (reason: unknown) => {
        if (sequence === requestSequence.current)
          setError(reason instanceof Error ? reason.message : String(reason));
      },
    );
  }, []);
  useEffect(() => {
    setBusy(false);
    load();
    const stream = createStudioEventStream();
    const off = stream.onEvent?.((event) => {
      const typed = event as { type?: string; payload?: { extensionId?: string } };
      if (typed.type === COMFY_LAUNCHER_EVENT && typed.payload?.extensionId === extensionId) load();
    });
    return () => {
      requestSequence.current++;
      actionSequence.current++;
      off?.();
      stream.close();
    };
  }, [extensionId, load]);

  const act = async (action: () => Promise<ComfyLaunchStateResponse>) => {
    const sequence = ++actionSequence.current;
    requestSequence.current++;
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      if (sequence !== actionSequence.current) return true;
      // Launcher events during the action may still carry the unanswered request.
      requestSequence.current++;
      setError(null);
      setState(next);
      return true;
    } catch (reason) {
      if (sequence === actionSequence.current)
        setError(reason instanceof Error ? reason.message : String(reason));
      return false;
    } finally {
      if (sequence === actionSequence.current) setBusy(false);
    }
  };
  const answer = async (request: ComfyLaunchGrantRequest, allow: boolean) => {
    if (!(await act(() => answerComfyLaunchRequest(request.id, allow))) || !allow) return;
    // The start that asked for permission continues, without a second click. How it goes, and why it
    // failed, shows where every start does.
    const launcher = await getComfyLauncher().catch(() => null);
    if (launcher?.launcher?.extensionId === request.extensionId)
      await startComfyLauncher(request.installId).catch(() => undefined);
  };

  const pending = state?.requests.find((entry) => entry.extensionId === extensionId);
  const question = pending
    ? t('comfyLaunch.grant.ask', {
        extension: extensionTitle(pending.extensionId, pending.extensionTitle),
        label: pending.label,
      })
    : null;
  useEffect(() => {
    onNotice?.(question ? { text: question, tone: 'warning', ask: true } : null);
  }, [onNotice, question]);

  if (!state) return null;
  const mine = state.extensions.find((entry) => entry.extensionId === extensionId);
  const request = pending ?? null;
  const grants = mine?.grants ?? [];
  const servers = mine?.servers ?? [];
  const title = t(grantsOnly ? 'comfyLaunch.section.allowed' : 'comfyLaunch.section.title');
  if (grantsOnly && !request && !grants.length && !error) return null;
  const cancelStart = mine?.starting ? (
    <Button
      type="button"
      variant="secondary"
      size="xs"
      data-tooltip={t('comfyLaunch.stopStart')}
      onClick={() => void stopComfyLauncherStart().then(load, load)}
    >
      {t('comfyLaunch.cancelStart')}
    </Button>
  ) : null;

  return (
    <section
      data-extension-comfy={extensionId}
      {...(grantsOnly ? { 'aria-label': title } : { 'aria-labelledby': headingId })}
      className="grid min-w-0 gap-(--space-2) border-t border-[color:var(--wb-line)] pt-(--space-3)"
    >
      {grantsOnly ? (
        // The extension's own panel shows the start; only Studio can cancel it.
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-(--space-2) empty:hidden">
          {grants.length ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {title} ({grants.length})
              <IconChevronDown aria-hidden="true" className={expanded ? 'rotate-180' : undefined} />
            </Button>
          ) : null}
          {cancelStart}
        </div>
      ) : (
        <header className="flex min-w-0 flex-wrap items-center gap-(--space-2)">
          <h4 id={headingId} className={`text-sm font-semibold ${INK}`}>
            {title}
          </h4>
          <SettingsInfo label={title} text={t('comfyLaunch.section.info')} />
          <Badge className={servers.length ? CHIP_RUNNING : CHIP_IDLE}>
            {servers.length
              ? t('comfyLaunch.section.running', { count: servers.length })
              : t('comfyLaunch.section.stopped')}
          </Badge>
        </header>
      )}

      <ComfyLaunchGrantCard
        request={request}
        busy={busy}
        onAnswer={(card, allow) => void answer(card, allow)}
      />

      {cancelStart && !grantsOnly ? (
        <div className="flex min-w-0 flex-wrap items-center gap-(--space-2)">
          <p role="status" className={`text-xs ${INK}`}>
            {t('create.comfyStarting')}
          </p>
          {cancelStart}
        </div>
      ) : null}

      {grantsOnly && !(expanded && grants.length) ? null : grants.length ? (
        <ul className={LIST} aria-label={t('comfyLaunch.section.allowed')}>
          {grants.map((grant) => {
            const server = servers.find((entry) => entry.installId === grant.installId);
            return (
              <li key={grant.installId} className={ROW} data-comfy-grant-install={grant.installId}>
                <span className={`min-w-0 text-xs font-medium ${INK}`}>{grant.label}</span>
                {server && !grantsOnly ? (
                  <Badge className={CHIP_RUNNING} data-tooltip={server.url}>
                    {t('comfyLaunch.section.runningAt', { url: server.url.replace('http://', '') })}
                  </Badge>
                ) : null}
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="ml-auto"
                  disabled={busy}
                  aria-label={t('comfyLaunch.section.revoke', { label: grant.label })}
                  data-tooltip={t('comfyLaunch.section.revokeNote')}
                  onClick={() =>
                    void act(() => revokeComfyLaunchGrant(extensionId, grant.installId))
                  }
                >
                  <Revoke aria-hidden="true" />
                </Button>
                {grant.root ? (
                  <code
                    className={`min-w-0 basis-full truncate text-[11px] ${MUTED}`}
                    data-tooltip={grant.root}
                  >
                    {grant.root}
                  </code>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={`text-xs ${MUTED}`}>{t('comfyLaunch.section.none')}</p>
      )}
      {error ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
    </section>
  );
}
