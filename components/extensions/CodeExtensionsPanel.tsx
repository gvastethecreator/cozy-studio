import { localizedServerText } from '../../lib/serverText';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  IconChevronDown as Chevron,
  IconMicroscope as Microscope,
  IconPuzzleFilled as Puzzle,
  IconShieldCheckFilled as Shield,
} from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { ConfirmationModal } from '../ConfirmationModal';
import WorkflowIcon from '../create/WorkflowIcon';
import { ComfyIcon } from '../comfy/comfyParts';
import { SettingsInfo } from '../settings/SettingsLayout';
import { WidgetNotice, WidgetRow, WidgetRows } from '../shell/widgetParts';
import { formatBytes, useT } from '../../lib/i18n';
import { extensionIcon } from '../../lib/extensionIcons';
import { invalidateGenerationProviderReads } from '../../services/studio-api/providers';
import {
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
import type { WORKFLOW_MODULES } from '../../packages/shared/src/workflowModules';
import { isWorkflowModuleEnabled, listVisibleWorkflowModules } from '../../lib/workflowModuleState';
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
import { PERMISSION_KEYS } from './permissionKeys';
import {
  RetiredExtensionKeys,
  useExtensionKeys,
  type ExtensionKeyState,
} from './ExtensionProviderKeys';
import {
  ModulesReloadNotice,
  useWorkflowModules,
} from './WorkflowModuleParts';

// Settings → Extensions: one list of what adds to Studio. A built-in workflow module (ADR 0011) and
// the code extension that replaces it (ADR 0016, ADR 0019) share one row. Facts, models and the
// seldom used actions open on demand; a state that needs the user stays in the row.

type Module = (typeof WORKFLOW_MODULES)[number];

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

/** One entry of the list: icon, name, one description, its state and its controls. */
function ListRow({
  icon,
  name,
  mark,
  description,
  notices = [],
  controls,
  on,
  requested = false,
  open = false,
  onOpenChange,
  details,
  rowRef,
  ...data
}: {
  icon: React.ReactNode;
  name: string;
  mark?: React.ReactNode;
  description?: React.ReactNode;
  notices?: ExtensionNotice[];
  controls: React.ReactNode;
  on: boolean;
  requested?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  details?: React.ReactNode;
  rowRef?: React.Ref<HTMLElement>;
} & Record<`data-${string}`, string | undefined>) {
  const { t } = useT();
  const nameId = useId();
  const detailsId = useId();
  return (
    <article
      ref={rowRef}
      aria-labelledby={nameId}
      data-requested={requested || undefined}
      className={cn(
        '@container -mx-(--space-2) rounded-[var(--wb-radius)] px-(--space-2) py-(--space-3) transition-colors duration-300 motion-reduce:transition-none',
        requested && 'bg-[color:var(--accent-tint)]',
      )}
      {...data}
    >
      {/* Narrow: the icon and the controls take the first line, so the name is never squeezed. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-(--space-3) gap-y-1 @min-[26rem]:grid-cols-[auto_minmax(0,1fr)_auto] @min-[26rem]:gap-y-0">
        <span
          aria-hidden="true"
          className={cn(
            'grid size-9 place-items-center self-start rounded-[var(--wb-radius)] transition-colors motion-reduce:transition-none @min-[26rem]:row-span-2',
            on
              ? 'bg-[color:var(--accent-tint)] text-[color:var(--wb-ink)]'
              : 'bg-[color:var(--wb-well)] text-[color:var(--wb-muted)]',
          )}
        >
          {icon}
        </span>
        <div className="col-span-full row-start-2 flex min-w-0 items-center gap-x-1.5 @min-[26rem]:col-span-1 @min-[26rem]:col-start-2 @min-[26rem]:row-start-1">
          <h4
            id={nameId}
            className="min-w-0 [overflow-wrap:anywhere] text-sm font-medium text-[color:var(--wb-ink)]"
          >
            {name}
          </h4>
          {mark}
        </div>
        <div className="col-start-2 row-start-1 flex min-h-7 flex-wrap justify-end items-center gap-(--space-2) @min-[26rem]:col-start-3">
          {controls}
          {onOpenChange ? (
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
          ) : null}
        </div>
        <div className="col-span-full grid gap-1 text-xs @min-[26rem]:col-start-2 leading-relaxed text-[color:var(--wb-muted)]">
          {description ? <p className="[overflow-wrap:anywhere]">{description}</p> : null}
          {notices.map((notice) => (
            <p
              key={notice.text}
              role={notice.tone === 'danger' ? 'alert' : 'status'}
              className="flex items-start gap-2 text-[color:var(--wb-ink)]"
            >
              <span
                aria-hidden="true"
                className={cn('mt-1.5 size-2 shrink-0 rounded-full', NOTICE_DOTS[notice.tone])}
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{notice.text}</span>
            </p>
          ))}
        </div>
      </div>
      {onOpenChange ? (
        <div
          id={detailsId}
          inert={!open}
          className="grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none"
          style={{ gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0 }}
        >
          <div className="min-h-0 overflow-hidden sm:pl-[calc(2.25rem+var(--space-3))]">
            <div className="grid min-w-0 gap-(--space-3) px-px pt-(--space-3) pb-px text-xs leading-relaxed [&>:first-child]:border-t-0 [&>:first-child]:pt-0">
              {details}
            </div>
          </div>
        </div>
      ) : null}
    </article>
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

/** Why the row needs a look, in the order that matters. */
function extensionNotices({
  extension,
  reason,
  usesBuiltIn,
  t,
}: {
  extension: CodeExtensionListItem;
  reason: string | null;
  usesBuiltIn: boolean;
  t: ReturnType<typeof useT>['t'];
}) {
  const notices: ExtensionNotice[] = [];
  if (extension.state === 'needs_approval')
    notices.push({ text: t('extensions.state.needsApproval'), tone: 'warning' });
  const blocked = extension.state === 'blocked' ? t('extensions.state.blocked') : null;
  if (blocked || reason)
    notices.push({ text: [blocked, reason].filter(Boolean).join(' · '), tone: 'warning' });
  if (extension.lastError)
    notices.push({
      text: `${t('extensions.row.lastError')}: ${extension.lastError}`,
      tone: 'danger',
    });
  if (usesBuiltIn) notices.push({ text: t('extensions.row.usesBuiltIn'), tone: 'muted' });
  return notices;
}

function ExtensionFacts({ extension }: { extension: CodeExtensionListItem }) {
  const { t, language } = useT();
  return (
    <WidgetRows>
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
    </WidgetRows>
  );
}

function ExtensionRow({
  extension,
  module,
  modules,
  update,
  keys,
  requested,
  onTrust,
  onChanged,
}: {
  extension: CodeExtensionListItem;
  /** The built-in workflow this extension replaces while it is on. */
  module?: Module;
  update?: React.ReactNode;
  keys: ExtensionKeyState;
  requested: boolean;
  onTrust: () => void;
  onChanged: (error?: string) => void | Promise<void>;
}) {
  const { t, language } = useT();
  const rowRef = useScrollWhenRequested(requested);
  const [confirm, setConfirm] = useState<'erase' | 'remove' | null>(null);
  const [open, setOpen] = useState(requested);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [runtimeNotice, setRuntimeNotice] = useState<ExtensionNotice | null>(null);
  const [comfyNotice, setComfyNotice] = useState<ExtensionNotice | null>(null);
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
    : extension.reason && localizedServerText(extension.reasonText, extension.reason);
  // Official extensions turn on with a switch and a short note; new permissions still need the
  // dialog. Any other source always goes through the trust dialog (ADR 0016 → Trust and signing).
  const inlineSwitch =
    !review &&
    extension.official &&
    (extension.state === 'enabled' || extension.state === 'disabled');
  const canDo = extension.permissions.length
    ? extension.permissions.map((permission) => t(PERMISSION_KEYS[permission])).join(' · ')
    : t('extensions.trust.noPermissions');
  const label = extensionLabel(extension, language);
  const notices = extensionNotices({
    extension,
    reason,
    usesBuiltIn: Boolean(!enabled && module && modules.isOn(module.id)),
    t,
  });
  if (busy) notices.push({ text: t('extensions.action.working'), tone: 'muted' });
  if (module && modules.failed === module.id && modules.error)
    notices.push({ text: modules.error, tone: 'danger' });
  if (actionError) notices.push({ text: actionError, tone: 'danger' });
  if (enabled) {
    if (runtimeNotice) notices.push(runtimeNotice);
    if (comfyNotice) notices.push(comfyNotice);
  }
  const hasSettings = Boolean(extension.settingsPanel && extension.ui);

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
      {enabled && extension.official && review?.status === 'review' && review.approvalId ? (
        <ProviderDestinations review={review} keys={keys} />
      ) : null}
      <ExtensionFacts extension={extension} />
      <section className="grid gap-1.5">
        <h5 className="font-semibold text-[color:var(--wb-ink)]">
          {t('extensions.trust.permissions')}
        </h5>
        <PermissionList
          permissions={extension.permissions}
          added={extension.state === 'needs_approval' ? extension.newPermissions : []}
        />
      </section>
      {module ? (
        <div className="flex items-center justify-between gap-(--space-3) border-t border-[color:var(--wb-line)] pt-(--space-3)">
          <span className="flex min-w-0 items-center gap-1.5 text-[color:var(--wb-ink)]">
            {t('extensions.row.builtIn')}
            <SettingsInfo
              text={t('extensions.row.builtInNote')}
              label={t('extensions.row.builtIn')}
            />
          </span>
          <Switch
            aria-label={t('extensions.row.builtInSwitch', { name: label.name })}
            checked={modules.isOn(module.id)}
            disabled={modules.locked}
            onCheckedChange={(next) => void modules.toggle(module.id, next)}
          />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-(--space-2) empty:hidden">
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
        on={enabled}
        requested={requested}
        icon={<ExtensionGlyph extension={extension} />}
        name={label.name}
        mark={
          extension.official ? (
            <span
              data-extension-official
              role="img"
              aria-label={t('extensions.official.badge')}
              data-tooltip={t('extensions.origin.official')}
              className="grid place-items-center text-[color:var(--wb-muted)]"
            >
              <Shield width={14} height={14} aria-hidden="true" />
            </span>
          ) : (
            <Badge data-tooltip={extensionOrigin(extension, t)}>
              {t('extensions.origin.notOfficial')}
            </Badge>
          )
        }
        description={
          <>
            {label.description}
            {/* Turning an official extension on is the consent, so the row says what it may do. */}
            {inlineSwitch && !enabled ? (
              <span data-extension-can className="mt-1 block text-[color:var(--wb-ink)]">
                {t('extensions.official.can', { list: canDo })}
              </span>
            ) : null}
          </>
        }
        notices={notices}
        open={open}
        onOpenChange={setOpen}
        details={details}
        controls={
          <>
            {stopped ? reload : null}
            {update}
            {inlineSwitch ? (
              <Switch
                aria-label={t('extensions.official.toggle', { name: label.name })}
                checked={enabled}
                disabled={busy}
                onCheckedChange={(next) =>
                  void run(() =>
                    next ? enableCodeExtension(extension) : disableCodeExtension(extension.id),
                  )
                }
              />
            ) : review && review.status !== 'review' ? null : enabled ? (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={busy}
                onClick={() => void run(() => disableCodeExtension(extension.id))}
              >
                {t('extensions.action.disable')}
              </Button>
            ) : (
              <Button
                type="button"
                variant={extension.state === 'needs_approval' ? 'default' : 'secondary'}
                size="xs"
                disabled={extension.state === 'blocked' && !review}
                onClick={onTrust}
              >
                {review || extension.state === 'needs_approval'
                  ? t('extensions.action.review')
                  : t('extensions.action.enable')}
              </Button>
            )}
          </>
        }
      />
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

type InstallableCode = { sourceId: string; extension: AvailableExtension };

/** What the configured sources publish that is not installed, or that has an update. */
function useInstallableCodeExtensions(onChanged: (error?: string) => void | Promise<void>) {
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
            .map((extension) => ({ sourceId: source.id, extension })),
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
    void load();
  }, [load]);
  const install = async ({ sourceId, extension }: InstallableCode) => {
    setBusy(`${sourceId}:${extension.id}`);
    try {
      await installExtension(sourceId, extension.id);
      forgetExtensionUi(extension.id);
      await onChanged();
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
  return (
    <Button
      type="button"
      size="xs"
      variant={item.extension.updateAvailable ? 'secondary' : 'default'}
      disabled={offers.busy !== null || offers.checking}
      onClick={() => void offers.install(item)}
    >
      {installing
        ? t('settings.packs.installing')
        : item.extension.updateAvailable
          ? t('extensions.available.update', { version: item.extension.version })
          : t('extensions.available.install')}
    </Button>
  );
}

function AvailableRow({
  item,
  offers,
  requested,
}: {
  item: InstallableCode;
  offers: ReturnType<typeof useInstallableCodeExtensions>;
  requested: boolean;
}) {
  const { language } = useT();
  const rowRef = useScrollWhenRequested(requested);
  return (
    <ListRow
      rowRef={rowRef}
      data-available-code-extension={item.extension.id}
      on={false}
      requested={requested}
      icon={<Puzzle width={18} height={18} />}
      name={localizeExtension(item.extension, language).title}
      description={
        <>
          {item.extension.version} · <code className="text-[11px]">{item.extension.id}</code>
        </>
      }
      controls={<InstallButton item={item} offers={offers} />}
    />
  );
}

const LIST = 'grid divide-y divide-[color:var(--wb-line)]';
type ListFilter = 'all' | 'on' | 'off';

export function CodeExtensionsPanel({
  onRefreshProviders,
}: {
  onRefreshProviders?: () => void | Promise<void>;
}) {
  const { t, language } = useT();
  const extensions = useCodeExtensions();
  const keptData = useCodeExtensionKeptData();
  const invalid = useInvalidExtensionFolders();
  const modules = useWorkflowModules();
  const [filter, setFilter] = useState<ListFilter>('all');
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
  const offers = useInstallableCodeExtensions(changed);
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

  // One row for a built-in workflow and the extension that replaces it.
  const replaces = new Map<string, Module>();
  const visibleModules = listVisibleWorkflowModules();
  for (const module of visibleModules) {
    const owners = extensions.filter((item) =>
      item.workflows.some((workflow) =>
        (module.recipeIds as readonly string[]).includes(workflow.recipeId),
      ),
    );
    const owner = owners.find((item) => item.state === 'enabled') ?? owners[0];
    if (owner && !replaces.has(owner.id)) replaces.set(owner.id, module);
  }
  const replaced = new Set(replaces.values());
  const entries = [
    ...visibleModules
      .filter((module) => !replaced.has(module))
      .map((module) => ({
        key: `module:${module.id}`,
        name: getWorkflowModuleTitle(module),
        on: modules.isOn(module.id),
        due: false,
        row: <ModuleRow module={module} modules={modules} />,
      })),
    ...extensions.map((extension) => {
      const update = offers.items.find(
        (item) => item.extension.id === extension.id && item.extension.updateAvailable,
      );
      return {
        key: extension.id,
        name: extensionLabel(extension, language).name,
        on: extension.state === 'enabled',
        due: extension.state === 'needs_approval',
        row: (
          <ExtensionRow
            extension={extension}
            module={replaces.get(extension.id)}
            modules={modules}
            update={update ? <InstallButton item={update} offers={offers} /> : null}
            keys={keys}
            requested={requestedId === extension.id}
            onTrust={() => setTrusting(extension)}
            onChanged={changed}
          />
        ),
      };
    }),
  ].sort(
    (left, right) =>
      Number(right.due) - Number(left.due) || left.name.localeCompare(right.name, language),
  );
  const onCount = entries.filter((entry) => entry.on).length;
  // A requested row shows whatever the filter says.
  const visible = entries.filter(
    (entry) => filter === 'all' || entry.on === (filter === 'on') || entry.key === requestedId,
  );
  const available = offers.items.filter(
    (item) => !extensions.some((extension) => extension.id === item.extension.id),
  );

  return (
    <section className="grid gap-(--space-3)" aria-label={t('settings.group.codeExtensions')}>
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label={t('settings.modules.filter')}
      >
        {(
          [
            ['all', t('settings.modules.filterAll', { count: entries.length })],
            ['on', t('settings.modules.filterOn', { count: onCount })],
            ['off', t('settings.modules.filterOff', { count: entries.length - onCount })],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            type="button"
            variant="secondary"
            size="xs"
            aria-pressed={filter === id}
            className="font-normal aria-pressed:bg-[color:var(--accent-tint)] aria-pressed:font-semibold"
            onClick={() => setFilter(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      {modules.needsReload ? <ModulesReloadNotice /> : null}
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
      {[error, modules.failed ? null : modules.error].map((message) =>
        message ? (
          <WidgetNotice key={message} tone="danger" alert>
            <span className="text-xs">{message}</span>
          </WidgetNotice>
        ) : null,
      )}
      {visible.length ? (
        <div className={LIST}>
          {visible.map((entry) => (
            <div key={entry.key}>{entry.row}</div>
          ))}
        </div>
      ) : (
        <p role="status" className="py-(--space-4) text-xs text-[color:var(--wb-muted)]">
          {t(filter === 'on' ? 'settings.modules.noneOn' : 'settings.modules.noneOff')}
        </p>
      )}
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
      {available.length ? (
        <div
          className="grid gap-(--space-1) border-t border-[color:var(--wb-line)] pt-(--space-4)"
          data-available-code-extensions
        >
          <div className="flex items-center gap-1.5">
            <h4 className="text-sm font-semibold text-[color:var(--wb-ink)]">
              {t('extensions.available.title')}
            </h4>
            <SettingsInfo
              text={t('extensions.available.note')}
              label={t('extensions.available.title')}
            />
          </div>
          <div className={LIST}>
            {available.map((item) => (
              <div key={`${item.sourceId}:${item.extension.id}`}>
                <AvailableRow
                  item={item}
                  offers={offers}
                  requested={requestedId === item.extension.id}
                />
              </div>
            ))}
          </div>
        </div>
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
    </section>
  );
}
