import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useGiftsAvailable, usePackStore } from '../hooks/usePackStore';
import { useSettingsChanges } from '../hooks/useSettingsChanges';
import { useTheme, type AppearancePreferences } from '../hooks/useTheme';
import { useMediaQuery } from '../lib/animation/runtime';
import { SettingsGeneralPanel } from './settings/SettingsGeneralPanel';
import { SettingsOrganizationPanel } from './settings/SettingsOrganizationPanel';
import { SettingsUpdatesPanel } from './settings/SettingsUpdatesPanel';
import { SettingsAgentsPanel } from './settings/SettingsAgentsPanel';
import { SettingsConsentDialog } from './settings/SettingsConsentDialog';
import { SettingsHelpPanel } from './settings/SettingsHelpPanel';
import { ConfirmationModal } from './ConfirmationModal';
import type { Workspace } from '../types';
import type { StudioResetFacts } from '../hooks/useStudioActionConfirmations';
import {
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconSearchFilled as Search,
  IconSettingsFilled as Settings,
  IconX as X,
} from '@tabler/icons-react';
import type React from 'react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BUILT_IN_GENERATION_PROVIDERS } from '../packages/shared/src/generationContracts';
import {
  compareGenerationProviderPresentation,
  getProviderManifest,
} from '../packages/shared/src/providers/registry';
import type {
  ExternalOutputSourcesResponse,
  RegisteredExternalOutputSource,
  RegisterExternalOutputSourceInput,
} from '../packages/shared/src/outputSources';
import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
} from '../packages/shared/src/providerCapabilities';
import type {
  EditableStudioSettings,
  EditableStudioSettingsPatch,
} from '../packages/shared/src/studioSettings';
import type { StudioSettingsFormState } from '../lib/studioSettingsForm';
import {
  STUDIO_OPEN_SETTINGS_EVENT,
  visibleStudioSettingsDomainTabs,
  takeRequestedStudioSettingsDomain,
  type StudioSettingsRequest,
  type StudioSettingsDomainId,
} from '../lib/studioSettingsDomains';
import {
  SETTINGS_AREAS,
  searchSettings,
  settingsRow,
  settingsSection,
  type SettingsRowId,
  type SettingsSearchResult,
} from '../lib/settingsSchema';
import { SettingsFormPanel } from './settings/SettingsFormPanel';
import {
  SettingsGroup,
  SettingsIcon,
  SettingsProblem,
  SettingsRow,
  SettingsSubpageContext,
  type SettingsSubpageHost,
} from './settings/SettingsLayout';
import { useT } from '../lib/i18n';
import { EmptyState } from './EmptyState';
import type { OutputSourceListing } from '../lib/importOperation';
import { ImportFolders } from './settings/ImportFolders';
import { ImportSettings } from './settings/ImportSettings';
import { SettingsExtensionsPanel } from './settings/SettingsExtensionsPanel';
import { CodeExtensionsPanel } from './extensions/CodeExtensionsPanel';
import {
  SettingsMaintenancePanel,
  type SettingsMaintenancePanelProps,
} from './settings/SettingsMaintenancePanel';
import { SettingsUserStylesPanel } from './settings/SettingsStylesPanel';
import { StyleDefaults } from './settings/StyleDefaults';
import { SettingsWorkspacesPanel } from './settings/SettingsWorkspacesPanel';
import { SettingsWildcardsPanel } from './settings/SettingsWildcardsPanel';
import { SettingsHelpersPanel } from './settings/SettingsHelpersPanel';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { PortalContainerContext } from '@/lib/portal-container';

