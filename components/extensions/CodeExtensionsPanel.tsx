import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconAlertTriangleFilled as Alert,
  IconPuzzleFilled as Puzzle,
  IconShieldCheckFilled as Shield,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ConfirmationModal } from '../ConfirmationModal';
import { useT, type TranslationKey } from '../../lib/i18n';
import { EmptyState } from '../EmptyState';
import { invalidateGenerationProviderReads } from '../../services/studio-api/providers';
import {
  refreshCodeExtensions,
  useCodeExtensionKeptData,
  useCodeExtensions,
} from '../../lib/codeExtensionState';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';
import { extensionWorkflowLabel } from '../../packages/shared/src/extensionApi/manifest';
import type { AvailableExtension } from '../../packages/shared/src/extensions';
import { installExtension, listAvailableExtensions } from '../../services/studio-api/extensions';
import {
  disableCodeExtension,
  enableCodeExtension,
  eraseCodeExtensionData,
  reloadCodeExtension,
  removeCodeExtension,
} from '../../services/studio-api/codeExtensions';
import { prefersReducedMotion } from '../../lib/motionPreference';
import {
  peekRequestedExtensionEntry,
  subscribeExtensionEntry,
  takeRequestedExtensionEntry,
} from '../../lib/studioSettingsDomains';
import { ExtensionRuntimeSection } from './ExtensionRuntimeSection';
import { ExtensionComfySection } from './ExtensionComfySection';
import { ExtensionSettingsPanel } from './ExtensionView';
import Tooltip from '../StudioTooltip';
import { forgetExtensionUi } from './hostRuntime';
import { PERMISSION_KEYS } from './permissionKeys';
import {
  ActiveExtensionKey,
  RetiredExtensionKeys,
  useExtensionKeys,
  type ExtensionKeyState,
} from './ExtensionProviderKeys';

// Settings → Extensions → Code extensions (ADR 0016): status, permissions, data size, the trust
// dialog behind Enable, Disable, Reload, Remove and Erase kept data.

const STATE_KEYS: Record<CodeExtensionListItem['state'], TranslationKey> = {
  disabled: 'extensions.state.disabled',
  needs_approval: 'extensions.state.needsApproval',
  blocked: 'extensions.state.blocked',
  enabled: 'extensions.state.enabled',
};

const ENTRY_FOCUS_MS = 6_000;

/** The extension entry another surface asked Settings to show; it clears after a few seconds. */
function useRequestedEntry() {
  const [id, setId] = useState<string | null>(() => peekRequestedExtensionEntry());
  useEffect(() => {
    takeRequestedExtensionEntry();
    const show = (next: string) => {
      takeRequestedExtensionEntry();
      setId(next);
    };
    return subscribeExtensionEntry((next) => show(next));
  }, []);
  useEffect(() => {
    if (!id) return;
    const timer = setTimeout(() => setId(null), ENTRY_FOCUS_MS);
    return () => clearTimeout(timer);
  }, [id]);
  return id;
}

/** Scrolls an entry into view once when it becomes the requested one. */
function useScrollWhenRequested(requested: boolean) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (requested)
      ref.current?.scrollIntoView({
        block: 'center',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
  }, [requested]);
  return ref;
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

