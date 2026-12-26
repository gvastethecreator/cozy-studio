import React, { Component, useEffect, useState, type ReactNode } from 'react';
import { IconAlertTriangleFilled, IconPuzzleFilled } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { CozyLoader } from '../CozyMascot';
import { ReviewPanel } from './ReviewPanel';
import { useT } from '../../lib/i18n';
import {
  closeExtensionDock,
  parseExtensionHash,
  refreshCodeExtensions,
  useExtensionDock,
  useCodeExtensions,
  useExtensionHandoff,
} from '../../lib/codeExtensionState';
import { openStudioSettings, openStudioSettingsExtension } from '../../lib/studioSettingsDomains';
import type {
  CodeExtensionListItem,
  ExtensionComponent,
  ExtensionUiParts,
  ExtensionPromptActionProps,
  ExtensionViewProps,
} from '../../packages/shared/src/extensionApi/api';
import {
  disableCodeExtension,
  reloadCodeExtension,
} from '../../services/studio-api/codeExtensions';
import { forgetExtensionUi, loadExtensionUi } from './hostRuntime';
import { GenerationReviewHost } from './GenerationReview';
import { LibrarySaveHost } from './LibrarySaveDialog';

// A code extension's rail view (ADR 0016). It loads on first visit inside an error boundary: a
// crash shows an error card with Reload and Disable, never a blank Studio.

export function ExtensionCard({
  tone = 'info',
  title,
  detail,
  children,
}: {
  tone?: 'info' | 'error';
  title: string;
  detail?: string | null;
  children?: ReactNode;
}) {
  const Icon = tone === 'error' ? IconAlertTriangleFilled : IconPuzzleFilled;
  return (
    <div className="grid h-full place-items-center p-(--space-6)">
      <section
        role={tone === 'error' ? 'alert' : 'status'}
        data-extension-card={tone}
        className="grid max-w-md gap-(--space-3) rounded-[var(--wb-radius)] border border-border bg-[color:var(--wb-panel)] p-(--space-4)"
      >
        <div className="flex items-center gap-(--space-2) text-sm font-semibold text-[color:var(--wb-ink)]">
          <Icon
            width={18}
            height={18}
            aria-hidden="true"
            className={tone === 'error' ? 'text-[color:var(--wb-danger)]' : undefined}
          />
          {title}
        </div>
        {detail ? (
          <p className="text-xs leading-relaxed break-words text-[color:var(--wb-muted)]">
            {detail}
          </p>
        ) : null}
        {children ? <div className="flex flex-wrap gap-(--space-2)">{children}</div> : null}
      </section>
    </div>
  );
}

export class ExtensionErrorBoundary extends Component<
  { renderError: (error: Error) => ReactNode; children: ReactNode },
  { error: Error | null }
> {
  override state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    return this.state.error ? this.props.renderError(this.state.error) : this.props.children;
  }
}