interface StudioSettingsModalProps {
  onExportLegacyWorkspaceSnapshot: () => void;
  isOpen: boolean;
  onClose: () => void;
  onOpenSetup?: () => void;
  /** Steps of the setup guide still to do; null until Studio knows. */
  setupStepsLeft?: number | null;
  onOpenNews?: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  settings: EditableStudioSettings | null;
  libraryDir: string | null;
  isLoading: boolean;
  providerCapabilities: GenerationProviderCapabilitiesResponse | null;
  providerRuntimePreflight: GenerationProviderRuntimePreflightResponse | null;
  outputSources: ExternalOutputSourcesResponse | null;
  outputSourceFiles: Record<string, OutputSourceListing>;
  isLoadingOutputSources: boolean;
  loadingOutputSourceFiles: Record<string, boolean>;
  isRegisteringOutputSource: boolean;
  importingOutputSources: Record<string, boolean>;
  error: string | null;
  /** Repeats what failed; null when the fix is somewhere else. */
  onRetryError?: (() => void | Promise<void>) | null;
  onRefresh: () => void | Promise<void>;
  onRefreshOutputSources?: (options?: { probe?: boolean }) => void | Promise<void>;
  /** Saves one change. Throws when it was not saved. */
  onUpdate: (patch: EditableStudioSettingsPatch) => Promise<void>;
  onRegisterOutputSource: (input: RegisterExternalOutputSourceInput) => void | Promise<void>;
  onRemoveOutputSource: (source: RegisteredExternalOutputSource) => void | Promise<void>;
  onLoadOutputSourceFiles: (sourceId: string) => void | Promise<void>;
  onImportOutputSourceFiles: (
    sourceId: string,
    files: string[],
    workspaceId?: string | null,
  ) => void | Promise<void>;
  onImportAllNewOutputSourceFiles?: (
    sourceId: string,
    workspaceId?: string | null,
  ) => void | Promise<void>;
  maintenance: SettingsMaintenancePanelProps['maintenance'];
  /** Asks first, with the number of images that go to the Trash. */
  onRequestDeleteWorkspace: (workspace: Workspace & { imageCount: number }) => void;
  onRequestEmptyTrash: (count: number, onEmptied: () => void) => void;
  onResetStudio: (facts: StudioResetFacts) => void;
  isResettingStudio: boolean;
}

