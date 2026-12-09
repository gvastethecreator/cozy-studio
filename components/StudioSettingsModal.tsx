import './settings/settings-compact.css';
import { Field, FieldLabel } from '@/components/ui/field';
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
import { validateOutputTemplate } from '../packages/shared/src/outputLayout';
import { SettingsGeneralPanel } from './settings/SettingsGeneralPanel';
import { SettingsOrganizationPanel } from './settings/SettingsOrganizationPanel';
import { SettingsUpdatesPanel } from './settings/SettingsUpdatesPanel';
import { SettingsDuplicatesPanel } from './settings/SettingsDuplicatesPanel';
import { SettingsLibraryArchivePanel } from './settings/SettingsLibraryArchivePanel';
import { StudioHelpGuide } from './StudioHelpGuide';
import { ConfirmationModal } from './ConfirmationModal';
import { Refresh as RefreshCw, FloppyDisk as Save, Settings, Xmark as X } from 'iconoir-react';
import type React from 'react';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BUILT_IN_GENERATION_PROVIDERS,
  compareGenerationProviderPresentation,
} from '../packages/shared/src/generationContracts';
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
  STUDIO_SETTINGS_DOMAIN_TABS,
  STUDIO_SETTINGS_GROUPS,
  visibleStudioSettingsDomainTabs,
  takeRequestedStudioSettingsDomain,
  type StudioSettingsDomainId,
} from '../lib/studioSettingsDomains';
import { SettingsFormPanel } from './settings/SettingsFormPanel';
import { useT } from '../lib/i18n';
import { en, type MessageKey } from '../lib/i18n/en';
import { SettingsOutputSourcesPanel } from './settings/SettingsOutputSourcesPanel';
import { SettingsExtensionsPanel } from './settings/SettingsExtensionsPanel';
import {
  SettingsMaintenancePanel,
  type SettingsMaintenancePanelProps,
} from './settings/SettingsMaintenancePanel';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import * as promptWizardModule from './prompt-wizard/module';

const SettingsPromptWizardPanel = lazy(promptWizardModule.loadSettingsPanel);

interface StudioSettingsModalProps {
  onExportLegacyWorkspaceSnapshot: () => void;
  isOpen: boolean;
  onClose: () => void;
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
  onUpdate: (patch: EditableStudioSettingsPatch) => void | Promise<void | boolean>;
  onRegisterOutputSource: (input: RegisterExternalOutputSourceInput) => void | Promise<void>;
  onLoadOutputSourceFiles: (sourceId: string) => void | Promise<void>;
  onImportOutputSourceFiles: (
    sourceId: string,
    files: string[],
    workspaceId?: string | null,
  ) => void | Promise<void>;
  maintenance: SettingsMaintenancePanelProps['maintenance'];
  onResetStudio: () => void | Promise<void>;
  isResettingStudio: boolean;
}