export function useExtensionUi(extension: CodeExtensionListItem | undefined) {
  const enabled = extension?.state === 'enabled' && extension.ui !== null;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    parts: ExtensionUiParts | null;
    error: string | null;
  } | null>(null);
  if (!enabled && loaded) setLoaded(null);
  const loadKey = extension ? `${extension.id}@${extension.version}#${attempt}` : '';

  useEffect(() => {
    if (!extension || !enabled) return;
    let cancelled = false;
    loadExtensionUi(extension).then(
      (parts) => {
        if (!cancelled) setLoaded({ key: loadKey, parts, error: null });
      },
      (error: unknown) => {
        if (!cancelled)
          setLoaded({
            key: loadKey,
            parts: null,
            error: error instanceof Error ? error.message : String(error),
          });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadKey, enabled, extension]);

  const reset = () => {
    setLoaded(null);
    setAttempt((value) => value + 1);
  };
  return { loaded: enabled && loaded?.key === loadKey ? loaded : null, enabled, loadKey, reset };
}

type PromptProps = Omit<ExtensionPromptActionProps, 'openSettings'>;

function PromptAction({ extension, ...props }: PromptProps & { extension: CodeExtensionListItem }) {
  const { loaded, loadKey } = useExtensionUi(extension);
  const Action = loaded?.parts?.promptAction as React.FC<ExtensionPromptActionProps> | undefined;
  if (!Action) return null;
  return (
    <ExtensionErrorBoundary key={loadKey} renderError={() => null}>
      <Action {...props} openSettings={() => openStudioSettingsExtension(extension.id)} />
    </ExtensionErrorBoundary>
  );
}

export function ExtensionPromptActions(props: PromptProps) {
  return useCodeExtensions()
    .filter((ext) => ext.state === 'enabled' && ext.promptAction && ext.ui)
    .map((extension) => <PromptAction key={extension.id} extension={extension} {...props} />);
}

export function ExtensionSettingsPanel({ extension }: { extension: CodeExtensionListItem }) {
  const { t } = useT();
  const { loaded, loadKey, reset } = useExtensionUi(extension);
  const retry = () => {
    forgetExtensionUi(extension.id);
    reset();
  };
  const name = extension.title;
  if (!loaded) return <p role="status">{t('extensions.view.loading', { name })}</p>;
  const Panel = loaded.parts?.settingsPanel as React.FC | undefined;
  const failed = () => (
    <div role="alert" className="flex flex-wrap items-center gap-(--space-2)">
      {t('extensions.view.loadFailed', { name })}
      <Button type="button" variant="secondary" size="sm" onClick={retry}>
        {t('extensions.view.reload')}
      </Button>
    </div>
  );
  return Panel ? (
    <ExtensionErrorBoundary key={loadKey} renderError={failed}>
      <Panel />
    </ExtensionErrorBoundary>
  ) : (
    failed()
  );
}

function subscribeHash(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}
export function ExtensionView({
  extensionId,
  active,
  selectedImageIds,
}: {
  extensionId: string;
  active: boolean;
  selectedImageIds?: readonly string[];
}) {
  const dock = useExtensionDock();
  const isDock = selectedImageIds !== undefined;
  const hash = React.useSyncExternalStore(subscribeHash, () => window.location.hash);
  const route = React.useMemo(() => parseExtensionHash(hash), [hash]);
  const link = !isDock && route?.view === 'ext/' + extensionId ? route.link : undefined;
  const { t } = useT();
  const extensions = useCodeExtensions();
  const mainHandoff = useExtensionHandoff(extensionId);
  const handoff = isDock ? dock?.handoff : link?.project || link?.session ? undefined : mainHandoff;
  const ownsDialogs = active && (isDock || dock?.extensionId !== extensionId);
  const extension = extensions.find((item) => item.id === extensionId);
  const { loaded, enabled, loadKey, reset } = useExtensionUi(extension);
  const reload = async () => {
    await reloadCodeExtension(extensionId).catch(() => undefined);
    await refreshCodeExtensions();
    forgetExtensionUi(extensionId);
    reset();
  };
  const disable = async () => {
    await disableCodeExtension(extensionId).catch(() => undefined);
    forgetExtensionUi(extensionId);
    await refreshCodeExtensions();
  };
  const errorActions = (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => void reload()}>
        {t('extensions.view.reload')}
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={() => void disable()}>
        {t('extensions.view.disable')}
      </Button>
    </>
  );

  if (!extension || !enabled)
    return (
      <ExtensionCard
        title={
          extension
            ? t('extensions.view.off', { name: extension.title })
            : t('extensions.view.missing')
        }
        detail={t('extensions.view.offDetail')}
      >
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => openStudioSettings('extensions')}
        >
          {t('extensions.view.openSettings')}
        </Button>
      </ExtensionCard>
    );
  if (!loaded)
    return (
      <div className="grid h-full place-items-center">
        <CozyLoader
          size={24}
          role="status"
          aria-label={t('extensions.view.loading', { name: extension.title })}
        />
      </div>
    );
  const Main = loaded.parts?.views?.[isDock ? 'dock' : 'main'] as
    | ExtensionComponent<ExtensionViewProps>
    | undefined;
  if (loaded.error || !Main)
    return (
      <ExtensionCard
        tone="error"
        title={t('extensions.view.loadFailed', { name: extension.title })}
        detail={loaded.error ?? t('extensions.view.noView')}
      >
        {errorActions}
      </ExtensionCard>
    );
  return (
    <ReviewPanel
      className={
        isDock ? 'relative min-h-0 flex-1 overflow-auto' : 'relative h-full min-h-0 overflow-auto'
      }
      data-extension-view={extension.id}
    >
      <ExtensionErrorBoundary
        key={loadKey}
        renderError={(error) => (
          <ExtensionCard
            tone="error"
            title={t('extensions.view.crashed', { name: extension.title })}
            detail={error.message}
          >
            {errorActions}
          </ExtensionCard>
        )}
      >
        {React.createElement(Main as React.FC<ExtensionViewProps>, {
          active,
          ...(isDock ? { selectedImageIds, close: closeExtensionDock } : { link }),
          ...(handoff ? { handoff } : {}),
        })}
      </ExtensionErrorBoundary>
      {ownsDialogs && extension.permissions.includes('generation.submit') && (
        <GenerationReviewHost key={`review:${loadKey}`} extensionId={extension.id} />
      )}
      {ownsDialogs && <LibrarySaveHost extensionId={extension.id} />}
    </ReviewPanel>
  );
}

export default ExtensionView;