function SettingsDomainContent({
  destination,
  formState,
  setFormState,
  onAppearanceChange,
  providerOptions,
  onShowRow,
  modal,
  onClose,
}: {
  destination: StudioSettingsRequest;
  formState: StudioSettingsFormState;
  setFormState: React.Dispatch<React.SetStateAction<StudioSettingsFormState>>;
  onAppearanceChange: (patch: Partial<AppearancePreferences>) => void;
  providerOptions: string[];
  onShowRow: (section: StudioSettingsDomainId, row: SettingsRowId) => void;
  modal: StudioSettingsModalProps;
  /** Closes Settings, after a question when an open page has unsaved changes. */
  onClose: () => void;
}) {
  const { t } = useT();
  const {
    settings,
    libraryDir,
    providerCapabilities,
    providerRuntimePreflight,
    onRefresh,
    outputSources,
    outputSourceFiles,
    loadingOutputSourceFiles,
    importingOutputSources,
    isLoadingOutputSources,
    isRegisteringOutputSource,
    onLoadOutputSourceFiles,
    onImportOutputSourceFiles,
    onImportAllNewOutputSourceFiles,
    onRefreshOutputSources,
    onRegisterOutputSource,
    onRemoveOutputSource,
    onExportLegacyWorkspaceSnapshot,
    maintenance,
    isResettingStudio,
    onResetStudio,
  } = modal;
  const formDisabled = !settings;
  const gifts = useGiftsAvailable();
  const store = usePackStore() !== null;
  const activeDomain = destination.section;
  const domainLabel = t(settingsSection(activeDomain).labelKey);
  /** Controls that save as they change: off until the saved values are here. */
  const saved = (controls: React.ReactNode) => (
    <fieldset disabled={formDisabled} className="min-w-0">
      <legend className="sr-only">{domainLabel}</legend>
      {controls}
    </fieldset>
  );
  const formPanel = (domain: 'appearance' | 'providers' | 'output' | 'library') =>
    saved(
      <SettingsFormPanel
        domain={domain}
        formState={formState}
        onFormChange={setFormState}
        onAppearanceChange={onAppearanceChange}
        libraryDir={libraryDir}
        providerOptions={providerOptions}
        providerCapabilities={providerCapabilities}
        providerRuntimePreflight={providerRuntimePreflight}
        onRefreshProviders={onRefresh}
      />,
    );
  switch (activeDomain) {
    case 'general':
      return saved(<SettingsGeneralPanel value={formState} onChange={setFormState} />);
    case 'appearance':
    case 'providers':
    case 'output':
      return formPanel(activeDomain);
    case 'library':
      return (
        <div className="settings-form-stack">
          <ImportFolders
            outputSources={outputSources}
            outputSourceFiles={outputSourceFiles}
            loadingOutputSourceFiles={loadingOutputSourceFiles}
            importingOutputSources={importingOutputSources}
            isLoadingOutputSources={isLoadingOutputSources}
            isRegisteringOutputSource={isRegisteringOutputSource}
            onLoadOutputSourceFiles={onLoadOutputSourceFiles}
            onImportOutputSourceFiles={onImportOutputSourceFiles}
            onImportAllNewOutputSourceFiles={onImportAllNewOutputSourceFiles}
            onRefreshOutputSources={onRefreshOutputSources}
            onRegisterOutputSource={onRegisterOutputSource}
            onRemoveOutputSource={onRemoveOutputSource}
            loadFailed={sourcesFailed(modal)}
            onRetryLoad={() => void onRefresh()}
          >
            {saved(<ImportSettings value={formState} onChange={setFormState} />)}
          </ImportFolders>
          <SettingsGroup id="library.organization">
            <SettingsRow id="tagsCollections" layout="stack">
              <SettingsOrganizationPanel key={destination.tab} initialTab={destination.tab} />
            </SettingsRow>
          </SettingsGroup>
          {formPanel('library')}
        </div>
      );
    case 'workspaces':
      return (
        <SettingsWorkspacesPanel
          formState={formState}
          libraryDir={libraryDir}
          onShowRow={onShowRow}
          onRequestDeleteWorkspace={modal.onRequestDeleteWorkspace}
          onExportMetadata={onExportLegacyWorkspaceSnapshot}
        />
      );
    case 'styles':
      return (
        <div className="settings-form-stack">
          <SettingsExtensionsPanel />
          {(gifts || store) &&
            saved(
              <SettingsGroup id="styles.store">
                {gifts ? (
                  <SettingsRow id="giftPacks">
                    <Switch
                      aria-label={t('settings.row.giftPacks')}
                      checked={formState.giftPacks}
                      onCheckedChange={(giftPacks) =>
                        setFormState((current) => ({ ...current, giftPacks }))
                      }
                    />
                  </SettingsRow>
                ) : null}
                {store ? (
                  <SettingsRow id="storeLinks">
                    <Switch
                      aria-label={t('settings.row.storeLinks')}
                      checked={formState.storeLinks}
                      onCheckedChange={(storeLinks) =>
                        setFormState((current) => ({ ...current, storeLinks }))
                      }
                    />
                  </SettingsRow>
                ) : null}
              </SettingsGroup>,
            )}
          <SettingsUserStylesPanel />
          {saved(<StyleDefaults value={formState} onChange={setFormState} />)}
        </div>
      );
    case 'wildcards':
      return (
        <div className="settings-form-stack">
          <SettingsWildcardsPanel />
          <SettingsHelpersPanel />
        </div>
      );
    case 'extensions':
      return <CodeExtensionsPanel onRefreshProviders={onRefresh} onOpenView={onClose} />;
    case 'agents':
      return (
        <SettingsAgentsPanel
          savedFolders={settings?.mcpAllowedImportRoots ?? []}
          formState={formState}
          setFormState={setFormState}
          disabled={formDisabled}
        />
      );
    case 'maintenance':
      return (
        <SettingsMaintenancePanel
          maintenance={maintenance}
          onRebuild={onResetStudio}
          onRequestEmptyTrash={modal.onRequestEmptyTrash}
          isRebuilding={isResettingStudio}
        />
      );
    case 'help':
      return (
        <div className="settings-form-stack">
          <SettingsGroup id="help.version">
            <SettingsUpdatesPanel
              onOpenNews={modal.onOpenNews}
              channel={formState.updateChannel}
              onChannelChange={(updateChannel) =>
                setFormState((current) => ({ ...current, updateChannel }))
              }
              disabled={formDisabled}
            >
              {saved(
                <SettingsRow id="notifyUpdates">
                  <Switch
                    aria-label={t('settings.row.notifyUpdates')}
                    checked={formState.notifyOnUpdates}
                    onCheckedChange={(nextChecked) =>
                      setFormState((current) => ({ ...current, notifyOnUpdates: nextChecked }))
                    }
                  />
                </SettingsRow>,
              )}
            </SettingsUpdatesPanel>
          </SettingsGroup>
          <SettingsHelpPanel
            setupStepsLeft={modal.setupStepsLeft ?? null}
            onOpenSetup={modal.onOpenSetup}
          />
        </div>
      );
  }
}

