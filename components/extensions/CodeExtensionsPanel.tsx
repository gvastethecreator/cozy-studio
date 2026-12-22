import { localizedServerText } from '../../lib/serverText';
import { Fragment, lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import { IconChevronDown as Chevron } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { ConfirmationModal } from '../ConfirmationModal';
import WorkflowIcon from '../create/WorkflowIcon';
import { SettingsInfo } from '../settings/SettingsLayout';
import { ComfyIcon } from '../comfy/comfyParts';
import { WidgetNotice, WidgetRow } from '../shell/widgetParts';
import { formatBytes, useT } from '../../lib/i18n';
import { extensionIcon } from '../../lib/extensionIcons';
import { invalidateGenerationProviderReads } from '../../services/studio-api/providers';
import {
  currentCodeExtensions,
  enableReviewedExtension,
  extensionHash,
  refreshCodeExtensions,
  useCodeExtensionKeptData,
  useInvalidExtensionFolders,
  useCodeExtensions,
} from '../../lib/codeExtensionState';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';
import {
  extensionWorkflowLabel,
  localizeExtension,
} from '../../packages/shared/src/extensionApi/manifest';
import type { AvailableExtension } from '../../packages/shared/src/extensions';
import { installExtension, listAvailableExtensions } from '../../services/studio-api/extensions';
import {
  disableCodeExtension,
  eraseCodeExtensionData,
  reloadCodeExtension,
  removeCodeExtension,
} from '../../services/studio-api/codeExtensions';
import { prefersReducedMotion } from '../../lib/motionPreference';
import { requestStudioOpen } from '../../hooks/useStudioOpenRequest';
import {
  peekRequestedExtensionEntry,
  subscribeExtensionEntry,
  takeRequestedExtensionEntry,
} from '../../lib/studioSettingsDomains';
import {
  extensionOrigin,
  ExtensionTrustDialog,
  PermissionList,
  ProviderDestinations,
} from './ExtensionTrustDialog';
import { ExtensionRuntimeSection } from './ExtensionRuntimeSection';
import { ExtensionComfySection } from './ExtensionComfySection';
import { ExtensionSettingsPanel } from './ExtensionView';
import { forgetExtensionUi } from './hostRuntime';
import { PERMISSION_SHORT_KEYS } from './permissionKeys';
import {
  RetiredExtensionKeys,
  useExtensionKeys,
  type ExtensionKeyState,
} from './ExtensionProviderKeys';

const ComfyModelsDialog = lazy(() => import('../comfy/ComfyModelsDialog'));

/** A short state under the description. `ask` opens the row: an agent waits for an answer. */
export interface ExtensionNotice {
  text: string;
  tone: 'muted' | 'warning' | 'danger';
  ask?: boolean;
}

const NOTICE_DOTS: Record<ExtensionNotice['tone'], string> = {
  muted: 'bg-[color:var(--wb-muted)] opacity-75',
  warning: 'bg-[color:var(--wb-warning)]',
  danger: 'bg-[color:var(--wb-danger)]',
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

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

/**
 * One entry of the list, the same for every extension: icon, name, its main action, the switch and
 * the details, each in its own column. The description is a tooltip here and text in the details.
 */
function ListRow({
  icon,
  name,
  update,
  description,
  consent,
  notices = [],
  action,
  toggle,
  index,
  requested = false,
  open,
  onOpenChange,
  details,
  rowRef,
  ...data
}: {
  icon: React.ReactNode;
  name: string;
  /** A newer version, beside the name. */
  update?: React.ReactNode;
  description?: string | null;
  /** What turning it on allows, when the switch itself is the consent. */
  consent?: string;
  notices?: ExtensionNotice[];
  action?: React.ReactNode;
  toggle?: React.ReactNode;
  /** Its place in the group: the first line has no separator above it. */
  index: number;
  requested?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  details: React.ReactNode;
  rowRef?: React.Ref<HTMLElement>;
} & Record<`data-${string}`, string | undefined>) {
  const { t } = useT();
  const nameId = useId();
  const detailsId = useId();
  return (
    <>
      <article
        ref={rowRef}
        aria-labelledby={nameId}
        data-requested={requested || undefined}
        className={cn(
          '@container flex min-w-0 items-center border-t-(length:--wb-border-width) py-0.5',
          index === 0
            ? 'border-transparent'
            : index === 1
              ? 'border-[color:var(--wb-line)] @min-[44rem]/extensions:border-transparent'
              : 'border-[color:var(--wb-line)]',
        )}
        {...data}
      >
        {/* Narrow: the controls take a second line, so the name is never squeezed. */}
        <div
          className={cn(
            'grid min-h-11 min-w-0 flex-1 grid-cols-[2rem_minmax(0,1fr)_2.25rem_1.75rem] items-center gap-x-2 gap-y-1.5 rounded-[var(--wb-radius)] py-1 transition-colors duration-300 motion-reduce:transition-none @min-[22rem]:grid-cols-[2rem_minmax(0,1fr)_auto_2.25rem_1.75rem]',
            requested && 'bg-[color:var(--accent-tint)]',
          )}
        >
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center self-start rounded-[var(--wb-radius)] @min-[22rem]:self-center bg-[color-mix(in_srgb,var(--wb-ink)_9%,transparent)] text-[color:var(--wb-ink)] [&_svg]:size-[1.0625rem]"
          >
            {icon}
          </span>
          <div
            data-tooltip={description || undefined}
            className="col-span-3 grid min-w-0 gap-0.5 text-xs leading-snug text-[color:var(--wb-ink)] @min-[22rem]:col-span-1"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h4
                id={nameId}
                className="min-w-0 [overflow-wrap:anywhere] text-sm leading-snug font-medium"
              >
                {name}
              </h4>
              {update}
            </div>
            {consent ? (
              <p data-extension-can className="[overflow-wrap:anywhere]">
                {consent}
              </p>
            ) : null}
            {notices.map((notice) => (
              <p
                key={notice.text}
                role={notice.tone === 'danger' ? 'alert' : 'status'}
                className="flex items-start gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-[0.3125rem] size-1.5 shrink-0 rounded-full',
                    NOTICE_DOTS[notice.tone],
                  )}
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">{notice.text}</span>
              </p>
            ))}
          </div>
          <div className="col-span-2 flex @min-[22rem]:col-span-1 @min-[22rem]:justify-end">
            {action}
          </div>
          <div className="flex justify-end">{toggle}</div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-expanded={open}
            aria-controls={detailsId}
            aria-label={t('extensions.row.details', { name })}
            data-tooltip={t('extensions.row.details', { name })}
            onClick={() => onOpenChange(!open)}
          >
            <Chevron
              aria-hidden="true"
              className={cn(
                'transition-transform duration-200 motion-reduce:transition-none',
                open && 'rotate-180',
              )}
            />
          </Button>
        </div>
      </article>
      {/* A row of its own under the entry: the dense grid keeps the neighbour beside it. */}
      <div
        id={detailsId}
        role="region"
        aria-labelledby={nameId}
        inert={!open}
        className="col-span-full grid min-w-0 transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none"
        style={{ gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0 }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="mb-2 grid min-w-0 gap-(--space-3) rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] p-(--space-3) text-xs leading-relaxed [&>:first-child]:border-t-0 [&>:first-child]:pt-0">
            {description ? (
              <p className="text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">{description}</p>
            ) : null}
            {details}
          </div>
        </div>
      </div>
    </>
  );
}

/** What it may do beside the facts, side by side when they fit. */
function DetailColumns({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-x-(--space-6) gap-y-(--space-3) @min-[44rem]/extensions:grid-cols-2">
      {children}
    </div>
  );
}

function DetailFacts({ children }: { children: React.ReactNode }) {
  return (
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-4 gap-y-1.5">
      {children}
    </dl>
  );
}

function DetailPermissions(props: React.ComponentProps<typeof PermissionList>) {
  const { t } = useT();
  return (
    <section className="grid content-start gap-1.5">
      <h5 className="font-semibold text-[color:var(--wb-ink)]">
        {t('extensions.trust.permissions')}
      </h5>
      <PermissionList {...props} />
    </section>
  );
}

/** The name the rest of Studio shows. Only an official extension may rename itself this way. */
function extensionLabel(extension: CodeExtensionListItem, language: string) {
  if (!extension.official) return { name: extension.title, description: extension.description };
  const translated = language === 'en' || extension.labels?.es?.description;
  const workflow = extension.workflows.length === 1 ? extension.workflows[0] : undefined;
  const label = workflow ? extensionWorkflowLabel(workflow, language) : null;
  return {
    name:
      label?.title ??
      (language === 'es' ? extension.rail?.labels?.es : undefined) ??
      extension.rail?.labels?.en ??
      extension.title,
    description: translated ? extension.description : (label?.description ?? extension.description),
  };
}

function ExtensionGlyph({ extension }: { extension: CodeExtensionListItem }) {
  const workflow = extension.workflows[0];
  if (workflow) return <WorkflowIcon id={workflow.recipeId} icon={workflow.icon} />;
  if (extension.comfyLauncher) return <ComfyIcon size={18} />;
  const Icon = extensionIcon(extension);
  return <Icon width={18} height={18} />;
}

/** Null for an extension that adds no image provider; one without a description is invalid. */
function providerReview(extension: CodeExtensionListItem) {
  return (
    extension.providerReview ??
    (extension.permissions.includes('providers.contribute')
      ? ({ status: 'invalid' } as const)
      : null)
  );
}

/** Whether the user's consent is all that is missing. */
function canTurnOn(extension: CodeExtensionListItem) {
  const review = providerReview(extension);
  return (
    extension.state !== 'blocked' &&
    (!review || (review.status === 'review' && Boolean(review.approvalId)))
  );
}

/** What it may do in a few words. The details and the review have the full sentences. */
function permissionList(
  permissions: CodeExtensionListItem['permissions'],
  t: ReturnType<typeof useT>['t'],
  language: string,
) {
  return new Intl.ListFormat(language).format(
    permissions.map((permission) => t(PERMISSION_SHORT_KEYS[permission])),
  );
}

/** Why the row needs a look, in the order that matters. */
function extensionNotices({
  extension,
  reason,
  t,
  language,
}: {
  extension: CodeExtensionListItem;
  reason: string | null;
  t: ReturnType<typeof useT>['t'];
  language: string;
}) {
  const notices: ExtensionNotice[] = [];
  const added = extension.state === 'needs_approval' ? extension.newPermissions : [];
  if (added.length)
    notices.push({
      text: t('extensions.state.asksNew', { list: permissionList(added, t, language) }),
      tone: 'warning',
    });
  else if (extension.state === 'needs_approval' && !reason)
    notices.push({ text: t('extensions.state.needsApproval'), tone: 'warning' });
  const blocked = extension.state === 'blocked' ? t('extensions.state.blocked') : null;
  if (!added.length && (blocked || reason))
    notices.push({ text: [blocked, reason].filter(Boolean).join(' · '), tone: 'warning' });
  if (extension.lastError)
    notices.push({
      text: `${t('extensions.row.lastError')}: ${extension.lastError}`,
      tone: 'danger',
    });
  return notices;
}

function ExtensionFacts({ extension }: { extension: CodeExtensionListItem }) {
  const { t, language } = useT();
  return (
    <DetailFacts>
      <WidgetRow label={t('extensions.row.extension')} className="[overflow-wrap:anywhere]">
        {extension.title} {extension.version}{' '}
        <code className="text-[11px] text-[color:var(--wb-muted)]">{extension.id}</code>
      </WidgetRow>
      <WidgetRow label={t('extensions.trust.publisher')} className="[overflow-wrap:anywhere]">
        {extension.publisher}
      </WidgetRow>
      <WidgetRow label={t('extensions.trust.source')} className="[overflow-wrap:anywhere]">
        {extensionOrigin(extension, t)}
      </WidgetRow>
      {extension.workflows.length > 1 ? (
        <WidgetRow label={t('extensions.row.workflows')}>
          {extension.workflows
            .map((workflow) => extensionWorkflowLabel(workflow, language).title)
            .join(', ')}
        </WidgetRow>
      ) : null}
      <WidgetRow label={t('extensions.row.process')}>
        {extension.hasServer
          ? t(`extensions.process.${extension.process}`)
          : t(extension.ui ? 'extensions.row.uiOnly' : 'extensions.row.filesOnly')}
      </WidgetRow>
      {extension.dataBytes > 0 ? (
        <WidgetRow label={t('extensions.row.data')}>{formatBytes(extension.dataBytes)}</WidgetRow>
      ) : null}
    </DetailFacts>
  );
}

function ExtensionRow({
  extension,
  index,
  update,
  keys,
  requested,
  onTrust,
  onChanged,
  onOpenView,
}: {
  extension: CodeExtensionListItem;
  index: number;
  update?: React.ReactNode;
  keys: ExtensionKeyState;
  requested: boolean;
  onTrust: () => void;
  onChanged: (error?: string) => void | Promise<void>;
  onOpenView?: () => void;
}) {
  const { t, language } = useT();
  const rowRef = useScrollWhenRequested(requested);
  const [confirm, setConfirm] = useState<'erase' | 'remove' | null>(null);
  const [open, setOpen] = useState(requested);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [runtimeNotice, setRuntimeNotice] = useState<ExtensionNotice | null>(null);
  const [comfyNotice, setComfyNotice] = useState<ExtensionNotice | null>(null);
  const [modelsOpen, setModelsOpen] = useState(false);
  // An agent's question is answered in the details, so they open by themselves.
  const asked = Boolean(runtimeNotice?.ask || comfyNotice?.ask);
  useEffect(() => {
    if (requested || asked) setOpen(true);
  }, [requested, asked]);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      forgetExtensionUi(extension.id);
      await onChanged();
    } catch (reason) {
      setActionError(errorText(reason));
      await onChanged();
    } finally {
      setBusy(false);
    }
  };
  const enabled = extension.state === 'enabled';
  const review = providerReview(extension);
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
    : extension.reason && localizedServerText(extension.reasonText, extension.reason);
  // Turning an official extension on is its consent. Every other one, and an official editor that
  // reads source pixels, opens the review first: the switch moves only after the user accepts.
  const switchConsents =
    !review &&
    extension.official &&
    extension.state === 'disabled' &&
    !extension.permissions.includes('workflows.pixels');
  const mayTurnOn = canTurnOn(extension);
  const label = extensionLabel(extension, language);
  const notices = extensionNotices({
    extension,
    reason,
    t,
    language,
  });
  if (busy) notices.push({ text: t('extensions.action.working'), tone: 'muted' });
  if (actionError) notices.push({ text: actionError, tone: 'danger' });
  if (enabled) {
    // The open details ask the question themselves.
    for (const notice of [runtimeNotice, comfyNotice])
      if (notice && !(open && notice.ask)) notices.push(notice);
  }
  const hasSettings = Boolean(extension.settingsPanel && extension.ui);
  const workflow = extension.workflows[0];
  // Where the extension is used: its view, Create with its workflow, or the ComfyUI models it adds.
  const openIt = !enabled
    ? null
    : extension.rail && extension.ui
      ? () => {
          window.location.hash = extensionHash(extension.id);
          onOpenView?.();
        }
      : workflow
        ? () => {
            requestStudioOpen({ kind: 'workflow', recipeId: workflow.recipeId });
            onOpenView?.();
          }
        : extension.permissions.includes('providers.presets')
          ? () => setModelsOpen(true)
          : null;

  const reload =
    enabled && extension.hasServer ? (
      <Button
        type="button"
        variant="secondary"
        size="xs"
        disabled={busy}
        data-tooltip={t('extensions.action.reloadNote')}
        onClick={() => void run(() => reloadCodeExtension(extension.id))}
      >
        {t('extensions.action.reload')}
      </Button>
    ) : null;
  const stopped = extension.process === 'failed';
  const details = (
    <>
      {enabled && extension.hasRuntime ? (
        <ExtensionRuntimeSection
          extensionId={extension.id}
          extensionTitle={extension.title}
          onNotice={setRuntimeNotice}
        />
      ) : null}
      {enabled && extension.permissions.includes('comfy.launch') ? (
        <ExtensionComfySection
          extensionId={extension.id}
          grantsOnly={hasSettings}
          onNotice={setComfyNotice}
        />
      ) : null}
      {enabled && hasSettings ? (
        <OnFirstOpen open={open}>
          <ExtensionSettingsPanel extension={extension} />
        </OnFirstOpen>
      ) : null}
      {review?.status === 'review' && ((enabled && extension.official) || !mayTurnOn) ? (
        <ProviderDestinations
          review={review}
          keys={enabled && extension.official && review.approvalId ? keys : undefined}
        />
      ) : null}
      <DetailColumns>
        <DetailPermissions
          permissions={extension.permissions}
          added={extension.state === 'needs_approval' ? extension.newPermissions : []}
        />
        <ExtensionFacts extension={extension} />
      </DetailColumns>
      <div className="flex flex-wrap justify-end gap-(--space-2) empty:hidden">
        {!stopped ? reload : null}
        {extension.dataBytes > 0 ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={busy}
            onClick={() => setConfirm('erase')}
          >
            {t('extensions.action.erase')}
          </Button>
        ) : null}
        {extension.origin === 'installed' ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={busy}
            onClick={() => setConfirm('remove')}
          >
            {t('extensions.action.remove')}
          </Button>
        ) : null}
      </div>
    </>
  );

  return (
    <>
      <ListRow
        rowRef={rowRef}
        data-code-extension={extension.id}
        data-state={extension.state}
        index={index}
        requested={requested}
        icon={<ExtensionGlyph extension={extension} />}
        name={label.name}
        update={update}
        description={label.description}
        consent={
          !switchConsents
            ? undefined
            : extension.permissions.length
              ? t('extensions.official.can', {
                  list: permissionList(extension.permissions, t, language),
                })
              : t('extensions.official.canNothing')
        }
        notices={notices}
        open={open}
        onOpenChange={setOpen}
        details={details}
        action={
          extension.state === 'needs_approval' && mayTurnOn ? (
            <Button type="button" size="xs" disabled={busy} onClick={onTrust}>
              {extension.newPermissions.length ? (
                <>
                  <span className="@min-[22rem]:hidden">{t('extensions.action.review')}</span>
                  <span className="hidden @min-[22rem]:inline">
                    {t('extensions.action.reviewPermissions', {
                      count: extension.newPermissions.length,
                    })}
                  </span>
                </>
              ) : (
                t('extensions.action.review')
              )}
            </Button>
          ) : stopped && reload ? (
            reload
          ) : openIt ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('extensions.action.openNamed', { name: label.name })}
              data-tooltip={t('extensions.action.openNamed', { name: label.name })}
              onClick={openIt}
            >
              {t('extensions.action.open')}
            </Button>
          ) : null
        }
        toggle={
          <Switch
            size="sm"
            aria-label={t('extensions.official.toggle', { name: label.name })}
            checked={enabled}
            disabled={busy || (!enabled && !mayTurnOn)}
            onCheckedChange={(next) => {
              if (!next) void run(() => disableCodeExtension(extension.id));
              else if (switchConsents) void run(() => enableReviewedExtension(extension));
              else onTrust();
            }}
          />
        }
      />
      {modelsOpen ? (
        <Suspense fallback={null}>
          <ComfyModelsDialog onClose={() => setModelsOpen(false)} />
        </Suspense>
      ) : null}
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
    </>
  );
}

