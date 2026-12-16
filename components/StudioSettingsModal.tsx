import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CozyLoader as LoaderCircle } from './CozyMascot';
import { useTheme } from '../hooks/useTheme';
import { outputTemplateText, validateOutputTemplate } from '../packages/shared/src/outputLayout';
import { SettingsGeneralPanel } from './settings/SettingsGeneralPanel';
import { SettingsOrganizationPanel } from './settings/SettingsOrganizationPanel';
import { SettingsUpdatesPanel } from './settings/SettingsUpdatesPanel';
import { SettingsDuplicatesPanel } from './settings/SettingsDuplicatesPanel';
import { SettingsLibraryArchivePanel } from './settings/SettingsLibraryArchivePanel';
import { StudioHelpGuide } from './StudioHelpGuide';
import { SettingsAboutPanel } from './settings/SettingsAboutPanel';
import { ConfirmationModal } from './ConfirmationModal';
import {
  IconRefresh as RefreshCw,
  IconDeviceFloppyFilled as Save,
  IconSearchFilled as Search,
  IconSettingsFilled as Settings,
  IconX as X,
} from '@tabler/icons-react';
import type React from 'react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BUILT_IN_GENERATION_PROVIDERS } from '../packages/shared/src/generationContracts';
import {
  compareGenerationProviderPresentation,
  getProviderManifest,
} from '../packages/shared/src/providers/registry';
import type {
  ExternalOutputSourceFile,
  ExternalOutputSourcesResponse,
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
import {
  buildStudioSettingsPatch,
  createInitialStudioSettingsFormState,
  getStudioSettingsFormState,
  type StudioSettingsFormState,
} from '../lib/studioSettingsForm';
import {
  STUDIO_OPEN_SETTINGS_EVENT,
  visibleStudioSettingsDomainTabs,
  takeRequestedStudioSettingsDomain,
  takeRequestedStudioSettingsRow,
  type StudioSettingsDomainId,
} from '../lib/studioSettingsDomains';
import {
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
  SettingsRow,
  SettingsSubpageContext,
  type SettingsSubpageHost,
} from './settings/SettingsLayout';
import { useT } from '../lib/i18n';
import { EmptyState } from './EmptyState';
import { SettingsOutputSourcesPanel } from './settings/SettingsOutputSourcesPanel';
import { SettingsExtensionsPanel } from './settings/SettingsExtensionsPanel';
import { CodeExtensionsPanel } from './extensions/CodeExtensionsPanel';
import {
  SettingsMaintenancePanel,
  type SettingsMaintenancePanelProps,
} from './settings/SettingsMaintenancePanel';
import {
  SettingsUserStylesPanel,
  SettingsWorkspaceStylesPanel,
} from './settings/SettingsStylesPanel';
import { SettingsWorkspacesPanel } from './settings/SettingsWorkspacesPanel';
import { SettingsWildcardsPanel } from './settings/SettingsWildcardsPanel';
import { SettingsHelpersPanel } from './settings/SettingsHelpersPanel';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { PortalContainerContext } from '@/lib/portal-container';
import * as promptWizardModule from './prompt-wizard/module';
import { localizedServerText } from '../lib/serverText';

/** The duplicate import policy: one row per case, the first choice is the default. */
const DUPLICATE_POLICY_ROWS = [
  {
    row: 'duplicateSameWorkspace',
    key: 'sameWorkspace',
    choices: [
      { value: 'link', label: 'settings.duplicates.policy.sameWorkspace.link' },
      { value: 'import', label: 'settings.duplicates.policy.sameWorkspace.import' },
    ],
  },
  {
    row: 'duplicateOtherWorkspace',
    key: 'otherWorkspace',
    choices: [
      { value: 'import', label: 'settings.duplicates.policy.otherWorkspace.import' },
      { value: 'skip', label: 'settings.duplicates.policy.otherWorkspace.skip' },
    ],
  },
  {
    row: 'duplicateTrash',
    key: 'trash',
    choices: [
      { value: 'restore', label: 'settings.duplicates.policy.trash.restore' },
      { value: 'import', label: 'settings.duplicates.policy.trash.import' },
    ],
  },
] as const;

const MCP_ACCESS_LEVELS = ['off', 'read', 'organize', 'write'] as const;

const SettingsPromptWizardPanel = lazy(promptWizardModule.loadSettingsPanel);

interface StudioSettingsModalProps {
  onExportLegacyWorkspaceSnapshot: () => void;
  isOpen: boolean;
  onClose: () => void;
  onOpenSetup?: () => void;
  onOpenNews?: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  settings: EditableStudioSettings | null;
  libraryDir: string | null;
  isLoading: boolean;
  isSaving: boolean;
  providerCapabilities: GenerationProviderCapabilitiesResponse | null;
  providerRuntimePreflight: GenerationProviderRuntimePreflightResponse | null;
  outputSources: ExternalOutputSourcesResponse | null;
  outputSourceFiles: Record<string, ExternalOutputSourceFile[]>;
  isLoadingOutputSources: boolean;
  loadingOutputSourceFiles: Record<string, boolean>;
  isRegisteringOutputSource: boolean;
  importingOutputSources: Record<string, boolean>;
  error: string | null;
  onRefresh: () => void | Promise<void>;
  onRefreshOutputSources?: (options?: { probe?: boolean }) => void | Promise<void>;
  onUpdate: (patch: EditableStudioSettingsPatch) => void | Promise<void | boolean>;
  onRegisterOutputSource: (input: RegisterExternalOutputSourceInput) => void | Promise<void>;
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
  onResetStudio: () => void | Promise<void>;
  isResettingStudio: boolean;
}

function SettingsDomainContent({
  activeDomain,
  formState,
  setFormState,
  hasChanges,
  providerOptions,
  onShowRow,
  modal,
}: {
  activeDomain: StudioSettingsDomainId;
  formState: StudioSettingsFormState;
  setFormState: React.Dispatch<React.SetStateAction<StudioSettingsFormState>>;
  hasChanges: boolean;
  providerOptions: string[];
  onShowRow: (section: StudioSettingsDomainId, row: SettingsRowId) => void;
  modal: StudioSettingsModalProps;
}) {
  const { t } = useT();
  const {
    isSaving,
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
    onExportLegacyWorkspaceSnapshot,
    maintenance,
    isResettingStudio,
    onResetStudio,
  } = modal;
  const formDisabled = isSaving || !settings;
  const domainLabel = t(settingsSection(activeDomain).labelKey);
  const formPanel = (domain: 'appearance' | 'providers' | 'output' | 'library') => (
    <fieldset disabled={formDisabled} className="min-w-0">
      <legend className="sr-only">{domainLabel}</legend>
      <SettingsFormPanel
        domain={domain}
        formState={formState}
        onFormChange={setFormState}
        libraryDir={libraryDir}
        providerOptions={providerOptions}
        providerCapabilities={providerCapabilities}
        providerRuntimePreflight={providerRuntimePreflight}
        onRefreshProviders={onRefresh}
      />
    </fieldset>
  );
  switch (activeDomain) {
    case 'general':
      return (
        <fieldset disabled={formDisabled} className="min-w-0">
          <legend className="sr-only">{domainLabel}</legend>
          <SettingsGeneralPanel
            value={formState}
            onChange={setFormState}
            onOpenSetup={hasChanges ? undefined : modal.onOpenSetup}
          />
        </fieldset>
      );
    case 'appearance':
    case 'providers':
    case 'output':
      return formPanel(activeDomain);
    case 'library':
      return (
        <div className="settings-form-stack">
          {formPanel('library')}
          <SettingsGroup id="library.sources">
            <SettingsRow id="importSources" layout="stack">
              <SettingsOutputSourcesPanel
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
              />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup id="library.organization">
            <SettingsRow id="tagsCollections" layout="stack">
              <SettingsOrganizationPanel />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup id="library.archive">
            <SettingsRow id="libraryArchive" layout="stack">
              <SettingsLibraryArchivePanel />
            </SettingsRow>
            <SettingsRow id="workspaceMetadata">
              <Button
                variant="secondary"
                type="button"
                aria-label={t('settings.library.exportWorkspaceMetadata')}
                onClick={onExportLegacyWorkspaceSnapshot}
              >
                {t('settings.library.exportMetadataAction')}
              </Button>
            </SettingsRow>
          </SettingsGroup>
        </div>
      );
    case 'workspaces':
      return (
        <SettingsWorkspacesPanel
          formState={formState}
          libraryDir={libraryDir}
          onShowRow={onShowRow}
        />
      );
    case 'styles':
      return (
        <div className="settings-form-stack">
          <SettingsGroup id="styles.packs">
            <SettingsRow id="stylePacks" layout="stack">
              <SettingsExtensionsPanel />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup id="styles.user">
            <SettingsRow id="userStyles" layout="stack">
              <SettingsUserStylesPanel />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup id="styles.workspace">
            <SettingsRow id="workspaceStyles" layout="stack">
              <SettingsWorkspaceStylesPanel />
            </SettingsRow>
          </SettingsGroup>
        </div>
      );
    case 'wildcards':
      return <SettingsWildcardsPanel />;
    case 'helpers':
      return <SettingsHelpersPanel />;
    case 'extensions':
      return (
        <div className="settings-form-stack">
          <SettingsGroup id="extensions.code">
            <SettingsRow id="codeExtensions" layout="stack">
              <CodeExtensionsPanel onRefreshProviders={onRefresh} />
            </SettingsRow>
          </SettingsGroup>
        </div>
      );
    case 'prompt-wizard':
      return (
        <div data-settings-row="promptWizard">
          <Suspense fallback={null}>
            <SettingsPromptWizardPanel />
          </Suspense>
        </div>
      );
    case 'maintenance':
      return (
        <div className="settings-form-stack">
          <SettingsGroup id="maintenance.storage">
            <SettingsRow id="storage" layout="stack">
              <SettingsMaintenancePanel
                maintenance={maintenance}
                providerCapabilities={providerCapabilities}
              />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup id="maintenance.duplicates">
            <fieldset disabled={formDisabled} className="min-w-0">
              <legend className="sr-only">{t('settings.duplicates.policyHeading')}</legend>
              {DUPLICATE_POLICY_ROWS.map(({ row, key, choices }) => (
                <SettingsRow key={row} id={row}>
                  <div
                    className="settings-segmented"
                    role="radiogroup"
                    aria-label={t(`settings.row.${row}`)}
                  >
                    {choices.map(({ value, label }) => (
                      <Button
                        key={value}
                        variant="ghost"
                        type="button"
                        role="radio"
                        aria-checked={formState.duplicateImports[key] === value}
                        className="studio-segment"
                        data-tooltip={t(`${label}.tip`)}
                        onClick={() =>
                          setFormState((current) => ({
                            ...current,
                            duplicateImports: { ...current.duplicateImports, [key]: value },
                          }))
                        }
                      >
                        {t(label)}
                      </Button>
                    ))}
                  </div>
                </SettingsRow>
              ))}
            </fieldset>
            <SettingsRow id="duplicates" layout="stack">
              <SettingsDuplicatesPanel />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup id="maintenance.repair">
            <SettingsRow id="rebuild">
              <Button
                variant="secondary"
                type="button"
                aria-label={t('settings.maintenance.rebuild')}
                disabled={isResettingStudio || isSaving}
                onClick={() => void onResetStudio()}
              >
                {isResettingStudio
                  ? t('settings.maintenance.rebuilding')
                  : t('settings.maintenance.rebuildAction')}
              </Button>
            </SettingsRow>
          </SettingsGroup>
          <fieldset disabled={formDisabled} className="min-w-0">
            <legend className="sr-only">{t('settings.agents.heading')}</legend>
            <SettingsGroup id="maintenance.agents">
              <SettingsRow id="agentAccess">
                <Select<string>
                  modal={false}
                  value={String(formState.mcpAccess)}
                  onValueChange={(nextValue: string | null) =>
                    setFormState((current) => ({
                      ...current,
                      mcpAccess: (nextValue ?? '') as StudioSettingsFormState['mcpAccess'],
                    }))
                  }
                  items={MCP_ACCESS_LEVELS.map((level) => ({
                    value: level,
                    label: t(`settings.agents.access.${level}`),
                  }))}
                >
                  <SelectTrigger aria-label={t('settings.agents.access')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MCP_ACCESS_LEVELS.map((level) => (
                      <SelectItem key={level} value={level}>
                        {t(`settings.agents.access.${level}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingsRow>
              <SettingsRow id="importFolders" layout="stack">
                <Textarea
                  aria-label={t('settings.agents.importFolders')}
                  placeholder={t('settings.agents.importFoldersPlaceholder')}
                  rows={3}
                  value={formState.mcpAllowedImportRoots}
                  onChange={(event) =>
                    setFormState((current) => ({
                      ...current,
                      mcpAllowedImportRoots: event.target.value,
                    }))
                  }
                />
              </SettingsRow>
            </SettingsGroup>
          </fieldset>
        </div>
      );
    case 'updates':
      return (
        <div className="settings-form-stack">
          <SettingsGroup id="updates.studio">
            <SettingsUpdatesPanel
              onOpenNews={modal.onOpenNews}
              hasUnsavedChanges={hasChanges}
              channel={formState.updateChannel}
              onChannelChange={(updateChannel) =>
                setFormState((current) => ({ ...current, updateChannel }))
              }
              disabled={formDisabled}
            />
            <fieldset disabled={formDisabled} className="min-w-0">
              <legend className="sr-only">{domainLabel}</legend>
              <SettingsRow id="notifyUpdates">
                <Switch
                  aria-label={t('settings.row.notifyUpdates')}
                  checked={formState.notifyOnUpdates}
                  onCheckedChange={(nextChecked) =>
                    setFormState((current) => ({ ...current, notifyOnUpdates: nextChecked }))
                  }
                />
              </SettingsRow>
            </fieldset>
          </SettingsGroup>
        </div>
      );
    case 'help':
      return (
        <div className="settings-form-stack">
          <SettingsGroup id="help.about">
            <SettingsRow id="aboutStudio" layout="stack">
              <SettingsAboutPanel />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup id="help.guide">
            <SettingsRow id="gettingStarted" layout="stack">
              <StudioHelpGuide />
            </SettingsRow>
          </SettingsGroup>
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
  const results = searchSettings(
    query,
    t,
    visibleStudioSettingsDomainTabs().map((section) => section.id),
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

function SettingsDialogActions({
  showChanges,
  hasChanges,
  isSaving,
  fileNameError,
  canSave,
  onFixFileName,
  onDiscard,
  onClose,
  onSave,
}: {
  showChanges: boolean;
  hasChanges: boolean;
  isSaving: boolean;
  fileNameError: string | null;
  canSave: boolean;
  onFixFileName: () => void;
  onDiscard: () => void;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  const { t } = useT();
  return (
    <div className="studio-dialog-actions">
      {showChanges && (
        <>
          <span role="status" className="mr-auto text-xs studio-muted">
            {fileNameError ? (
              <span className="text-[color:var(--wb-danger)]">
                <span className="block">{fileNameError}</span>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={onFixFileName}
                  className="studio-hit-target underline"
                >
                  {t('settings.chrome.fixFilename')}
                </Button>
              </span>
            ) : isSaving ? (
              t('settings.chrome.savingSettings')
            ) : hasChanges ? (
              t('settings.chrome.unsaved')
            ) : null}
          </span>
          {hasChanges && (
            <Button
              variant="secondary"
              type="button"
              disabled={isSaving}
              onClick={onDiscard}
              className="px-(--space-4)"
            >
              {t('settings.chrome.discard')}
            </Button>
          )}
        </>
      )}
      <Button variant="secondary" type="button" onClick={onClose} className="px-(--space-4)">
        {t('settings.chrome.close')}
      </Button>
      {showChanges && (
        <Button
          variant={canSave ? 'default' : 'secondary'}
          type="button"
          onClick={onSave}
          disabled={!canSave}
        >
          {isSaving ? (
            <LoaderCircle size={15} className="animate-spin" />
          ) : (
            <Save width={15} height={15} />
          )}
          {isSaving ? t('settings.chrome.saving') : t('settings.chrome.save')}
        </Button>
      )}
    </div>
  );
}

function findSettingsRowElement(root: HTMLElement | null, rowId: SettingsRowId | null) {
  if (!root || !rowId) return null;
  const direct = root.querySelector<HTMLElement>(`[data-settings-row="${CSS.escape(rowId)}"]`);
  if (direct) return direct;
  const fallbackId = settingsRow(rowId)?.fallbackRow;
  return fallbackId
    ? root.querySelector<HTMLElement>(`[data-settings-row="${CSS.escape(fallbackId)}"]`)
    : null;
}

/** Shows a row: opens its disclosures, scrolls to it, focuses its control and flashes it. */
function focusSettingsRow(dialog: HTMLDivElement | null, rowId: SettingsRowId | null) {
  const panel = dialog?.querySelector<HTMLElement>('.studio-settings-content');
  if (!panel) return;
  const row = findSettingsRowElement(panel, rowId);
  for (
    let ancestor = row?.parentElement;
    ancestor && ancestor !== panel;
    ancestor = ancestor.parentElement
  ) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
  }
  const control = row?.querySelector<HTMLElement>(
    ':is(button, input, select, textarea, [role="switch"], [role="combobox"], [role="radio"][tabindex="0"], [role="slider"]):not(.settings-info):not(:disabled)',
  );
  // A list without items (for example, no installed extensions) has no control to focus.
  if (row && !control) row.tabIndex = -1;
  (control ?? row ?? panel).focus({ preventScroll: true });
  row?.scrollIntoView({ block: 'center' });
  if (row) {
    row.dataset.flash = 'true';
    window.setTimeout(() => delete row.dataset.flash, 1400);
  }
}

export const StudioSettingsModal: React.FC<StudioSettingsModalProps> = (props) => {
  const { t } = useT();
  const { isOpen, onClose, settings, isLoading, isSaving, error, onRefresh, onUpdate } = props;
  const [formState, setFormState] = useState<StudioSettingsFormState>(
    createInitialStudioSettingsFormState,
  );
  const [activeDomain, setActiveDomain] = useState<StudioSettingsDomainId>('general');
  const pendingRow = useRef<{ row: SettingsRowId; opening: boolean } | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const dirtyRef = useRef(false);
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
    if (isSaving) return;
    pendingLeave.current = null;
    if (dirtyRef.current || subpageDirtyRef.current) setConfirmDiscard(true);
    else onClose();
  };
  useEffect(() => {
    if (!isOpen) return;
    const requested = takeRequestedStudioSettingsDomain();
    const row = takeRequestedStudioSettingsRow();
    if (requested) setActiveDomain(requested);
    if (row) {
      pendingRow.current = { row, opening: true };
      setFocusRequest((count) => count + 1);
    }
  }, [isOpen]);
  // A link inside open Settings (such as a module's gear) moves to the section it asks for.
  useEffect(() => {
    if (!isOpen) return;
    const showRequested = () => {
      const requested = takeRequestedStudioSettingsDomain();
      const row = takeRequestedStudioSettingsRow();
      confirmLeave(() => {
        if (requested) setActiveDomain(requested);
        if (row) {
          pendingRow.current = { row, opening: false };
          setFocusRequest((count) => count + 1);
        }
      });
    };
    window.addEventListener(STUDIO_OPEN_SETTINGS_EVENT, showRequested);
    return () => window.removeEventListener(STUDIO_OPEN_SETTINGS_EVENT, showRequested);
  }, [isOpen, confirmLeave]);
  const { preferences, savedPreferences, previewPreferences, commitPreferences } = useTheme();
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
      setActiveDomain(section);
      setSearch('');
      setFocusRequest((count) => count + 1);
    });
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

  const [savedForm, setSavedForm] = useState(createInitialStudioSettingsFormState);
  const savedFormRef = useRef(savedForm);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (isOpen && settings) {
      const next = getStudioSettingsFormState(settings);
      const reopening = !wasOpen.current;
      // Read before the ref moves: React can run the updater later.
      const previous = savedFormRef.current;
      setFormState((current) =>
        reopening || JSON.stringify(current) === JSON.stringify(previous) ? next : current,
      );
      savedFormRef.current = next;
      setSavedForm(next);
    }
    wasOpen.current = isOpen;
  }, [isOpen, settings]);
  const hasChanges =
    JSON.stringify(preferences) !== JSON.stringify(savedPreferences) ||
    JSON.stringify(buildStudioSettingsPatch(formState)) !==
      JSON.stringify(buildStudioSettingsPatch(savedForm));
  useLayoutEffect(() => {
    dirtyRef.current = hasChanges;
  }, [hasChanges]);
  const fileNameProblem = validateOutputTemplate(formState.outputFileNameTemplate);
  const fileNameError =
    fileNameProblem &&
    localizedServerText(outputTemplateText(formState.outputFileNameTemplate), fileNameProblem);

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

  const canSave = hasChanges && !fileNameError && Boolean(settings) && !isSaving && !isLoading;
  const handleSave = async () => {
    if (!canSave) return;
    const nextAppearance = { ...preferences };
    const saved = await onUpdate(buildStudioSettingsPatch(formState));
    if (saved !== false) commitPreferences(nextAppearance);
  };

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
                aria-label={t('settings.chrome.refresh')}
                onClick={() => void onRefresh()}
                disabled={isLoading}
              >
                {isLoading ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <RefreshCw width={16} height={16} />
                )}
              </Button>
              <Button
                variant="secondary"
                size="icon"
                type="button"
                aria-label={t('settings.chrome.closeSettings')}
                data-icon-action=""
                data-settings-close
                onClick={requestClose}
              >
                <X width={18} height={18} />
              </Button>
            </div>
          </div>

          <div className="studio-settings-layout">
            <nav className="studio-settings-nav" aria-label={t('settings.chrome.sections')}>
              {visibleStudioSettingsDomainTabs().map((section) => {
                const label = t(section.labelKey);
                const hasError = section.id === 'output' && Boolean(fileNameError);
                return (
                  <Button
                    variant="ghost"
                    key={section.id}
                    type="button"
                    onClick={() => {
                      if (section.id !== activeDomain)
                        confirmLeave(() => setActiveDomain(section.id));
                    }}
                    aria-current={activeDomain === section.id ? 'page' : undefined}
                    aria-label={hasError ? `${label} ${t('settings.chrome.error')}` : label}
                    data-tooltip={label}
                    className="studio-settings-nav-item"
                  >
                    <SettingsIcon
                      name={section.icon}

                      active={activeDomain === section.id}
                    />
                    <span className="studio-settings-nav-label">{label}</span>
                    {hasError ? (
                      <span className="studio-settings-nav-error" aria-hidden="true" />
                    ) : null}
                  </Button>
                );
              })}
            </nav>

            <div
              tabIndex={-1}
              aria-busy={isLoading || isSaving}
              data-motion-panel
              key={activeDomain}
              className="studio-dialog-body studio-settings-content custom-scrollbar"
            >
              {error && (
                <div
                  role="alert"
                  className="studio-list-row mb-(--space-4) px-(--space-3) py-(--space-2) text-sm text-[color:var(--wb-danger)] [overflow-wrap:anywhere]"
                >
                  {error}
                </div>
              )}

              <SettingsSubpageContext.Provider value={subpageHost}>
                <SettingsDomainContent
                  activeDomain={activeDomain}
                  formState={formState}
                  setFormState={setFormState}
                  hasChanges={hasChanges}
                  providerOptions={providerOptions}
                  onShowRow={showRow}
                  modal={props}
                />
              </SettingsSubpageContext.Provider>
            </div>
          </div>
          {subpage ? null : (
            <SettingsDialogActions
              showChanges={activeDomain !== 'prompt-wizard' || hasChanges}
              hasChanges={hasChanges}
              isSaving={isSaving}
              fileNameError={fileNameError}
              canSave={canSave}
              onFixFileName={() => showRow('output', 'filenameTemplate')}
              onDiscard={() => {
                setFormState(savedForm);
                previewPreferences(null);
              }}
              onClose={requestClose}
              onSave={handleSave}
            />
          )}
        </PortalContainerContext.Provider>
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
            if (leave) return leave();
            previewPreferences(null);
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
};