function SettingsSearch({
  value,
  onChange,
  onSelect,
}: {
  value: string;
  onChange: (value: string) => void;
  onSelect: (result: SettingsSearchResult) => void;
}) {
  const { t } = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsId = useId();
  const query = value.trim();
  const gifts = useGiftsAvailable();
  const store = usePackStore() !== null;
  const results = searchSettings(
    query,
    t,
    visibleStudioSettingsDomainTabs().map((section) => section.id),
    [...(gifts ? [] : (['giftPacks'] as const)), ...(store ? [] : (['storeLinks'] as const))],
  );
  return (
    <form
      className="settings-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (results[0]) onSelect(results[0]);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !query) return;
        event.preventDefault();
        event.stopPropagation();
        onChange('');
        inputRef.current?.focus();
      }}
    >
      <Input
        ref={inputRef}
        type="search"
        aria-label={t('settings.search.label')}
        aria-controls={query ? resultsId : undefined}
        placeholder={t('settings.search.placeholder')}
        leading={<Search width={16} height={16} aria-hidden="true" />}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {query && (
        <div
          id={resultsId}
          className="settings-search-results"
          aria-label={t('settings.search.results')}
        >
          {results.map((result) => {
            const section = settingsSection(result.section);
            return (
              <Button
                variant="ghost"
                key={result.row.id}
                type="button"
                onClick={() => onSelect(result)}
                className="studio-menu-item settings-search-result"
              >
                <SettingsIcon name={section.icon} size="sm" />
                <span>
                  <strong>{result.label}</strong>
                  <small>{result.context}</small>
                </span>
              </Button>
            );
          })}
          {results.length === 0 && (
            <EmptyState
              role="status"
              size="compact"
              icon={<Search />}
              title={t('settings.search.empty')}
              actions={[
                {
                  label: t('emptyState.clearSearch'),
                  variant: 'ghost',
                  onClick: () => {
                    onChange('');
                    inputRef.current?.focus();
                  },
                },
              ]}
            />
          )}
        </div>
      )}
    </form>
  );
}

function findSettingsRowElement(root: HTMLElement | null, rowId: SettingsRowId | null) {
  if (!root || !rowId) return null;
  const selector = `[data-settings-row="${CSS.escape(rowId)}"]`;
  // Every workspace has the same rows: a link means the ones of the active workspace.
  const direct =
    root.querySelector<HTMLElement>(`[aria-current="true"] ${selector}`) ??
    root.querySelector<HTMLElement>(selector);
  if (direct) return direct;
  const fallbackId = settingsRow(rowId)?.fallbackRow;
  return fallbackId
    ? root.querySelector<HTMLElement>(`[data-settings-row="${CSS.escape(fallbackId)}"]`)
    : null;
}

/** Sections with nothing from the settings read: they load their own data and say when it fails. */
const LOADS_ITSELF = new Set<StudioSettingsDomainId>(['wildcards', 'extensions']);

/** The import folders did not arrive: the Library section says it in their place. */
const sourcesFailed = ({ outputSources, isLoading, error }: StudioSettingsModalProps) =>
  !outputSources && !isLoading && Boolean(error);

/** Up, Down, Home and End move the focus between sections; Enter opens one. */
function moveInNavigation(event: React.KeyboardEvent<HTMLElement>) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('.studio-settings-nav-item')];
  const at = items.indexOf(document.activeElement as HTMLElement);
  const last = items.length - 1;
  const next = {
    ArrowDown: at < last ? at + 1 : 0,
    ArrowUp: at > 0 ? at - 1 : last,
    Home: 0,
    End: last,
  }[event.key];
  if (at < 0 || next === undefined) return;
  event.preventDefault();
  items[next]?.focus();
}