/** Loads its content on the first open and keeps it after that. */
function OnFirstOpen({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  return shown ? children : null;
}

type InstallableCode = { sourceId: string; source: string; extension: AvailableExtension };

/** What the configured sources publish that is not installed, or that has an update. */
function useInstallableCodeExtensions(
  onChanged: (error?: string) => void | Promise<void>,
  onInstalled: (extension: CodeExtensionListItem) => void,
) {
  const [items, setItems] = useState<InstallableCode[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const load = useCallback(async () => {
    setChecking(true);
    setFailure(null);
    try {
      const { sources } = await listAvailableExtensions();
      const errors = sources.filter((source) => source.error);
      if (errors.length)
        setFailure(errors.map((source) => source.label + ' · ' + source.error).join(' · '));
      setItems(
        sources.flatMap((source) =>
          source.extensions
            .filter(
              (extension) =>
                extension.kind === 'code' &&
                (extension.installedVersion === null || extension.updateAvailable),
            )
            .map((extension) => ({ sourceId: source.id, source: source.label, extension })),
        ),
      );
    } catch (reason) {
      setFailure(errorText(reason));
      setItems([]);
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => {
    // Starter downloads can finish after the first read, even when setup is skipped.
    void refreshCodeExtensions();
    void load();
  }, [load]);
  const install = async ({ sourceId, extension }: InstallableCode) => {
    setBusy(`${sourceId}:${extension.id}`);
    try {
      await installExtension(sourceId, extension.id);
      forgetExtensionUi(extension.id);
      await onChanged();
      const installed = (await currentCodeExtensions()).find((item) => item.id === extension.id);
      if (installed) onInstalled(installed);
    } catch (reason) {
      await onChanged(errorText(reason));
    } finally {
      setBusy(null);
      void load();
    }
  };
  return { items, busy, install, checking, failure, load };
}

function InstallButton({
  item,
  offers,
}: {
  item: InstallableCode;
  offers: ReturnType<typeof useInstallableCodeExtensions>;
}) {
  const { t } = useT();
  const installing = offers.busy === `${item.sourceId}:${item.extension.id}`;
  const update = item.extension.updateAvailable;
  const label = t('extensions.available.update', { version: item.extension.version });
  return (
    <Button
      type="button"
      size="xs"
      variant="secondary"
      className={
        update ? 'h-6 bg-[color:var(--accent-tint)] px-2 text-[11px] shadow-none' : undefined
      }
      aria-label={update && !installing ? label : undefined}
      data-tooltip={update ? label : undefined}
      disabled={offers.busy !== null || offers.checking}
      onClick={() => void offers.install(item)}
    >
      {installing
        ? t('settings.packs.installing')
        : t(update ? 'extensions.available.updateNow' : 'extensions.available.install')}
    </Button>
  );
}

function AvailableGlyph({ entry: { icon, workflowOffer } }: { entry: AvailableExtension }) {
  if (icon === 'comfy') return <ComfyIcon size={18} />;
  if (workflowOffer) return <WorkflowIcon id={workflowOffer.recipeIds[0]!} icon={icon ?? null} />;
  const Icon = extensionIcon({ rail: { icon } });
  return <Icon width={18} height={18} />;
}

function AvailableRow({
  item,
  index,
  offers,
  requested,
}: {
  item: InstallableCode;
  index: number;
  offers: ReturnType<typeof useInstallableCodeExtensions>;
  requested: boolean;
}) {
  const { t, language } = useT();
  const rowRef = useScrollWhenRequested(requested);
  const [open, setOpen] = useState(requested);
  useEffect(() => {
    if (requested) setOpen(true);
  }, [requested]);
  const { title, description } = localizeExtension(item.extension, language);
  const permissions = item.extension.workflowOffer?.permissions;
  return (
    <ListRow
      rowRef={rowRef}
      data-available-code-extension={item.extension.id}
      index={index}
      requested={requested}
      icon={<AvailableGlyph entry={item.extension} />}
      name={title}
      description={description}
      action={<InstallButton item={item} offers={offers} />}
      open={open}
      onOpenChange={setOpen}
      details={
        <DetailColumns>
          {permissions ? <DetailPermissions permissions={permissions} /> : null}
          <DetailFacts>
            <WidgetRow label={t('extensions.row.extension')} className="[overflow-wrap:anywhere]">
              {item.extension.title} {item.extension.version}{' '}
              <code className="text-[11px] text-[color:var(--wb-muted)]">{item.extension.id}</code>
            </WidgetRow>
            <WidgetRow label={t('extensions.trust.source')} className="[overflow-wrap:anywhere]">
              {item.source}
            </WidgetRow>
          </DetailFacts>
        </DetailColumns>
      }
    />
  );
}

const GROUPS = ['workflows', 'tools', 'providers'] as const;
type ExtensionGroup = (typeof GROUPS)[number];

/** What an extension adds decides its group: Create workflows, then image providers, else a tool. */
function extensionGroup(extension: CodeExtensionListItem): ExtensionGroup {
  if (extension.workflows.length) return 'workflows';
  return extension.permissions.some((permission) => permission.startsWith('providers.'))
    ? 'providers'
    : 'tools';
}

/** An entry a source publishes says less: its workflow offer, or the ComfyUI mark of its icon. */
function availableGroup({ workflowOffer, icon }: AvailableExtension): ExtensionGroup {
  return workflowOffer ? 'workflows' : icon === 'comfy' ? 'providers' : 'tools';
}

type ListEntry = { key: string; name: string; row: (index: number) => React.ReactNode };

/** One card of rows, in two columns when they fit. Without a title it holds what needs approval. */
function GroupCard({
  title,
  tip,
  label,
  entries,
  columns = true,
}: {
  title?: string;
  tip?: string;
  label: string;
  entries: ListEntry[];
  columns?: boolean;
}) {
  return (
    <section className="settings-group" aria-label={label}>
      {title ? (
        <header className="settings-group-header">
          <h3>
            {title}{' '}
            <span className="ml-1 text-xs font-normal text-[color:var(--wb-muted)] tabular-nums">
              {entries.length}
            </span>
          </h3>
          {tip ? <SettingsInfo text={tip} label={title} /> : null}
        </header>
      ) : null}
      <div className="settings-group-body">
        <div
          className={cn(
            'grid min-w-0 grid-flow-row-dense gap-x-(--space-6)',
            columns && '@min-[44rem]/extensions:grid-cols-2',
          )}
        >
          {entries.map((entry, index) => (
            <Fragment key={entry.key}>{entry.row(index)}</Fragment>
          ))}
        </div>
      </div>
    </section>
  );
}

export function CodeExtensionsPanel({
  onRefreshProviders,
  onOpenView,
}: {
  onRefreshProviders?: () => void | Promise<void>;
  /** An extension's view or its workflow opens behind Settings, so Settings closes. */
  onOpenView?: () => void;
}) {
  const { t, language } = useT();
  const extensions = useCodeExtensions();
  const keptData = useCodeExtensionKeptData();
  const invalid = useInvalidExtensionFolders();
  const [erasing, setErasing] = useState<string | null>(null);
  const [trusting, setTrusting] = useState<CodeExtensionListItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestedId = useRequestedEntry();
  const refreshProviders = () => {
    invalidateGenerationProviderReads();
    void onRefreshProviders?.();
  };
  const changed = async (message?: string) => {
    setError(message ?? null);
    await refreshCodeExtensions();
    if (extensions.some((item) => item.providerReview)) refreshProviders();
  };
  // Install continues to the consent. What Studio cannot enable keeps its reason in the row.
  const offers = useInstallableCodeExtensions(changed, (extension) => {
    if (extension.state !== 'enabled' && canTurnOn(extension)) setTrusting(extension);
  });
  const stale = () => {
    setTrusting(null);
    void changed(t('extensions.provider.changed'));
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

  const byName = (left: ListEntry, right: ListEntry) =>
    left.name.localeCompare(right.name, language);
  const installed = extensions.map((extension) => {
    const update = offers.items.find(
      (item) => item.extension.id === extension.id && item.extension.updateAvailable,
    );
    return {
      key: extension.id,
      name: extensionLabel(extension, language).name,
      // What waits for an answer goes first, out of its group.
      group: extension.state === 'needs_approval' ? null : extensionGroup(extension),
      row: (index: number) => (
        <ExtensionRow
          extension={extension}
          index={index}
          update={update ? <InstallButton item={update} offers={offers} /> : null}
          keys={keys}
          requested={requestedId === extension.id}
          onTrust={() => setTrusting(extension)}
          onChanged={changed}
          onOpenView={onOpenView}
        />
      ),
    };
  });
  const available = offers.items
    .filter((item) => !extensions.some((extension) => extension.id === item.extension.id))
    .map((item) => ({
      key: `${item.sourceId}:${item.extension.id}`,
      name: localizeExtension(item.extension, language).title,
      group: availableGroup(item.extension),
      row: (index: number) => (
        <AvailableRow
          item={item}
          index={index}
          offers={offers}
          requested={requestedId === item.extension.id}
        />
      ),
    }));
  const waiting = installed.filter((entry) => entry.group === null).sort(byName);
  const groups = GROUPS.map((group) => ({
    group,
    entries: [
      ...installed.filter((entry) => entry.group === group).sort(byName),
      ...available.filter((entry) => entry.group === group).sort(byName),
    ],
  })).filter(({ entries }) => entries.length);

  return (
    <div
      className="@container/extensions grid min-w-0 gap-(--space-6)"
      data-settings-group="extensions.code"
      data-settings-row="codeExtensions"
    >
      {invalid.length ? (
        <WidgetNotice tone="warning">
          <details className="text-xs">
            <summary className="cursor-pointer font-medium">
              {t('extensions.invalidFolders', { count: invalid.length })}
            </summary>
            <ul className="mt-2 grid gap-1">
              {invalid.map(({ folder, issues }) => (
                <li key={folder}>
                  <code>{folder}</code> · {issues.join(' · ')}
                </li>
              ))}
            </ul>
          </details>
        </WidgetNotice>
      ) : null}
      {error ? (
        <WidgetNotice tone="danger" alert>
          <span className="text-xs">{error}</span>
        </WidgetNotice>
      ) : null}
      {waiting.length ? (
        <GroupCard
          label={t('extensions.state.needsApproval')}
          entries={waiting}
          columns={waiting.length > 1}
        />
      ) : null}
      {groups.map(({ group, entries }, index) => (
        <GroupCard
          key={group}
          title={t(`extensions.group.${group}`)}
          tip={index === 0 ? t('settings.tip.codeExtensions') : undefined}
          label={t(`extensions.group.${group}`)}
          entries={entries}
        />
      ))}
      {!waiting.length && !groups.length && !offers.checking ? (
        <p role="status" className="py-(--space-4) text-xs text-[color:var(--wb-muted)]">
          {t('settings.modules.empty')}
        </p>
      ) : null}
      <RetiredExtensionKeys state={keys} />
      {offers.checking ? (
        <p role="status" className="text-xs studio-muted">
          {t('settings.packs.checking')}
        </p>
      ) : offers.failure ? (
        <WidgetNotice tone="danger" alert>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              {t('extensions.available.title')} · {offers.failure}
            </span>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={offers.busy !== null}
              onClick={() => void offers.load()}
            >
              {t('viewer.retry')}
            </Button>
          </div>
        </WidgetNotice>
      ) : null}
      {keptData.length ? (
        <div className="grid gap-(--space-2) border-t border-[color:var(--wb-line)] pt-(--space-4)">
          <p className="text-sm font-semibold text-[color:var(--wb-ink)]">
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
            await changed();
          } catch (reason) {
            await changed(errorText(reason));
          }
        }}
      />
      {trusting ? (
        <ExtensionTrustDialog
          extension={trusting}
          onStale={stale}
          onClose={() => setTrusting(null)}
          onEnabled={() => {
            setTrusting(null);
            void changed();
          }}
        />
      ) : null}
    </div>
  );
}