function ProviderDestinations({
  review,
  keys,
}: {
  review: Extract<NonNullable<CodeExtensionListItem['providerReview']>, { status: 'review' }>;
  keys?: ExtensionKeyState;
}) {
  const { t } = useT();
  return (
    <section className="grid min-w-0 gap-(--space-2) text-xs text-[color:var(--wb-ink)]">
      <h3 className="font-semibold">
        {t(keys ? 'extensions.provider.approved' : 'extensions.provider.destinations')}
      </h3>
      {review.providers.map(({ descriptor, credentials }) => (
        <div
          key={descriptor.id}
          className="grid min-w-0 gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-(--space-3) [overflow-wrap:anywhere]"
        >
          <p>
            <strong>{descriptor.label}</strong>{' '}
            <code className="text-[color:var(--wb-muted)]">{descriptor.id}</code>
          </p>
          {credentials.map(({ slot, hosts, pathPrefixes, methods, inject }) => (
            <div
              key={slot}
              className="grid gap-1.5 border-t border-[color:var(--wb-line)] pt-(--space-2)"
            >
              <p>
                {t('extensions.provider.slot')} <code className="font-semibold">{slot}</code>
              </p>
              <ul className="grid gap-1">
                {hosts.map((host) => (
                  <li key={host}>
                    <code>
                      {methods.join(' · ')} https://{host}
                    </code>
                  </li>
                ))}
              </ul>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-(--space-3) gap-y-1">
                <dt className="text-[color:var(--wb-muted)]">{t('extensions.provider.paths')}</dt>
                <dd>
                  {pathPrefixes.map((path) => (
                    <code className="block" key={path}>
                      {path}
                    </code>
                  ))}
                </dd>
                <dt className="text-[color:var(--wb-muted)]">{t('extensions.provider.header')}</dt>
                <dd>
                  <code>
                    {inject.header}
                    {inject.header === 'Authorization' ? ' · Bearer' : ''}
                  </code>
                </dd>
              </dl>
              {keys && (
                <ActiveExtensionKey
                  state={keys}
                  providerId={descriptor.id}
                  slot={slot}
                  approvalId={review.approvalId}
                />
              )}
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

function TrustDialog({
  extension,
  onClose,
  onEnabled,
  onStale,
}: {
  extension: CodeExtensionListItem;
  onClose: () => void;
  onEnabled: () => void;
  onStale: () => void;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const review = extension.providerReview;
  const canEnable =
    !review ||
    (extension.official &&
      review.status === 'review' &&
      Boolean(review.approvalId) &&
      (extension.state === 'disabled' || extension.state === 'needs_approval'));
  const title = t(review ? 'extensions.provider.review' : 'extensions.trust.title', {
    name: extension.title,
  });
  const confirm = async () => {
    if (!canEnable || busy) return;
    setBusy(true);
    setError(null);
    try {
      await enableCodeExtension(
        extension,
        undefined,
        review?.status === 'review' ? review.approvalId : undefined,
      );
      onEnabled();
    } catch (reason) {
      if (review) onStale();
      else setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };
  const rows: [TranslationKey, string][] = [
    ['extensions.trust.publisher', extension.publisher],
    ['extensions.trust.version', extension.version],
    [
      'extensions.trust.source',
      extension.origin === 'dev'
        ? t('extensions.origin.devFolder', { folder: extension.sourceLabel })
        : extension.official
          ? t('extensions.origin.official')
          : t('extensions.origin.installed'),
    ],
  ];
  if (!review)
    rows.push(
      [
        'extensions.trust.runtime',
        extension.hasServer
          ? t('extensions.trust.runtimeYes')
          : extension.ui
            ? t('extensions.trust.runtimeNo')
            : t('extensions.trust.runtimeFiles'),
      ],
      [
        'extensions.trust.tools',
        extension.tools.length
          ? extension.tools.map((tool) => `${tool.name} (${tool.access})`).join(', ')
          : t('extensions.trust.noTools'),
      ],
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-label={title}
        className={`max-h-[90svh] w-full ${review ? 'max-w-2xl sm:max-w-2xl' : 'max-w-lg'} grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0`}
        data-extension-trust-dialog={extension.id}
      >
        <div className="flex items-start gap-3 border-b border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-6">
          <span className="grid size-11 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-warning-text/10 text-[color:var(--wb-warning)]">
            <Shield width={18} height={18} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-sm font-semibold text-[color:var(--wb-ink)]">
              {title}
            </DialogTitle>
            <DialogDescription className="mt-2 text-xs leading-relaxed text-[color:var(--wb-muted)]">
              {t(
                review
                  ? canEnable
                    ? 'extensions.provider.consent'
                    : 'extensions.provider.unavailable'
                  : 'extensions.trust.lead',
              )}
            </DialogDescription>
          </div>
        </div>
        <div className="grid min-h-0 gap-(--space-4) overflow-y-auto px-6 py-5">
          {review?.status === 'review' && <ProviderDestinations review={review} />}
          <dl className="grid grid-cols-[auto_1fr] gap-x-(--space-4) gap-y-(--space-2) text-xs">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-[color:var(--wb-muted)]">{t(label)}</dt>
                <dd className="min-w-0 break-words text-[color:var(--wb-ink)]">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-(--space-2)">
            <p className="text-xs font-semibold text-[color:var(--wb-ink)]">
              {t(review ? 'extensions.row.permissions' : 'extensions.trust.permissions')}
            </p>
            {extension.permissions.length ? (
              <ul className="grid gap-1.5">
                {extension.permissions.map((permission) => (
                  <li
                    key={permission}
                    className="flex gap-2 text-xs leading-relaxed text-[color:var(--wb-ink)]"
                  >
                    <code className="shrink-0 text-[color:var(--wb-muted)]">{permission}</code>
                    <span>{t(PERMISSION_KEYS[permission])}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[color:var(--wb-muted)]">
                {t('extensions.trust.noPermissions')}
              </p>
            )}
          </div>
          {canEnable && (
            <p className="flex gap-2 rounded-[var(--wb-radius)] bg-warning-text/10 p-(--space-3) text-xs leading-relaxed text-[color:var(--wb-ink)]">
              <Alert
                width={16}
                height={16}
                className="mt-0.5 shrink-0 text-[color:var(--wb-warning)]"
                aria-hidden="true"
              />
              {t('extensions.trust.warning')}
            </p>
          )}
          {error ? (
            <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
              {error}
            </p>
          ) : null}
        </div>
        <div className="flex justify-end gap-(--space-2) border-t border-[color:var(--wb-line)] px-6 py-4">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t(canEnable ? 'extensions.trust.cancel' : 'extensions.provider.close')}
          </Button>
          {canEnable && (
            <Button type="button" size="sm" disabled={busy} onClick={() => void confirm()}>
              {t('extensions.trust.enable')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ExtensionRow({
  extension,
  keys,
  requested,
  onTrust,
  onChanged,
}: {
  extension: CodeExtensionListItem;
  keys: ExtensionKeyState;
  requested: boolean;
  onTrust: () => void;
  onChanged: (error?: string) => void;
}) {
  const { t, language } = useT();
  const rowRef = useScrollWhenRequested(requested);
  const [confirm, setConfirm] = useState<'erase' | 'remove' | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      forgetExtensionUi(extension.id);
      onChanged();
    } catch (reason) {
      onChanged(errorText(reason));
    }
  };
  const enabled = extension.state === 'enabled';
  const review =
    extension.providerReview ??
    (extension.permissions.includes('providers.contribute')
      ? ({ status: 'invalid' } as const)
      : null);
  const reason = review
    ? review.status === 'review'
      ? extension.state === 'blocked' || !review.approvalId
        ? t('extensions.provider.unavailable')
        : null
      : t(
          review.status === 'invalid'
            ? 'extensions.provider.invalid'
            : 'extensions.provider.unverified',
        )
    : extension.reason;
  // Official extensions turn on with a switch and a short note; new permissions still need the
  // dialog. Any other source always goes through the trust dialog (ADR 0016 → Trust and signing).
  const inlineSwitch =
    !review &&
    extension.official &&
    (extension.state === 'enabled' || extension.state === 'disabled');
  const canDo = extension.permissions.length
    ? extension.permissions.map((permission) => t(PERMISSION_KEYS[permission])).join(' · ')
    : t('extensions.trust.noPermissions');
  return (
    <article
      ref={rowRef}
      data-code-extension={extension.id}
      data-state={extension.state}
      data-requested={requested || undefined}
      className={`grid gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-(--space-3) py-(--space-3) ${requested ? 'bg-[color:var(--accent-tint)]' : 'bg-[color:var(--wb-panel)]'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-(--space-3)">
        <div className="flex min-w-0 items-start gap-(--space-3)">
          <span
            aria-hidden="true"
            className="inline-grid size-8 shrink-0 place-items-center rounded-[calc(var(--wb-radius)+2px)] bg-[color:var(--accent-tint)] text-[color:var(--wb-ink)]"
          >
            <Puzzle width={17} height={17} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[color:var(--wb-ink)]">
              {extension.title}{' '}
              <span className="font-normal text-[color:var(--wb-muted)]">{extension.version}</span>
              {extension.official ? (
                <span
                  data-extension-official
                  className="ml-(--space-2) inline-flex items-center gap-1 rounded-full bg-[color:var(--accent-tint)] px-2 py-0.5 align-middle text-[10px] font-medium text-[color:var(--wb-ink)]"
                >
                  <Shield width={11} height={11} aria-hidden="true" />
                  {t('extensions.official.badge')}
                </span>
              ) : null}
            </p>
            <p className="text-[11px] text-[color:var(--wb-muted)]">
              {extension.id} ·{' '}
              {extension.origin === 'dev'
                ? t('extensions.origin.devFolder', { folder: extension.sourceLabel })
                : extension.official
                  ? t('extensions.origin.official')
                  : t('extensions.origin.installed')}
            </p>
          </div>
        </div>
        {inlineSwitch ? (
          <Switch
            aria-label={t('extensions.official.toggle', { name: extension.title })}
            checked={enabled}
            onCheckedChange={(next) =>
              void run(() =>
                next ? enableCodeExtension(extension) : disableCodeExtension(extension.id),
              )
            }
          />
        ) : (
          <span
            className="rounded-full border border-[color:var(--wb-line)] px-2 py-0.5 text-[11px] text-[color:var(--wb-ink)]"
            data-extension-state={extension.state}
          >
            {t(STATE_KEYS[extension.state])}
          </span>
        )}
      </div>
      {inlineSwitch && !enabled ? (
        <p data-extension-can className="text-xs text-[color:var(--wb-ink)]">
          {t('extensions.official.can', { list: canDo })}
        </p>
      ) : null}
      {extension.description ? (
        <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
          {extension.description}
        </p>
      ) : null}
      {reason ? <p className="text-xs text-[color:var(--wb-warning)]">{reason}</p> : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-(--space-3) gap-y-1 text-[11px]">
        <dt className="text-[color:var(--wb-muted)]">{t('extensions.row.permissions')}</dt>
        <dd className="text-[color:var(--wb-ink)]">
          {extension.permissions.length ? extension.permissions.join(', ') : '—'}
        </dd>
        <dt className="text-[color:var(--wb-muted)]">{t('extensions.row.process')}</dt>
        <dd className="text-[color:var(--wb-ink)]">
          {extension.hasServer
            ? t(`extensions.process.${extension.process}`)
            : extension.ui
              ? t('extensions.row.uiOnly')
              : t('extensions.row.filesOnly')}
        </dd>
        {extension.workflows.length ? (
          <>
            <dt className="text-[color:var(--wb-muted)]">{t('extensions.row.workflows')}</dt>
            <dd className="flex flex-wrap gap-1" data-extension-workflows>
              {extension.workflows.map((workflow) => {
                const label = extensionWorkflowLabel(workflow, language);
                return (
                  <Tooltip
                    key={workflow.recipeId}
                    content={
                      <span className="grid gap-1">
                        {label.description ? <span>{label.description}</span> : null}
                        <code className="text-[10px] opacity-75">{workflow.recipeId}</code>
                      </span>
                    }
                  >
                    <span
                      tabIndex={0}
                      data-extension-workflow={workflow.recipeId}
                      className="rounded-full bg-[color:var(--wb-well)] px-2 py-0.5 text-[color:var(--wb-ink)]"
                    >
                      {label.title}
                    </span>
                  </Tooltip>
                );
              })}
            </dd>
          </>
        ) : null}
        <dt className="text-[color:var(--wb-muted)]">{t('extensions.row.data')}</dt>
        <dd className="text-[color:var(--wb-ink)]">{formatBytes(extension.dataBytes)}</dd>
        {extension.lastError ? (
          <>
            <dt className="text-[color:var(--wb-muted)]">{t('extensions.row.lastError')}</dt>
            <dd className="break-words text-[color:var(--wb-danger)]">{extension.lastError}</dd>
          </>
        ) : null}
      </dl>
      {enabled && extension.hasRuntime ? (
        <ExtensionRuntimeSection extensionId={extension.id} extensionTitle={extension.title} />
      ) : null}
      {enabled && extension.permissions.includes('comfy.launch') ? (
        <ExtensionComfySection
          extensionId={extension.id}
          grantsOnly={Boolean(extension.settingsPanel && extension.ui)}
        />
      ) : null}
      {enabled && extension.settingsPanel && extension.ui ? (
        <ExtensionSettingsPanel extension={extension} />
      ) : null}
      {enabled && extension.official && review?.status === 'review' && review.approvalId ? (
        <ProviderDestinations review={review} keys={keys} />
      ) : null}
      <div className="flex flex-wrap gap-(--space-2)">
        {inlineSwitch || (review && review.status !== 'review') ? null : enabled ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => void run(() => disableCodeExtension(extension.id))}
          >
            {t('extensions.action.disable')}
          </Button>
        ) : (
          <Button
            type="button"
            size="xs"
            disabled={extension.state === 'blocked' && !review}
            onClick={onTrust}
          >
            {review || extension.state === 'needs_approval'
              ? t('extensions.action.review')
              : t('extensions.action.enable')}
          </Button>
        )}
        {enabled && extension.hasServer ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => void run(() => reloadCodeExtension(extension.id))}
          >
            {t('extensions.action.reload')}
          </Button>
        ) : null}
        {extension.dataBytes > 0 ? (
          <Button type="button" variant="secondary" size="xs" onClick={() => setConfirm('erase')}>
            {t('extensions.action.erase')}
          </Button>
        ) : null}
        {extension.origin === 'installed' ? (
          <Button type="button" variant="secondary" size="xs" onClick={() => setConfirm('remove')}>
            {t('extensions.action.remove')}
          </Button>
        ) : null}
      </div>
      <ConfirmationModal
        isOpen={confirm !== null}
        title={
          confirm === 'remove'
            ? t('extensions.confirm.removeTitle', { name: extension.title })
            : t('extensions.confirm.eraseTitle', { name: extension.title })
        }
        description={
          confirm === 'remove'
            ? t('extensions.confirm.removeDetail')
            : t('extensions.confirm.eraseDetail')
        }
        confirmLabel={
          confirm === 'remove' ? t('extensions.action.remove') : t('extensions.action.erase')
        }
        cancelLabel={t('extensions.trust.cancel')}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          const action = confirm;
          setConfirm(null);
          await run(() =>
            action === 'remove'
              ? removeCodeExtension(extension.id)
              : eraseCodeExtensionData(extension.id),
          );
        }}
      />
    </article>
  );
}

type InstallableCode = { sourceId: string; extension: AvailableExtension };

/** Code extensions the configured sources publish that are not installed or have an update. */
function useInstallableCodeExtensions() {
  const [items, setItems] = useState<InstallableCode[]>([]);
  const load = useCallback(async () => {
    try {
      const { sources } = await listAvailableExtensions();
      setItems(
        sources.flatMap((source) =>
          source.extensions
            .filter(
              (extension) =>
                extension.kind === 'code' &&
                (extension.installedVersion === null || extension.updateAvailable),
            )
            .map((extension) => ({ sourceId: source.id, extension })),
        ),
      );
    } catch {
      // No remote sources configured, or offline: nothing to offer.
      setItems([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { items, reload: load };
}

function AvailableEntry({
  requested,
  children,
  ...props
}: { requested: boolean; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useScrollWhenRequested(requested);
  return (
    <div
      ref={ref as React.RefObject<HTMLDivElement>}
      data-requested={requested || undefined}
      {...props}
    >
      {children}
    </div>
  );
}

function AvailableCodeExtensions({
  onChanged,
  requestedId,
}: {
  onChanged: (error?: string) => void;
  requestedId: string | null;
}) {
  const { t } = useT();
  const { items, reload } = useInstallableCodeExtensions();
  const [busy, setBusy] = useState<string | null>(null);
  if (items.length === 0) return null;
  const install = async ({ sourceId, extension }: InstallableCode) => {
    setBusy(extension.id);
    try {
      await installExtension(sourceId, extension.id);
      forgetExtensionUi(extension.id);
      onChanged();
    } catch (reason) {
      onChanged(errorText(reason));
    } finally {
      setBusy(null);
      void reload();
    }
  };
  return (
    <div className="grid gap-(--space-2)" data-available-code-extensions>
      <p className="text-xs font-semibold text-[color:var(--wb-ink)]">
        {t('extensions.available.title')}
      </p>
      <p className="text-xs text-[color:var(--wb-muted)]">{t('extensions.available.note')}</p>
      {items.map((item) => (
        <AvailableEntry
          key={`${item.sourceId}:${item.extension.id}`}
          requested={requestedId === item.extension.id}
          data-available-code-extension={item.extension.id}
          className={`flex flex-wrap items-center justify-between gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-(--space-3) py-(--space-2) text-xs ${requestedId === item.extension.id ? 'bg-[color:var(--accent-tint)]' : 'bg-[color:var(--wb-well)]'}`}
        >
          <span className="min-w-0 text-[color:var(--wb-ink)]">
            <span className="font-semibold">{item.extension.title}</span>{' '}
            <span className="text-[color:var(--wb-muted)]">
              {item.extension.version} · {item.extension.id}
            </span>
          </span>
          <Button
            type="button"
            size="xs"
            disabled={busy !== null}
            onClick={() => void install(item)}
          >
            {item.extension.updateAvailable
              ? t('extensions.available.update', { version: item.extension.version })
              : t('extensions.available.install')}
          </Button>
        </AvailableEntry>
      ))}
    </div>
  );
}

export function CodeExtensionsPanel({
  onRefreshProviders,
}: {
  onRefreshProviders?: () => void | Promise<void>;
}) {
  const { t } = useT();
  const extensions = useCodeExtensions();
  const keptData = useCodeExtensionKeptData();
  const [erasing, setErasing] = useState<string | null>(null);
  const [trusting, setTrusting] = useState<CodeExtensionListItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestedId = useRequestedEntry();
  const refreshProviders = () => {
    invalidateGenerationProviderReads();
    void onRefreshProviders?.();
  };
  const changed = (message?: string) => {
    setError(message ?? null);
    void refreshCodeExtensions();
    if (extensions.some((item) => item.providerReview)) refreshProviders();
  };
  const stale = () => {
    setTrusting(null);
    changed(t('extensions.provider.changed'));
  };
  const keys = useExtensionKeys(extensions, stale, refreshProviders);
  // Do not silently substitute a new approval under an open consent dialog.
  if (
    trusting?.providerReview &&
    !extensions.some(
      (item) =>
        item.id === trusting.id &&
        item.version === trusting.version &&
        item.state === trusting.state &&
        item.official === trusting.official &&
        item.providerReview?.status === 'review' &&
        trusting.providerReview?.status === 'review' &&
        item.providerReview.approvalId === trusting.providerReview.approvalId &&
        JSON.stringify(item.permissions) === JSON.stringify(trusting.permissions),
    )
  ) {
    setTrusting(null);
    setError(t('extensions.provider.changed'));
  }
  return (
    <section className="grid gap-(--space-3)" aria-label={t('settings.group.codeExtensions')}>
      <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
        {t('extensions.panel.lead')}
      </p>
      {error ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
      {extensions.length === 0 ? (
        <EmptyState
          role="status"
          size="compact"
          className="rounded-[var(--wb-radius)]"
          title={t('extensions.panel.empty')}
        />
      ) : (
        <div className="grid gap-(--space-3)">
          {extensions.map((extension) => (
            <ExtensionRow
              key={extension.id}
              extension={extension}
              keys={keys}
              requested={requestedId === extension.id}
              onTrust={() => setTrusting(extension)}
              onChanged={changed}
            />
          ))}
        </div>
      )}
      <RetiredExtensionKeys state={keys} />
      <AvailableCodeExtensions onChanged={changed} requestedId={requestedId} />
      {keptData.length ? (
        <div className="grid gap-(--space-2)">
          <p className="text-xs font-semibold text-[color:var(--wb-ink)]">
            {t('extensions.kept.title')}
          </p>
          {keptData.map((kept) => (
            <div
              key={kept.id}
              data-kept-extension-data={kept.id}
              className="flex flex-wrap items-center justify-between gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-(--space-3) py-(--space-2) text-xs"
            >
              <span className="text-[color:var(--wb-ink)]">
                {kept.id} · {formatBytes(kept.bytes)}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => setErasing(kept.id)}
              >
                {t('extensions.action.erase')}
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      <ConfirmationModal
        isOpen={erasing !== null}
        title={t('extensions.confirm.eraseTitle', { name: erasing ?? '' })}
        description={t('extensions.confirm.eraseDetail')}
        confirmLabel={t('extensions.action.erase')}
        cancelLabel={t('extensions.trust.cancel')}
        onClose={() => setErasing(null)}
        onConfirm={async () => {
          const id = erasing;
          setErasing(null);
          if (!id) return;
          try {
            await eraseCodeExtensionData(id);
            changed();
          } catch (reason) {
            changed(errorText(reason));
          }
        }}
      />
      {trusting ? (
        <TrustDialog
          extension={trusting}
          onStale={stale}
          onClose={() => setTrusting(null)}
          onEnabled={() => {
            setTrusting(null);
            changed();
          }}
        />
      ) : null}
    </section>
  );
}