/** Shows a row: opens its disclosures, scrolls to it, focuses its control and flashes it. */
function focusSettingsRow(
  dialog: HTMLDivElement | null,
  rowId: SettingsRowId | null,
  opens = true,
) {
  const panel = dialog?.querySelector<HTMLElement>('.studio-settings-content');
  if (!panel) return;
  const row = findSettingsRowElement(panel, rowId);
  // The setting, or what a row to read holds, can be behind an arrow.
  const closed = (row?.querySelector('[data-settings-start]') ?? row)?.closest<HTMLElement>(
    '[role="region"][inert]',
  );
  if (closed && opens) {
    // Open it, and take the focus when all of it is there: then it also fits in the view.
    panel.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(closed.id)}"]`)?.click();
    window.setTimeout(() => focusSettingsRow(dialog, rowId, false), 220);
    return;
  }
  for (
    let ancestor = row?.parentElement;
    ancestor && ancestor !== panel;
    ancestor = ancestor.parentElement
  ) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
  }
  const control =
    // A row to read, such as the shortcuts, starts at its beginning and not at its arrow.
    row?.querySelector<HTMLElement>('[data-settings-start]') ??
    (row?.matches('summary') ? row : null) ??
    row?.querySelector<HTMLElement>('.settings-organization-tab[aria-pressed="true"]') ??
    row?.querySelector<HTMLElement>('input[type="radio"]:checked') ??
    row?.querySelector<HTMLElement>(
      ':is(button, input, select, textarea, [role="switch"], [role="combobox"], [role="radio"][tabindex="0"], [role="slider"]):not(.settings-info):not(:disabled)',
    );
  // A list without items (for example, no installed extensions) has no control to focus.
  if (row && !control) row.tabIndex = -1;
  (control ?? row ?? panel).focus({ preventScroll: true });
  row?.scrollIntoView({ block: control?.matches('[data-settings-start]') ? 'start' : 'center' });
  if (row) {
    row.dataset.flash = 'true';
    window.setTimeout(() => delete row.dataset.flash, 1400);
  }
}