const SETTINGS_SEARCH_ITEMS: {
  domain: StudioSettingsDomainId;
  labelKey: MessageKey;
  descriptionKey: MessageKey;
  target: string;
}[] = [
  {
    domain: 'organization',
    labelKey: 'settings.search.organization.label',
    descriptionKey: 'settings.search.organization.description',
    target: 'Manage tags',
  },
  {
    domain: 'general',
    labelKey: 'settings.search.language.label',
    descriptionKey: 'settings.search.language.description',
    target: 'settings.language.label',
  },
  {
    domain: 'general',
    labelKey: 'settings.search.startupWorkflow.label',
    descriptionKey: 'settings.search.startupWorkflow.description',
    target: 'settings.general.startupWorkflow',
  },
  {
    domain: 'general',
    labelKey: 'settings.search.styleIntensity.label',
    descriptionKey: 'settings.search.styleIntensity.description',
    target: 'settings.general.styleIntensity',
  },
  {
    domain: 'general',
    labelKey: 'settings.search.referenceMode.label',
    descriptionKey: 'settings.search.referenceMode.description',
    target: 'settings.general.referenceMode',
  },
  {
    domain: 'general',
    labelKey: 'settings.search.detailedInstructions.label',
    descriptionKey: 'settings.search.detailedInstructions.description',
    target: 'settings.general.detailedInstructions',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.theme.label',
    descriptionKey: 'settings.search.theme.description',
    target: 'Theme',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.accent.label',
    descriptionKey: 'settings.search.accent.description',
    target: 'Accent: Violet',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.motion.label',
    descriptionKey: 'settings.search.motion.description',
    target: 'Motion preference',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.zoom.label',
    descriptionKey: 'settings.search.zoom.description',
    target: 'settings.appearance.zoomSensitivity',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.toolsPosition.label',
    descriptionKey: 'settings.search.toolsPosition.description',
    target: 'Tools panel position',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.jobsPosition.label',
    descriptionKey: 'settings.search.jobsPosition.description',
    target: 'Jobs panel position',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.compactControls.label',
    descriptionKey: 'settings.search.compactControls.description',
    target: 'Compact workspace controls',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.allResults.label',
    descriptionKey: 'settings.search.allResults.description',
    target: 'Show all workspace results',
  },
  {
    domain: 'appearance',
    labelKey: 'settings.search.clearReview.label',
    descriptionKey: 'settings.search.clearReview.description',
    target: 'Clear review list on startup',
  },
  {
    domain: 'providers',
    labelKey: 'settings.search.accounts.label',
    descriptionKey: 'settings.search.accounts.description',
    target: '',
  },
  {
    domain: 'providers',
    labelKey: 'settings.search.defaultProvider.label',
    descriptionKey: 'settings.search.defaultProvider.description',
    target: '',
  },
  {
    domain: 'providers',
    labelKey: 'settings.search.models.label',
    descriptionKey: 'settings.search.models.description',
    target: 'Model and execution settings',
  },
  {
    domain: 'output',
    labelKey: 'settings.search.outputDirectory.label',
    descriptionKey: 'settings.search.outputDirectory.description',
    target: 'Output directory',
  },
  {
    domain: 'output',
    labelKey: 'settings.search.folderStructure.label',
    descriptionKey: 'settings.search.folderStructure.description',
    target: 'Output folder preset',
  },
  {
    domain: 'output',
    labelKey: 'settings.search.filenamePreset.label',
    descriptionKey: 'settings.search.filenamePreset.description',
    target: 'Filename preset',
  },
  {
    domain: 'output',
    labelKey: 'settings.search.filenameTemplate.label',
    descriptionKey: 'settings.search.filenameTemplate.description',
    target: 'File name template',
  },
  {
    domain: 'library',
    labelKey: 'settings.search.externalFolder.label',
    descriptionKey: 'settings.search.externalFolder.description',
    target: 'External folder to scan',
  },
  {
    domain: 'library',
    labelKey: 'settings.search.discoverImages.label',
    descriptionKey: 'settings.search.discoverImages.description',
    target: 'Discover external images',
  },
  {
    domain: 'library',
    labelKey: 'settings.search.importSources.label',
    descriptionKey: 'settings.search.importSources.description',
    target: '',
  },
  {
    domain: 'library',
    labelKey: 'settings.search.libraryArchive.label',
    descriptionKey: 'settings.search.libraryArchive.description',
    target: 'Export this workspace',
  },
  {
    domain: 'library',
    labelKey: 'settings.search.workspaceMetadata.label',
    descriptionKey: 'settings.search.workspaceMetadata.description',
    target: 'Export workspace metadata',
  },
  {
    domain: 'extensions',
    labelKey: 'settings.search.stylePacks.label',
    descriptionKey: 'settings.search.stylePacks.description',
    target: '',
  },
  {
    domain: 'extensions',
    labelKey: 'settings.search.workflowModules.label',
    descriptionKey: 'settings.search.workflowModules.description',
    target: 'Workflow modules',
  },
  {
    domain: 'maintenance',
    labelKey: 'settings.search.agentAccess.label',
    descriptionKey: 'settings.search.agentAccess.description',
    target: 'settings.agents.access',
  },
  {
    domain: 'maintenance',
    labelKey: 'settings.search.importFolders.label',
    descriptionKey: 'settings.search.importFolders.description',
    target: 'settings.agents.importFolders',
  },
  {
    domain: 'maintenance',
    labelKey: 'settings.search.storageAudit.label',
    descriptionKey: 'settings.search.storageAudit.description',
    target: 'settings.maintenance.audit',
  },
  {
    domain: 'maintenance',
    labelKey: 'settings.search.databaseCleanup.label',
    descriptionKey: 'settings.search.databaseCleanup.description',
    target: 'settings.maintenance.planCleanup',
  },
  {
    domain: 'maintenance',
    labelKey: 'settings.search.missingThumbnails.label',
    descriptionKey: 'settings.search.missingThumbnails.description',
    target: 'settings.maintenance.planThumbnails',
  },
  {
    domain: 'maintenance',
    labelKey: 'settings.search.diagnosticLogs.label',
    descriptionKey: 'settings.search.diagnosticLogs.description',
    target: 'settings.maintenance.pruneLogs',
  },
  {
    domain: 'maintenance',
    labelKey: 'settings.search.rebuild.label',
    descriptionKey: 'settings.search.rebuild.description',
    target: 'settings.maintenance.rebuild',
  },
  {
    domain: 'help',
    labelKey: 'settings.search.updateNotifications.label',
    descriptionKey: 'settings.search.updateNotifications.description',
    target: 'Notify me about updates',
  },
  {
    domain: 'help',
    labelKey: 'settings.search.updates.label',
    descriptionKey: 'settings.search.updates.description',
    target: 'Check for updates',
  },
  {
    domain: 'help',
    labelKey: 'settings.search.gettingStarted.label',
    descriptionKey: 'settings.search.gettingStarted.description',
    target: 'Getting started with Studio',
  },
];

