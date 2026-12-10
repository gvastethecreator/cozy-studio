import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconArrowRight as ArrowRight,
  IconCircleCheckFilled as CheckCircle2,
  IconExternalLink as OpenNewWindow,
  IconFolderFilled as Folder,
  IconRefresh as RefreshCw,
  IconServer as ServerIcon,
} from '@tabler/icons-react';
import React from 'react';
import type { OnboardingPrimaryAction } from '../../lib/onboardingPrimaryAction';
import {
  detectCloudSyncLibraryPath,
  type HealthResponse,
  type OnboardingProbe,
} from '../../packages/shared/src';
import {
  getEditableStudioSettings,
  updateEditableStudioSettings,
} from '../../services/studio-api/settings';
import {
  OnboardingSectionCard,
  OnboardingStatusPill,
  type OnboardingPillTone,
} from './OnboardingPrimitives';

/** Shows and edits the registered generated-images output folder when the local server is online. */
function ImagesFolderSubRow({ isOpen }: { isOpen: boolean }) {
  const [folder, setFolder] = React.useState<string | null | undefined>(undefined);
  const [draft, setDraft] = React.useState('');
  const [editing, setEditing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setError(null);
    setFolder(undefined);
    getEditableStudioSettings()
      .then((settings) => {
        if (!cancelled) setFolder(settings.outputDirectory);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : 'Could not read the images folder.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await updateEditableStudioSettings({ outputDirectory: draft.trim() || null });
      setFolder(saved.outputDirectory);
      setEditing(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Folder width={15} height={15} className="shrink-0 text-[color:var(--wb-muted)]" />
            <span className="text-sm font-semibold text-[color:var(--wb-ink)]">Images folder</span>
          </div>
          {editing ? (
            <Input
              className="mt-2 w-full bg-[color:var(--wb-panel)] font-mono text-sm"
              aria-label="Images folder"
              value={draft}
              placeholder="Absolute folder path"
              onChange={(event) => setDraft(event.target.value)}
            />
          ) : (
            <p className="mt-1 break-all font-mono text-xs leading-5 text-[color:var(--wb-muted)]">
              {folder === undefined
                ? error
                  ? 'Images folder unavailable.'
                  : 'Checking…'
                : (folder ?? 'Inside the Studio data folder, in its outputs folder.')}
            </p>
          )}
          {error ? (
            <p role="alert" className="mt-1.5 text-xs text-[color:var(--wb-danger)]">
              {error}
            </p>
          ) : null}
        </div>
        {editing ? (
          <div className="flex shrink-0 gap-2">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => setEditing(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              variant="default"
              size="sm"
              type="button"
              onClick={() => void save()}
              disabled={saving || !draft.trim()}
            >
              {saving ? 'Saving…' : 'Use this folder'}
            </Button>
          </div>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => {
              setDraft(folder ?? '');
              setEditing(true);
            }}
            disabled={folder === undefined && !error}
            className="shrink-0"
          >
            Change
          </Button>
        )}
      </div>
    </div>
  );
}

function resolveRuntimeStatus({
  offline,
  error,
  isChecking,
  isStartingAppServer,
  health,
  primaryAction,
}: {
  offline: boolean;
  error: string | null;
  isChecking: boolean;
  isStartingAppServer: boolean;
  health: HealthResponse | null;
  primaryAction: OnboardingPrimaryAction | null;
}): { tone: OnboardingPillTone; label: string } {
  if (offline) return { tone: 'error', label: 'Server offline' };
  if (error) return { tone: 'error', label: 'Connection issue' };
  if (isChecking && !health) return { tone: 'checking', label: 'Checking' };
  if (isStartingAppServer) return { tone: 'info', label: 'Starting' };
  if (primaryAction?.type === 'open_url' && primaryAction.cta === 'open_bun_install') {
    return { tone: 'error', label: 'Bun required' };
  }
  if (primaryAction?.type === 'in_app_setup') {
    return { tone: 'warning', label: 'Setup needed' };
  }
  if (health?.checks.libraryReady) return { tone: 'ready', label: 'Server online' };
  if (health) return { tone: 'warning', label: 'Needs attention' };
  return { tone: 'checking', label: 'Checking' };
}

/** Card 1: Studio Library folder, cloud-sync warning, runtime status pill, and setup/retry CTA. */
export function LibraryRuntimeCard({
  apiBase,
  isOpen,
  offline,
  error,
  isChecking,
  isStartingAppServer,
  isDesktopRuntime,
  health,
  probe,
  primaryAction,
  libraryPathDraft,
  setupBusy,
  canSubmitSetup,
  inAppSetupForm,
  onRefresh,
  onRunSetup,
  onPrimaryAction,
}: {
  apiBase: string;
  isOpen: boolean;
  offline: boolean;
  error: string | null;
  isChecking: boolean;
  isStartingAppServer: boolean;
  isDesktopRuntime: boolean;
  health: HealthResponse | null;
  probe: OnboardingProbe | null;
  primaryAction: OnboardingPrimaryAction | null;
  libraryPathDraft: string;
  setupBusy: boolean;
  canSubmitSetup: boolean;
  inAppSetupForm?: React.ReactNode;
  onRefresh: () => void;
  onRunSetup: () => void;
  onPrimaryAction: () => void;
}) {
  const runtimeStatus = resolveRuntimeStatus({
    offline,
    error,
    isChecking,
    isStartingAppServer,
    health,
    primaryAction,
  });

  const showInAppSetup = primaryAction?.type === 'in_app_setup';
  const needsBunInstall =
    primaryAction?.type === 'open_url' && primaryAction.cta === 'open_bun_install';
  const activeLibraryPath = (
    probe?.studioLibraryPath ||
    health?.libraryDir ||
    libraryPathDraft ||
    ''
  ).trim();
  const cloudSyncProvider = activeLibraryPath
    ? detectCloudSyncLibraryPath(activeLibraryPath)
    : null;
  const libraryReady = Boolean(probe?.facts.studioLibraryReady ?? health?.checks.libraryReady);
  const bootstrapReady = Boolean(
    probe?.facts.bootstrapConfigReady ?? health?.runtime.envLocalPresent,
  );
  const runtimeKindLabel = isDesktopRuntime ? 'Desktop runtime' : 'Web runtime';

  const headerAction =
    offline || error ? (
      <Button
        variant="default"
        size="sm"
        type="button"
        disabled={isChecking}
        onClick={onRefresh}
        className="gap-1.5"
      >
        <RefreshCw width={14} height={14} className={isChecking ? 'animate-spin' : undefined} />
        {isChecking ? 'Checking…' : 'Retry connection'}
      </Button>
    ) : needsBunInstall && primaryAction ? (
      <Button
        variant="default"
        size="sm"
        type="button"
        onClick={onPrimaryAction}
        className="gap-1.5"
      >
        {primaryAction.label}
        <OpenNewWindow width={14} height={14} />
      </Button>
    ) : showInAppSetup ? (
      <Button
        variant="default"
        size="sm"
        type="button"
        disabled={!canSubmitSetup || setupBusy}
        onClick={onRunSetup}
        className="gap-1.5"
      >
        {setupBusy ? 'Setting up…' : (primaryAction?.label ?? 'Set up Studio')}
        <ArrowRight width={14} height={14} />
      </Button>
    ) : null;

  return (
    <OnboardingSectionCard
      step={1}
      icon={<Folder width={18} height={18} />}
      title="Studio Library Folder & Runtime"
      subtitle="Local workspace storage, generated images destination, and local server health."
      status={runtimeStatus}
      headerAction={headerAction}
    >
      <div className="grid gap-3">
        {offline ? (
          <div
            className="rounded-[var(--wb-radius)] border p-3 text-sm leading-6"
            style={{
              color: 'var(--wb-danger)',
              borderColor: 'color-mix(in srgb, var(--wb-danger) 28%, transparent)',
              backgroundColor: 'color-mix(in srgb, var(--wb-danger) 8%, transparent)',
            }}
          >
            <p className="font-semibold">Local server is not answering at {apiBase}.</p>
            <p className="mt-1 text-[color:var(--wb-muted)]">
              Start Cozy Studio again or check the local backend, then press Retry connection.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wb-muted)]">
                  Library folder
                </span>
                <OnboardingStatusPill
                  tone={libraryReady ? 'ready' : 'warning'}
                  label={libraryReady ? 'Ready' : 'Needs setup'}
                />
              </div>
              <p className="mt-2 break-all font-mono text-xs leading-5 text-[color:var(--wb-ink)]">
                {activeLibraryPath || 'Folder not configured yet'}
              </p>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[color:var(--wb-muted)]">
                <CheckCircle2
                  width={13}
                  height={13}
                  className={
                    bootstrapReady
                      ? 'text-[color:var(--wb-success)]'
                      : 'text-[color:var(--wb-muted)]'
                  }
                />
                {bootstrapReady
                  ? 'Bootstrap configuration (.env.local) present'
                  : 'Bootstrap configuration pending'}
              </p>
            </div>

            <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wb-muted)]">
                  Local runtime
                </span>
                <OnboardingStatusPill tone={runtimeStatus.tone} label={runtimeKindLabel} />
              </div>
              <p className="mt-2 flex items-center gap-1.5 font-mono text-xs leading-5 text-[color:var(--wb-ink)]">
                <ServerIcon
                  width={13}
                  height={13}
                  className="shrink-0 text-[color:var(--wb-muted)]"
                />
                <span className="truncate">{apiBase}</span>
              </p>
              <p className="mt-1.5 text-xs text-[color:var(--wb-muted)]">
                {health?.runtime.bunVersion
                  ? `Bun runtime detected (${health.runtime.platform})`
                  : needsBunInstall
                    ? 'Bun runtime missing — install Bun to run local Studio tasks.'
                    : 'Local runtime metadata checks on connection.'}
              </p>
            </div>
          </div>
        )}

        {!showInAppSetup && cloudSyncProvider ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[var(--wb-radius)] border p-3 text-sm leading-5"
            style={{
              color: 'var(--wb-warning)',
              borderColor: 'color-mix(in srgb, var(--wb-warning) 30%, transparent)',
              backgroundColor: 'color-mix(in srgb, var(--wb-warning) 10%, transparent)',
            }}
          >
            <AlertTriangle width={16} height={16} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold">Cloud-synced folder detected ({cloudSyncProvider})</p>
              <p className="mt-0.5 text-xs text-[color:var(--wb-muted)]">
                SQLite databases and generated images can corrupt if synced continuously. Consider
                moving the Studio data folder to a local non-synced directory in Settings.
              </p>
            </div>
          </div>
        ) : null}

        {inAppSetupForm}

        {!offline ? <ImagesFolderSubRow isOpen={isOpen} /> : null}
      </div>
    </OnboardingSectionCard>
  );
}