export const StudioSettingsModal: React.FC<StudioSettingsModalProps> = (props) => {
  const { t } = useT();
  const narrow = useMediaQuery('(max-width: 760px)');
  const iconRail = useMediaQuery('(max-width: 1100px)') && !narrow;
  const { isOpen, onClose, settings, isLoading, error, onRetryError, onUpdate } = props;
  const { formState, changeForm, changeAppearance, consent, answerConsent } = useSettingsChanges(
    settings,
    onUpdate,
  );
  const [destination, setDestination] = useState<StudioSettingsRequest>({ section: 'general' });
  const activeDomain = destination.section;
  const pendingRow = useRef<{ row: SettingsRowId; opening: boolean } | null>(null);
  // On a narrow window the sections are a list of their own, and each one opens as a page.
  const [view, setView] = useState<'list' | 'section'>('list');
  const movedView = useRef(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // A page that replaces a section (a custom provider's page) brings its own actions.
  const [subpage, setSubpage] = useState<{ dirty: boolean } | null>(null);
  const subpageDirtyRef = useRef(false);
  useLayoutEffect(() => {
    subpageDirtyRef.current = subpage?.dirty ?? false;
  }, [subpage]);
  // Set when the discard question is about leaving the page, not closing Settings.
  const pendingLeave = useRef<(() => void) | null>(null);
  const confirmLeave = useCallback((leave: () => void) => {
    if (!subpageDirtyRef.current) return leave();
    pendingLeave.current = leave;
    setConfirmDiscard(true);
  }, []);
  const subpageHost = useMemo<SettingsSubpageHost>(
    () => ({ setSubpage, confirmLeave }),
    [confirmLeave],
  );
  const requestClose = () => {
    pendingLeave.current = null;
    if (subpageDirtyRef.current) setConfirmDiscard(true);
    else onClose();
  };
  useEffect(() => {
    if (!isOpen) {
      setView('list');
      return;
    }
    const navigate = (opening: boolean) => {
      const next = takeRequestedStudioSettingsDomain();
      if (!next) return;
      confirmLeave(() => {
        setDestination(next);
        setView('section');
        if (next.row) {
          pendingRow.current = { row: next.row, opening };
          setFocusRequest((count) => count + 1);
        }
      });
    };
    navigate(true);
    const showRequested = () => navigate(false);
    window.addEventListener(STUDIO_OPEN_SETTINGS_EVENT, showRequested);
    return () => window.removeEventListener(STUDIO_OPEN_SETTINGS_EVENT, showRequested);
  }, [isOpen, confirmLeave]);
  const { previewPreferences } = useTheme();
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!isOpen) previewPreferences(null);
  }, [isOpen, previewPreferences]);
  useEffect(() => () => previewPreferences(null), [previewPreferences]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);
  const setDialogRef = useCallback((node: HTMLDivElement | null) => {
    dialogRef.current = node;
    setDialogContainer(node);
  }, []);

  const showRow = (section: StudioSettingsDomainId, row: SettingsRowId) =>
    confirmLeave(() => {
      pendingRow.current = { row, opening: false };
      setDestination({ section });
      setView('section');
      setSearch('');
      setFocusRequest((count) => count + 1);
    });
  /** A click in the list of sections, or Back to it: what had the focus leaves the page. */
  const moveTo = (next: 'list' | 'section', section = activeDomain) =>
    confirmLeave(() => {
      movedView.current = narrow;
      setDestination((current) => (current.section === section ? current : { section }));
      setView(next);
    });
  useLayoutEffect(() => {
    if (!movedView.current) return;
    movedView.current = false;
    dialogRef.current
      ?.querySelector<HTMLElement>(
        view === 'list' ? '.studio-settings-nav-item[tabindex="0"]' : '.studio-settings-page h3',
      )
      ?.focus();
  }, [view]);
  // An open dialog can focus a rendered row immediately. On entry, let the dialog
  // apply its initial focus first so it cannot take focus back from the requested row.
  useLayoutEffect(() => {
    if (!pendingRow.current) return;
    const { row, opening } = pendingRow.current;
    const dialog = dialogRef.current;
    if (!opening && findSettingsRowElement(dialog, row)) {
      focusSettingsRow(dialog, row);
      pendingRow.current = null;
      return;
    }
    const frame = requestAnimationFrame(() => {
      focusSettingsRow(dialogRef.current, row);
      pendingRow.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [activeDomain, focusRequest]);

  const { defaultProviderId, providerDefaults } = formState;

  const { providerCapabilities } = props;
  const providerOptions = useMemo(
    () =>
      [
        ...BUILT_IN_GENERATION_PROVIDERS,
        ...(providerCapabilities?.extensionProviders ?? []).map(({ id }) => id),
        // Custom providers register their manifests when provider status loads (ADR 0017).
        ...(providerCapabilities?.providers ?? [])
          .map(({ providerId }) => providerId)
          .filter((providerId) => getProviderManifest(providerId)?.origin === 'custom'),
        ...Object.keys(providerDefaults),
        defaultProviderId,
      ]
        .filter((providerId, index, all) => all.indexOf(providerId) === index)
        .sort(compareGenerationProviderPresentation),
    [defaultProviderId, providerCapabilities, providerDefaults],
  );

  return (
    <Dialog
      open={isOpen}
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
      onOpenChangeComplete={props.onOpenChangeComplete}
    >
      <DialogContent
        ref={setDialogRef}
        showCloseButton={false}
        initialFocus="[data-settings-close]"
        aria-labelledby="studio-settings-title"
        className="studio-settings-dialog max-w-[min(1200px,calc(100%-2rem))] sm:max-w-[min(1200px,calc(100%-2rem))] gap-0 p-0"
      >
        <PortalContainerContext.Provider value={dialogContainer}>
          <div className="studio-dialog-header studio-settings-header">
            <div className="flex items-center gap-(--space-3)">
              <div className="flex size-9 items-center justify-center rounded studio-ghost-control text-[color:var(--wb-accent-ink)]">
                <Settings width={18} height={18} />
              </div>
              <h2 id="studio-settings-title" className="studio-dialog-title">
                {t('settings.chrome.title')}
              </h2>
            </div>
            <SettingsSearch
              value={search}
              onChange={setSearch}
              onSelect={(result) => showRow(result.section, result.row.id)}
            />
            <div className="flex items-center gap-(--space-2)">
              <Button
                variant="secondary"
                size="icon"
                type="button"
                aria-label={t('settings.chrome.closeSettings')}
                data-tooltip={t('settings.chrome.closeSettings')}
                data-icon-action=""
                data-settings-close
                onClick={requestClose}
              >
                <X width={18} height={18} />
              </Button>
            </div>
          </div>

          <div className="studio-settings-layout" data-view={view}>
            <nav
              className="studio-settings-nav"
              aria-label={t('settings.chrome.sections')}
              onKeyDown={moveInNavigation}
            >
              {SETTINGS_AREAS.map((area) => (
                <div key={area.labelKey} role="group" aria-label={t(area.labelKey)}>
                  <span className="studio-settings-nav-area" aria-hidden="true">
                    {t(area.labelKey)}
                  </span>
                  {area.sections.map((section) => {
                    const label = t(section.labelKey);
                    // In the list of a narrow window, no section is open.
                    const isShown = activeDomain === section.id && !(narrow && view === 'list');
                    return (
                      <Button
                        variant="ghost"
                        key={section.id}
                        type="button"
                        onClick={() => {
                          if (section.id !== activeDomain || view === 'list')
                            moveTo('section', section.id);
                        }}
                        aria-current={isShown ? 'page' : undefined}
                        aria-label={label}
                        // One Tab stop for the list; the arrow keys move inside it.
                        tabIndex={activeDomain === section.id ? 0 : -1}
                        // The wide list shows the names; the icon rail needs them beside each icon.
                        data-tooltip={iconRail ? label : undefined}
                        data-tooltip-off={iconRail ? undefined : ''}
                        data-tooltip-side="right"
                        className="studio-settings-nav-item"
                      >
                        <SettingsIcon
                          name={section.icon}

                          active={isShown}
                        />
                        <span className="studio-settings-nav-label">{label}</span>
                        <ChevronRight
                          className="studio-settings-nav-chevron"
                          width={16}
                          height={16}
                          aria-hidden="true"
                        />
                      </Button>
                    );
                  })}
                </div>
              ))}
            </nav>

            {/* Narrow windows only. A page inside the section brings its own way back. */}
            <div className="studio-settings-page" hidden={Boolean(subpage)}>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t('settings.chrome.allSections')}
                data-tooltip={t('settings.chrome.allSections')}
                onClick={() => moveTo('list')}
              >
                <ChevronLeft width={18} height={18} />
              </Button>
              <h3 tabIndex={-1}>{t(settingsSection(activeDomain).labelKey)}</h3>
            </div>

            <div
              tabIndex={-1}
              aria-busy={isLoading}
              data-motion-panel
              key={activeDomain}
              className="studio-dialog-body studio-settings-content custom-scrollbar"
            >
              {error &&
              !LOADS_ITSELF.has(activeDomain) &&
              !(activeDomain === 'library' && sourcesFailed(props)) ? (
                <SettingsProblem
                  onRetry={onRetryError ? () => void onRetryError() : null}
                  busy={isLoading}
                >
                  {error}
                </SettingsProblem>
              ) : null}

              <SettingsSubpageContext.Provider value={subpageHost}>
                <SettingsDomainContent
                  destination={destination}
                  formState={formState}
                  setFormState={changeForm}
                  onAppearanceChange={changeAppearance}
                  providerOptions={providerOptions}
                  onShowRow={showRow}
                  modal={props}
                  onClose={requestClose}
                />
              </SettingsSubpageContext.Provider>
            </div>
          </div>
        </PortalContainerContext.Provider>
        <SettingsConsentDialog consent={consent} onAnswer={answerConsent} />
        <ConfirmationModal
          isOpen={confirmDiscard}
          title={t('settings.chrome.discardTitle')}
          description={t('settings.chrome.discardDescription')}
          confirmLabel={t('settings.chrome.discardChanges')}
          cancelLabel={t('settings.chrome.keepEditing')}
          tone="warning"
          onClose={() => {
            pendingLeave.current = null;
            setConfirmDiscard(false);
          }}
          onConfirm={() => {
            setConfirmDiscard(false);
            const leave = pendingLeave.current;
            pendingLeave.current = null;
            if (leave) leave();
            else onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
};