function SettingsDomainContent({
  activeDomain,
  formState,
  setFormState,
  hasChanges,
  providerOptions,
  modal,
}: {
  activeDomain: StudioSettingsDomainId;
  formState: StudioSettingsFormState;
  setFormState: React.Dispatch<React.SetStateAction<StudioSettingsFormState>>;
  hasChanges: boolean;
  providerOptions: string[];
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
    onRegisterOutputSource,
    onExportLegacyWorkspaceSnapshot,
    maintenance,
    isResettingStudio,
    onResetStudio,
  } = modal;
  const formDisabled = isSaving || !settings;
  const domainLabelKey = STUDIO_SETTINGS_DOMAIN_TABS.find(
    (tab) => tab.id === activeDomain,
  )?.labelKey;
  const domainLabel = domainLabelKey ? t(domainLabelKey) : undefined;
  switch (activeDomain) {
    case 'general':
      return (
        <fieldset disabled={formDisabled}>
          <legend className="sr-only">{domainLabel}</legend>
          <SettingsGeneralPanel value={formState} onChange={setFormState} />
        </fieldset>
      );
    case 'help':
      return (
        <div className="settings-form-stack">
          <fieldset disabled={formDisabled}>
            <legend className="sr-only">{domainLabel}</legend>
            <label className="settings-row">
              <span>
                <strong>Notify me about updates</strong>
                <small>Studio checks when it starts; this adds an hourly check.</small>
              </span>
              <Switch
                aria-label="Notify me about updates"
                checked={formState.notifyOnUpdates}
                onCheckedChange={(nextChecked) =>
                  setFormState((current) => ({
                    ...current,
                    notifyOnUpdates: nextChecked,
                  }))
                }
              />
            </label>
          </fieldset>
          <SettingsUpdatesPanel
            hasUnsavedChanges={hasChanges}
            channel={formState.updateChannel}
            onChannelChange={(updateChannel) =>
              setFormState((current) => ({ ...current, updateChannel }))
            }
            disabled={formDisabled}
          />
          <StudioHelpGuide />
        </div>
      );
    case 'organization':
      return <SettingsOrganizationPanel />;
    case 'extensions':
      return <SettingsExtensionsPanel />;
    case 'prompt-wizard':
      return (
        <Suspense fallback={null}>
          <SettingsPromptWizardPanel />
        </Suspense>
      );
    case 'maintenance':
      return (
        <div className="settings-form-stack">
          <fieldset className="settings-group" disabled={formDisabled}>
            <legend className="sr-only">{t('settings.agents.heading')}</legend>
            <h3>{t('settings.agents.heading')}</h3>
            <Field className="settings-row">
              <FieldLabel aria-label={t('settings.agents.access')} className="block min-w-0">
                <strong>{t('settings.agents.access')}</strong>
                <small>{t('settings.agents.accessHint')}</small>
              </FieldLabel>
              <Select<string>
                modal={false}
                value={String(formState.mcpAccess)}
                onValueChange={(nextValue: string | null) =>
                  setFormState((current) => ({
                    ...current,
                    mcpAccess: (nextValue ?? '') as StudioSettingsFormState['mcpAccess'],
                  }))
                }
                items={[
                  { value: String('off'), label: String(t('settings.agents.access.off')) },
                  { value: String('read'), label: String(t('settings.agents.access.read')) },
                  {
                    value: String('organize'),
                    label: String(t('settings.agents.access.organize')),
                  },
                  { value: String('write'), label: String(t('settings.agents.access.write')) },
                ]}
              >
                <SelectTrigger className="" aria-label={t('settings.agents.access')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={String('off')}>{t('settings.agents.access.off')}</SelectItem>
                  <SelectItem value={String('read')}>{t('settings.agents.access.read')}</SelectItem>
                  <SelectItem value={String('organize')}>
                    {t('settings.agents.access.organize')}
                  </SelectItem>
                  <SelectItem value={String('write')}>
                    {t('settings.agents.access.write')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <label className="settings-row">
              <span>
                <strong>{t('settings.agents.importFolders')}</strong>
                <small>{t('settings.agents.importFoldersHint')}</small>
              </span>
              <Textarea
                className=""
                aria-label={t('settings.agents.importFolders')}
                rows={3}
                value={formState.mcpAllowedImportRoots}
                onChange={(event) =>
                  setFormState((current) => ({
                    ...current,
                    mcpAllowedImportRoots: event.target.value,
                  }))
                }
              />
            </label>
          </fieldset>
          <SettingsMaintenancePanel maintenance={maintenance} />
          <SettingsDuplicatesPanel />
          <details className="settings-disclosure">
            <summary>{t('settings.maintenance.repairData')}</summary>
            <p className="studio-muted text-sm mb-3">{t('settings.maintenance.rebuildHint')}</p>
            <Button
              variant="secondary"
              size="icon"
              type="button"
              aria-label={t('settings.maintenance.rebuild')}
              disabled={isResettingStudio || isSaving}
              onClick={() => void onResetStudio()}
              className=" px-3"
            >
              {isResettingStudio
                ? t('settings.maintenance.rebuilding')
                : t('settings.maintenance.rebuild')}
            </Button>
          </details>
        </div>
      );
    default:
      return (
        <div className={activeDomain === 'output' ? 'grid gap-4' : undefined}>
          <fieldset disabled={formDisabled} className="min-w-0">
            <legend className="sr-only">{domainLabel}</legend>
            <SettingsFormPanel
              domain={activeDomain}
              formState={formState}
              onFormChange={setFormState}
              libraryDir={libraryDir}
              providerOptions={providerOptions}
              providerCapabilities={providerCapabilities}
              providerRuntimePreflight={providerRuntimePreflight}
              onRefreshProviders={onRefresh}
            />
          </fieldset>
          {activeDomain === 'library' && (
            <>
              <SettingsOutputSourcesPanel
                outputSources={outputSources}
                outputSourceFiles={outputSourceFiles}
                loadingOutputSourceFiles={loadingOutputSourceFiles}
                importingOutputSources={importingOutputSources}
                isLoadingOutputSources={isLoadingOutputSources}
                isRegisteringOutputSource={isRegisteringOutputSource}
                onLoadOutputSourceFiles={onLoadOutputSourceFiles}
                onImportOutputSourceFiles={onImportOutputSourceFiles}
                onRegisterOutputSource={onRegisterOutputSource}
              />
              <SettingsLibraryArchivePanel />
              <details className="settings-disclosure mt-4">
                <summary>Export workspace metadata</summary>
                <p className="my-2 text-xs studio-muted">
                  Exports settings only. Image files are not included; this is not a library backup.
                </p>
                <Button
                  variant="secondary"
                  type="button"
                  aria-label="Export workspace metadata"
                  onClick={onExportLegacyWorkspaceSnapshot}
                  className=" px-3"
                >
                  Export legacy snapshot
                </Button>
              </details>
            </>
          )}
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
  onSelect: (domain: StudioSettingsDomainId, target: string) => void;
}) {
  const { t } = useT();
  const query = value.trim().toLowerCase();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsId = useId();
  const results = query
    ? SETTINGS_SEARCH_ITEMS.filter((item) =>
        `${t(item.labelKey)} ${t(item.descriptionKey)}`.toLowerCase().includes(query),
      )
    : [];
  return (
    <form
      className="settings-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const firstResult = results[0];
        if (firstResult) onSelect(firstResult.domain, firstResult.target);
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
        className=""
        type="search"
        aria-label={t('settings.search.label')}
        aria-controls={query ? resultsId : undefined}
        placeholder={t('settings.search.placeholder')}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {query && (
        <div
          id={resultsId}
          className="settings-search-results"
          aria-label={t('settings.search.results')}
        >
          {results.map((item) => (
            <Button
              variant="ghost"
              key={item.labelKey}
              type="button"
              onClick={() => onSelect(item.domain, item.target)}
              className="studio-menu-item"
            >
              <strong>{t(item.labelKey)}</strong>
              <small>{t(item.descriptionKey)}</small>
            </Button>
          ))}
          {results.length === 0 && <p role="status">{t('settings.search.empty')}</p>}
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
              className=" px-4"
            >
              {t('settings.chrome.discard')}
            </Button>
          )}
        </>
      )}
      <Button variant="secondary" type="button" onClick={onClose} className=" px-4">
        {t('settings.chrome.close')}
      </Button>
      {showChanges && (
        <Button
          variant={canSave ? 'default' : 'secondary'}
          type="button"
          onClick={onSave}
          disabled={!canSave}
          className=" "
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

/** `target` is a control's aria-label, or the message key of a translated one. */
function focusSettingsControl(
  dialog: HTMLDivElement | null,
  target: string,
  translate: (key: MessageKey) => string,
) {
  const panel = dialog?.querySelector<HTMLElement>('.studio-settings-content');
  const label = Object.hasOwn(en, target) ? translate(target as MessageKey) : target;
  const control = target
    ? panel?.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`)
    : panel?.querySelector<HTMLElement>('button, input, select');
  for (
    let ancestor = control?.parentElement;
    ancestor && ancestor !== panel;
    ancestor = ancestor.parentElement
  ) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
  }
  (control ?? panel)?.focus();
  control?.scrollIntoView({ block: 'nearest' });
}

export const StudioSettingsModal: React.FC<StudioSettingsModalProps> = (props) => {
  const { t } = useT();
  const { isOpen, onClose, settings, isLoading, isSaving, error, onRefresh, onUpdate } = props;
  const [formState, setFormState] = useState<StudioSettingsFormState>(
    createInitialStudioSettingsFormState,
  );
  const [activeDomain, setActiveDomain] = useState<StudioSettingsDomainId>('general');
  useEffect(() => {
    if (!isOpen) return;
    const requested = takeRequestedStudioSettingsDomain();
    if (requested) setActiveDomain(requested);
  }, [isOpen]);
  const { preferences, savedPreferences, previewPreferences, commitPreferences } = useTheme();
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!isOpen) previewPreferences(null);
  }, [isOpen, previewPreferences]);
  useEffect(() => () => previewPreferences(null), [previewPreferences]);
  const dirtyRef = useRef(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const requestClose = () => {
    if (isSaving) return;
    if (dirtyRef.current) setConfirmDiscard(true);
    else onClose();
  };
  const dialogRef = useRef<HTMLDivElement>(null);

  const searchTarget = useRef<string | null>(null);
  const selectSearchTarget = (domain: StudioSettingsDomainId, target: string) => {
    if (domain === activeDomain) focusSettingsControl(dialogRef.current, target, t);
    else searchTarget.current = target;
    setActiveDomain(domain);
    setSearch('');
  };
  useLayoutEffect(() => {
    if (searchTarget.current === null) return;
    focusSettingsControl(dialogRef.current, searchTarget.current, t);
    searchTarget.current = null;
  }, [activeDomain, dialogRef, t]);

  const [savedForm, setSavedForm] = useState(createInitialStudioSettingsFormState);
  const savedFormRef = useRef(savedForm);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (isOpen && settings) {
      const next = getStudioSettingsFormState(settings);
      const reopening = !wasOpen.current;
      setFormState((current) =>
        reopening || JSON.stringify(current) === JSON.stringify(savedFormRef.current)
          ? next
          : current,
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
  const fileNameError = validateOutputTemplate(formState.outputFileNameTemplate);

  const { defaultProviderId, providerDefaults } = formState;

  const providerOptions = useMemo(
    () =>
      [...BUILT_IN_GENERATION_PROVIDERS, ...Object.keys(providerDefaults), defaultProviderId]
        .filter((providerId, index, all) => all.indexOf(providerId) === index)
        .sort(compareGenerationProviderPresentation),
    [defaultProviderId, providerDefaults],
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
        ref={dialogRef}
        showCloseButton={false}
        initialFocus={`[aria-label="${t('settings.chrome.closeSettings')}"]`}
        aria-labelledby="studio-settings-title"
        className="studio-settings-dialog max-w-[min(1200px,calc(100%-2rem))] sm:max-w-[min(1200px,calc(100%-2rem))] gap-0 p-0"
      >
        <div className="studio-dialog-header">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded studio-ghost-control text-[color:var(--wb-accent)]">
              <Settings width={18} height={18} />
            </div>
            <div>
              <h2 id="studio-settings-title" className="studio-dialog-title">
                {t('settings.chrome.title')}
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="icon"
              type="button"
              aria-label={t('settings.chrome.refresh')}
              onClick={() => void onRefresh()}
              disabled={isLoading}
              className=" "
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
              onClick={requestClose}
              className=""
            >
              <X width={18} height={18} />
            </Button>
          </div>
        </div>

        <SettingsSearch value={search} onChange={setSearch} onSelect={selectSearchTarget} />
        <div className="studio-settings-layout">
          <Field className="studio-settings-section-select">
            <FieldLabel aria-label={t('settings.chrome.sectionLabel')} className="block min-w-0">
              {t('settings.chrome.section')}
            </FieldLabel>
            <Select<string>
              modal={false}
              value={String(activeDomain)}
              onValueChange={(nextValue: string | null) =>
                setActiveDomain((nextValue ?? '') as StudioSettingsDomainId)
              }
              items={[
                ...[
                  visibleStudioSettingsDomainTabs().map((tab) => ({
                    value: String(tab.id),
                    label:
                      String(t(tab.labelKey)) +
                      ' ' +
                      String(
                        tab.id === 'output' && fileNameError
                          ? ` ${t('settings.chrome.error')}`
                          : '',
                      ),
                  })),
                ]
                  .flat()
                  .filter((item) => item != null && typeof item === 'object'),
              ]}
            >
              <SelectTrigger className="" aria-label={t('settings.chrome.sectionLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {visibleStudioSettingsDomainTabs().map((tab) => (
                  <SelectItem key={tab.id} value={String(tab.id)}>
                    {t(tab.labelKey)}
                    {tab.id === 'output' && fileNameError ? ` ${t('settings.chrome.error')}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <nav className="studio-settings-nav" aria-label={t('settings.chrome.sections')}>
            {STUDIO_SETTINGS_GROUPS.map((group) => (
              <div
                key={group.labelKey}
                className="studio-settings-nav-group"
                role="group"
                aria-label={t(group.labelKey)}
              >
                <h3>{t(group.labelKey)}</h3>
                {visibleStudioSettingsDomainTabs()
                  .filter((tab) =>
                    (group.domains as readonly StudioSettingsDomainId[]).includes(tab.id),
                  )
                  .map((tab) => (
                    <Button
                      variant="ghost"
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveDomain(tab.id)}
                      aria-current={activeDomain === tab.id ? 'page' : undefined}
                      className={`studio-tab ${activeDomain === tab.id ? 'is-active' : ''}`}
                    >
                      {t(tab.labelKey)}
                      {tab.id === 'output' && fileNameError ? (
                        <>
                          {' '}
                          <span className="text-[color:var(--wb-danger)]">
                            {t('settings.chrome.error')}
                          </span>
                        </>
                      ) : null}
                    </Button>
                  ))}
              </div>
            ))}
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
                className="studio-list-row mb-4 px-3 py-2 text-sm text-[color:var(--wb-danger)] [overflow-wrap:anywhere]"
              >
                {error}
              </div>
            )}

            <SettingsDomainContent
              activeDomain={activeDomain}
              formState={formState}
              setFormState={setFormState}
              hasChanges={hasChanges}
              providerOptions={providerOptions}
              modal={props}
            />
          </div>
        </div>
        <SettingsDialogActions
          showChanges={
            (activeDomain !== 'organization' && activeDomain !== 'prompt-wizard') || hasChanges
          }
          hasChanges={hasChanges}
          isSaving={isSaving}
          fileNameError={fileNameError}
          canSave={canSave}
          onFixFileName={() => selectSearchTarget('output', 'File name template')}
          onDiscard={() => {
            setFormState(savedForm);
            previewPreferences(null);
          }}
          onClose={requestClose}
          onSave={handleSave}
        />
        <ConfirmationModal
          isOpen={confirmDiscard}
          title={t('settings.chrome.discardTitle')}
          description={t('settings.chrome.discardDescription')}
          confirmLabel={t('settings.chrome.discardChanges')}
          cancelLabel={t('settings.chrome.keepEditing')}
          tone="warning"
          onClose={() => setConfirmDiscard(false)}
          onConfirm={() => {
            setConfirmDiscard(false);
            previewPreferences(null);
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
};
