import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';

import type {
  EditableStudioSettings,
  EditableStudioSettingsPatch,
  ExternalOutputSourcesResponse,
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
  RegisteredExternalOutputSource,
  RegisterExternalOutputSourceInput,
  StorageMaintenanceAuditReport,
  StorageMaintenanceCompactResult,
  StorageMaintenanceThumbnailBackfillResult,
} from '../packages/shared/src';
import { ALREADY_IN_LIBRARY } from '../packages/shared/src';
import {
  getEditableStudioSettings,
  updateEditableStudioSettings,
} from '../services/studio-api/settings';
import {
  getGenerationProviderCapabilities,
  getGenerationProviderRuntimePreflight,
  invalidateGenerationProviderReads,
} from '../services/studio-api/providers';
import {
  getExternalOutputSources,
  importExternalOutputSourceFiles,
  listExternalOutputSourceFiles,
  registerExternalOutputSource,
  removeExternalOutputSource,
} from '../services/studio-api/outputSources';
import {
  getStorageMaintenanceAudit,
  pruneToolingLogsMaintenance,
  runStorageCompactMaintenance,
  runThumbnailBackfillMaintenance,
} from '../services/studio-api/maintenance';
import { createStudioEventStream } from '../services/studioEventSource';

import type { ToastUiActionsValue } from '../contexts/ToastUiContext';
import {
  summarizeImportOperationResult,
  describeImportSkipReason,
  countImportDuplicates,
  countNewImports,
  describeImportDuplicates,
  markImportedOutputSourceFiles,
  type OutputSourceListing,
} from '../lib/importOperation';
import { setLanguage, t } from '../lib/i18n';
import {
  getBootstrapCapabilities,
  getBootstrapRuntimePreflight,
  getBootstrapSettings,
} from '../lib/startupBootstrapCache';
import { publishWildcardSettings } from './useWildcardLists';
import { publishHelperSettings } from './useHelpers';
import { useComfyServer } from './useComfyServer';
import { withComfyServerState } from '../packages/shared/src/providerCapabilities';

interface UseStudioSettingsOptions {
  addToast?: ToastUiActionsValue['addToast'];
}

export interface StudioSettingsController {
  data: {
    settingsDomain: {
      settings: EditableStudioSettings | null;
      isLoading: boolean;
      error: string | null;
      refresh: () => Promise<void>;
      /** Saves for Settings, which shows the result itself. Throws when it was not saved. */
      update: (patch: EditableStudioSettingsPatch) => Promise<void>;
      /** Saves and says when it fails. Both send one request after another. */
      patch: (patch: EditableStudioSettingsPatch) => Promise<boolean>;
    };
    providerDomain: {
      capabilities: GenerationProviderCapabilitiesResponse | null;
      runtimePreflight: GenerationProviderRuntimePreflightResponse | null;
    };
    outputSourcesDomain: {
      outputSources: ExternalOutputSourcesResponse | null;
      outputSourceFiles: Record<string, OutputSourceListing>;
      isLoadingOutputSources: boolean;
      loadingOutputSourceFiles: Record<string, boolean>;
      isRegisteringOutputSource: boolean;
      importingOutputSources: Record<string, boolean>;
      refreshOutputSources: (options?: { probe?: boolean }) => Promise<void>;
      registerOutputSource: (input: RegisterExternalOutputSourceInput) => Promise<void>;
      /** Forgets the folder; its files and the imported images stay. The toast can undo it. */
      removeOutputSource: (source: RegisteredExternalOutputSource) => Promise<void>;
      loadOutputSourceFiles: (sourceId: string) => Promise<void>;
      importOutputSourceFiles: (
        sourceId: string,
        files: string[],
        workspaceId?: string | null,
      ) => Promise<void>;
      importAllNewOutputSourceFiles: (
        sourceId: string,
        workspaceId?: string | null,
      ) => Promise<void>;
    };
    maintenanceDomain: {
      audit: StorageMaintenanceAuditReport | null;
      thumbnailBackfillResult: StorageMaintenanceThumbnailBackfillResult | null;
      isLoadingAudit: boolean;
      runningAction: 'compact' | 'thumbnails' | 'tooling-logs' | null;
      refreshAudit: () => Promise<void>;
      compactStorage: (input?: {
        write?: boolean;
        vacuum?: boolean;
        confirm?: string | null;
      }) => Promise<StorageMaintenanceCompactResult | null>;
      backfillThumbnails: (input?: {
        write?: boolean;
        confirm?: string | null;
        limit?: number;
      }) => Promise<StorageMaintenanceThumbnailBackfillResult | null>;
      pruneToolingLogs: (input?: { retainPerTask?: number }) => Promise<void>;
    };
  };
}

export function useStudioSettings({
  addToast,
}: UseStudioSettingsOptions = {}): StudioSettingsController {
  const [settings, setSettings] = useState<EditableStudioSettings | null>(getBootstrapSettings);
  const [isLoading, setIsLoading] = useState(false);
  const [outputSources, setOutputSources] = useState<ExternalOutputSourcesResponse | null>(null);
  const [reportedCapabilities, setProviderCapabilities] =
    useState<GenerationProviderCapabilitiesResponse | null>(getBootstrapCapabilities);
  // The one readiness every surface reads: a ComfyUI provider can be `off` or `incomplete`.
  const comfyServer = useComfyServer();
  const comfyOffKey = comfyServer?.offProviders?.join(' ') ?? '';
  const comfyIncompleteKey = comfyServer?.incompleteProviders?.join(' ') ?? '';
  const providerCapabilities = useMemo(
    () =>
      withComfyServerState(reportedCapabilities, {
        offProviders: comfyOffKey.split(' '),
        incompleteProviders: comfyIncompleteKey.split(' '),
      }),
    [reportedCapabilities, comfyOffKey, comfyIncompleteKey],
  );
  const [providerRuntimePreflight, setProviderRuntimePreflight] =
    useState<GenerationProviderRuntimePreflightResponse | null>(getBootstrapRuntimePreflight);
  const [outputSourceFiles, setOutputSourceFiles] = useState<Record<string, OutputSourceListing>>(
    {},
  );
  const [isLoadingOutputSources, setIsLoadingOutputSources] = useState(false);
  const [loadingOutputSourceFiles, setLoadingOutputSourceFiles] = useState<Record<string, boolean>>(
    {},
  );
  const [isRegisteringOutputSource, setIsRegisteringOutputSource] = useState(false);
  const [importingOutputSources, setImportingOutputSources] = useState<Record<string, boolean>>({});
  const [maintenanceAudit, setMaintenanceAudit] = useState<StorageMaintenanceAuditReport | null>(
    null,
  );
  const [thumbnailBackfillResult, setThumbnailBackfillResult] =
    useState<StorageMaintenanceThumbnailBackfillResult | null>(null);
  const [isLoadingMaintenanceAudit, setIsLoadingMaintenanceAudit] = useState(false);
  const [runningMaintenanceAction, setRunningMaintenanceAction] = useState<
    'compact' | 'thumbnails' | 'tooling-logs' | null
  >(null);
  // One error slot per domain: a background refresh must not erase the save
  // failure the user has not read yet.
  type SettingsErrorDomain = 'refresh' | 'settings' | 'outputSources' | 'maintenance';
  const [domainErrors, setDomainErrors] = useState<Record<SettingsErrorDomain, string | null>>({
    refresh: null,
    settings: null,
    outputSources: null,
    maintenance: null,
  });
  const setDomainError = useCallback((domain: SettingsErrorDomain, message: string | null) => {
    setDomainErrors((current) =>
      current[domain] === message ? current : { ...current, [domain]: message },
    );
  }, []);
  const error =
    domainErrors.settings ??
    domainErrors.refresh ??
    domainErrors.outputSources ??
    domainErrors.maintenance;
  const isMountedRef = useRef(true);

  const revisions = useRef({ settings: 0, outputSources: 0, capabilities: 0, preflight: 0 });
  const refreshRevision = useRef(0);
  const savingRef = useRef(false);
  const readResource = useCallback(
    async <T>(
      key: keyof typeof revisions.current,
      load: () => Promise<T>,
      apply: (value: T) => void,
      clearStale?: () => void,
    ): Promise<string | null> => {
      const revision = ++revisions.current[key];
      try {
        const value = await load();
        if (
          isMountedRef.current &&
          revisions.current[key] === revision &&
          !(key === 'settings' && savingRef.current)
        )
          apply(value);
        return null;
      } catch (cause) {
        if (!isMountedRef.current || revisions.current[key] !== revision) return null;
        clearStale?.();
        return cause instanceof Error ? cause.message : String(cause);
      }
    },
    [],
  );

  const refreshProviders = useCallback(
    () =>
      // Without the server, the last answer is stale: dropping it keeps a provider from showing Ready.
      Promise.all([
        readResource(
          'capabilities',
          getGenerationProviderCapabilities,
          setProviderCapabilities,
          () => setProviderCapabilities(null),
        ),
        readResource(
          'preflight',
          getGenerationProviderRuntimePreflight,
          setProviderRuntimePreflight,
          () => setProviderRuntimePreflight(null),
        ),
      ]),
    [readResource],
  );

  // Another tab can revoke a package or remove its credentials while this tab is hidden.
  const hasExtensionProviders = Boolean(providerCapabilities?.extensionProviders?.length);
  useEffect(() => {
    if (!hasExtensionProviders) return;
    const refreshOnFocus = () => {
      invalidateGenerationProviderReads();
      void refreshProviders();
    };
    window.addEventListener('focus', refreshOnFocus);
    return () => window.removeEventListener('focus', refreshOnFocus);
  }, [hasExtensionProviders, refreshProviders]);

  const refreshDomains = useCallback(
    async (includeOutputSources: boolean, includeSettings = true) => {
      const revision = ++refreshRevision.current;
      setIsLoading(true);
      setDomainError('refresh', null);
      try {
        const errors = await Promise.all([
          ...(includeSettings
            ? [readResource('settings', getEditableStudioSettings, setSettings)]
            : []),
          ...(includeOutputSources
            ? [readResource('outputSources', getExternalOutputSources, setOutputSources)]
            : []),
          ...[refreshProviders().then((results) => results.filter(Boolean).join('; ') || null)],
        ]);
        if (isMountedRef.current && refreshRevision.current === revision) {
          const message = errors.filter(Boolean).join('; ');
          setDomainError(
            'refresh',
            message ? t('settings.err.refresh', { reason: message }) : null,
          );
        }
      } finally {
        if (isMountedRef.current && refreshRevision.current === revision) {
          // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- already in finally; only the mounted current refresh owns this flag
          setIsLoading(false);
        }
      }
    },
    [readResource, refreshProviders, setDomainError],
  );

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      for (const key of Object.keys(revisions.current) as Array<keyof typeof revisions.current>)
        revisions.current[key] += 1;
      refreshRevision.current += 1;
    };
  }, []);

  const refreshSettingsSummary = useCallback(() => refreshDomains(false), [refreshDomains]);

  const refreshOutputSources = useCallback(
    async (options?: { probe?: boolean }) => {
      setIsLoadingOutputSources(true);
      setDomainError('outputSources', null);

      try {
        const nextOutputSources = await getExternalOutputSources(options);
        if (isMountedRef.current) {
          setOutputSources(nextOutputSources);
        }
      } catch (refreshError) {
        const message =
          refreshError instanceof Error ? refreshError.message : t('settings.err.outputSources');
        if (isMountedRef.current) {
          setDomainError('outputSources', message);
        }
      } finally {
        if (isMountedRef.current) {
          setIsLoadingOutputSources(false);
        }
      }
    },
    [setDomainError],
  );

  const refreshSettings = useCallback(() => refreshDomains(true), [refreshDomains]);

  // Full saves and small patches write the same document: one queue owns the
  // order, so a save never overwrites another save still in flight.
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueueSettingsSave = useCallback(<T>(task: () => Promise<T>): Promise<T> => {
    const run = saveQueue.current.then(task, task);
    saveQueue.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, []);

  const writeSettings = useCallback(
    (patch: EditableStudioSettingsPatch) => {
      // Until the queued request starts, fetch keepalive cannot protect this choice.
      const warnQueued = (event: BeforeUnloadEvent) => event.preventDefault();
      if (patch.mcpAllowedImportRoots) window.addEventListener('beforeunload', warnQueued);
      return enqueueSettingsSave(async () => {
        if (patch.mcpAllowedImportRoots) window.removeEventListener('beforeunload', warnQueued);
        savingRef.current = true;
        revisions.current.settings += 1;
        try {
          const nextSettings = await updateEditableStudioSettings(patch);
          if (
            patch.mcpAllowedImportRoots &&
            JSON.stringify(patch.mcpAllowedImportRoots) !==
              JSON.stringify(nextSettings.mcpAllowedImportRoots)
          )
            throw new Error(t('settings.agents.notSaved'));
          revisions.current.settings += 1;
          if (!isMountedRef.current) return;
          setDomainError('settings', null);
          setSettings(nextSettings);
          setLanguage(nextSettings.language);
        } finally {
          savingRef.current = false;
        }
      });
    },
    [enqueueSettingsSave, setDomainError],
  );

  const updateSettings = useCallback(
    async (patch: EditableStudioSettingsPatch) => {
      await writeSettings(patch);
      // What depends on the change loads again behind the page; the change itself is saved.
      if (patch.defaultProviderId || patch.providerDefaults || patch.chatgptCreditSpend) {
        invalidateGenerationProviderReads();
        void refreshProviders();
      }
      if (patch.autoDetectOutputSources !== undefined || patch.outputDirectory !== undefined)
        void refreshOutputSources();
    },
    [refreshOutputSources, refreshProviders, writeSettings],
  );

  const patchSettings = useCallback(
    async (patch: EditableStudioSettingsPatch) => {
      try {
        await writeSettings(patch);
        if (isMountedRef.current && patch.defaultProviderId) {
          invalidateGenerationProviderReads();
          await refreshProviders();
        }
        return true;
      } catch (cause) {
        if (!isMountedRef.current) return false;
        const message = cause instanceof Error ? cause.message : t('settings.err.save');
        setDomainError('settings', message);
        addToast?.(message, 'error');
        return false;
      }
    },
    [addToast, refreshProviders, setDomainError, writeSettings],
  );

  const registerOutputSource = useCallback(
    async (input: RegisterExternalOutputSourceInput) => {
      setIsRegisteringOutputSource(true);
      setDomainError('outputSources', null);

      try {
        await registerExternalOutputSource(input);
        const nextOutputSources = await getExternalOutputSources();
        if (isMountedRef.current) {
          setOutputSources(nextOutputSources);
          addToast?.(t('settings.importSources.registered'), 'success');
        }
      } catch (registerError) {
        const message =
          registerError instanceof Error
            ? registerError.message
            : t('settings.importSources.registerFailed');
        if (isMountedRef.current) {
          setDomainError('outputSources', message);
          addToast?.(message, 'error');
        }
      } finally {
        if (isMountedRef.current) {
          setIsRegisteringOutputSource(false);
        }
      }
    },
    [addToast, setDomainError],
  );

  const removeOutputSource = useCallback(
    async (source: RegisteredExternalOutputSource) => {
      setDomainError('outputSources', null);
      try {
        await removeExternalOutputSource(source.id);
        const nextOutputSources = await getExternalOutputSources();
        if (!isMountedRef.current) return;
        setOutputSources(nextOutputSources);
        setOutputSourceFiles(({ [source.id]: _removed, ...rest }) => rest);
        addToast?.(
          t('settings.importSources.removed', { folder: source.label }),
          'success',
          undefined,
          {
            label: t('settings.importSources.undo'),
            run: () =>
              registerOutputSource({
                label: source.label,
                path: source.path,
                providerId: source.providerId,
              }),
          },
        );
      } catch (cause) {
        const message =
          cause instanceof Error ? cause.message : t('settings.importSources.removeFailed');
        if (isMountedRef.current) {
          setDomainError('outputSources', message);
          addToast?.(message, 'error');
        }
      }
    },
    [addToast, registerOutputSource, setDomainError],
  );

  /** A folder that cannot be opened says so in its own row, not as an error of all Settings. */
  const folderReads = useRef(new Map<string, symbol>());
  const loadOutputSourceFiles = useCallback(async (sourceId: string) => {
    // A reconnect scan can finish after the import's final scan.
    const read = Symbol();
    folderReads.current.set(sourceId, read);
    setLoadingOutputSourceFiles((current) => ({ ...current, [sourceId]: true }));
    let listing: OutputSourceListing;
    try {
      const response = await listExternalOutputSourceFiles(sourceId, { onlyNew: true });
      listing = {
        files: response.files,
        importedCount: response.alreadyImportedCount ?? 0,
        hasMore: Boolean(response.hasMore),
        error: null,
      };
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      listing = { files: [], importedCount: 0, hasMore: false, error };
    }
    if (!isMountedRef.current || folderReads.current.get(sourceId) !== read) return;
    folderReads.current.delete(sourceId);
    setOutputSourceFiles((current) => ({ ...current, [sourceId]: listing }));
    setLoadingOutputSourceFiles((current) => ({ ...current, [sourceId]: false }));
  }, []);

  const runningImports = useRef(new Map<string, AbortController>());
  const interruptedImports = useRef(new Set<string>());

  // Signal the loop, not the HTTP request. Studio finishes a batch once it has received it.
  const startImport = useCallback((sourceId: string) => {
    interruptedImports.current.delete(sourceId);
    const controller = new AbortController();
    runningImports.current.set(sourceId, controller);
    const progress = (completed: number) => {
      setOutputSourceFiles((current) => {
        const listing = current[sourceId];
        if (!listing) return current;
        const stop = () => {
          controller.abort();
          progress(completed);
        };
        return {
          ...current,
          [sourceId]: {
            ...listing,
            progress: { completed, stop: controller.signal.aborted ? undefined : stop },
          },
        };
      });
    };
    progress(0);
    return { signal: controller.signal, progress };
  }, []);

  const finishImport = useCallback(
    async (sourceId: string, rescan = true) => {
      runningImports.current.delete(sourceId);
      if (!isMountedRef.current) return;
      if (rescan) await loadOutputSourceFiles(sourceId);
      setImportingOutputSources((current) => ({ ...current, [sourceId]: false }));
    },
    [loadOutputSourceFiles],
  );

  const importOutputSourceFiles = useCallback(
    async (sourceId: string, files: string[], workspaceId?: string | null) => {
      if (files.length === 0) return;
      if (runningImports.current.has(sourceId)) return;
      const { signal, progress } = startImport(sourceId);
      setImportingOutputSources((current) => ({ ...current, [sourceId]: true }));
      setDomainError('outputSources', null);

      try {
        const result = await importExternalOutputSourceFiles(sourceId, {
          files: files.slice(0, 8),
          workspaceId,
        });
        for (let offset = 8; offset < files.length && !signal.aborted; offset += 100) {
          progress(offset);
          const next = await importExternalOutputSourceFiles(sourceId, {
            files: files.slice(offset, offset + 100),
            workspaceId,
          });
          result.imported.push(...next.imported);
          result.skipped.push(...next.skipped);
          result.alreadyInLibraryCount =
            (result.alreadyInLibraryCount ?? 0) + (next.alreadyInLibraryCount ?? 0);
        }
        if (isMountedRef.current) {
          const summary = summarizeImportOperationResult(result);
          setOutputSourceFiles((current) => {
            const listing = current[sourceId];
            if (!listing) return current;
            const files = markImportedOutputSourceFiles(listing.files, summary);
            return { ...current, [sourceId]: { ...listing, files, progress: undefined } };
          });
          if (summary.skippedCount > 0) {
            const message = `${summary.toast.message}; ${t('settings.importSources.skippedCount', {
              count: String(summary.skippedCount),
            })}`;
            const details = result.skipped
              .filter(({ reason }) => reason !== ALREADY_IN_LIBRARY)
              .map(({ sourceFile, reason }) => `${sourceFile}: ${describeImportSkipReason(reason)}`)
              .join('; ');
            setDomainError('outputSources', `${message} ${details}`);
            addToast?.(`${message} ${t('settings.importSources.seeDetails')}`, summary.toast.type);
          } else {
            addToast?.(summary.toast.message, summary.toast.type);
          }
        }
      } catch (importError) {
        interruptedImports.current.add(sourceId);
        const message =
          importError instanceof Error
            ? importError.message
            : t('settings.importSources.importFailed');
        if (isMountedRef.current) {
          setDomainError('outputSources', message);
          addToast?.(message, 'error');
        }
      } finally {
        await finishImport(sourceId, interruptedImports.current.has(sourceId));
      }
    },
    [addToast, finishImport, setDomainError, startImport],
  );

  const importAllNewOutputSourceFiles = useCallback(
    async (sourceId: string, workspaceId?: string | null) => {
      if (runningImports.current.has(sourceId)) return;
      const { signal, progress } = startImport(sourceId);
      setImportingOutputSources((current) => ({ ...current, [sourceId]: true }));
      setDomainError('outputSources', null);

      try {
        // Each request imports one capped batch; continue while new files remain and a batch
        // still imports or links something, so a large folder is imported in full.
        let importedCount = 0;
        let result = await importExternalOutputSourceFiles(sourceId, {
          importAllNew: true,
          limit: 8,
          workspaceId,
        });
        importedCount += countNewImports(result);
        const duplicates = countImportDuplicates(result);
        for (
          let batch = 1;
          !signal.aborted &&
          batch <= 200 &&
          (result.remainingCount ?? 0) > 0 &&
          result.imported.length + (result.alreadyInLibraryCount ?? 0) > 0;
          batch += 1
        ) {
          progress(importedCount + duplicates.restored + duplicates.alreadyInLibrary);
          result = await importExternalOutputSourceFiles(sourceId, {
            importAllNew: true,
            workspaceId,
          });
          importedCount += countNewImports(result);
          countImportDuplicates(result, duplicates);
        }
        if (isMountedRef.current) {
          const already = result.alreadyImportedCount ?? 0;
          const base =
            importedCount > 0
              ? t('settings.importSources.importedNew', { count: String(importedCount) })
              : t('settings.importSources.nothingNew');
          const suffix =
            already > 0
              ? ` ${t('settings.importSources.alreadyImportedSuffix', { count: String(already) })}`
              : '';
          const duplicateNote = describeImportDuplicates(duplicates);
          addToast?.(
            `${base}${suffix}${duplicateNote}`,
            importedCount > 0 && !duplicateNote ? 'success' : 'info',
          );
        }
      } catch (importError) {
        interruptedImports.current.add(sourceId);
        const message =
          importError instanceof Error
            ? importError.message
            : t('settings.importSources.importNewFailed');
        if (isMountedRef.current) {
          setDomainError('outputSources', message);
          addToast?.(message, 'error');
        }
      } finally {
        await finishImport(sourceId);
      }
    },
    [addToast, finishImport, setDomainError, startImport],
  );

  const refreshMaintenanceAudit = useCallback(async () => {
    setIsLoadingMaintenanceAudit(true);
    setDomainError('maintenance', null);

    try {
      const nextAudit = await getStorageMaintenanceAudit();
      if (isMountedRef.current) {
        setMaintenanceAudit(nextAudit);
      }
    } catch (auditError) {
      const message = auditError instanceof Error ? auditError.message : t('settings.err.audit');
      if (isMountedRef.current) {
        setDomainError('maintenance', message);
        addToast?.(message, 'error');
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoadingMaintenanceAudit(false);
      }
    }
  }, [addToast, setDomainError]);

  // One maintenance action at a time: they share the audit they rewrite.
  const maintenanceRunningRef = useRef(false);

  const compactStorage = useCallback(
    async (input: { write?: boolean; vacuum?: boolean; confirm?: string | null } = {}) => {
      if (maintenanceRunningRef.current) return null;
      maintenanceRunningRef.current = true;
      setRunningMaintenanceAction('compact');
      setDomainError('maintenance', null);

      try {
        const result = await runStorageCompactMaintenance(input);
        if (isMountedRef.current && result.mode === 'write')
          addToast?.(t('maintenance.compactDone'), 'success');
        await refreshMaintenanceAudit();
        return result;
      } catch (compactError) {
        const message =
          compactError instanceof Error ? compactError.message : t('settings.err.compact');
        if (isMountedRef.current) {
          setDomainError('maintenance', message);
          addToast?.(message, 'error');
        }
        return null;
      } finally {
        maintenanceRunningRef.current = false;
        if (isMountedRef.current) {
          setRunningMaintenanceAction(null);
        }
      }
    },
    [addToast, refreshMaintenanceAudit, setDomainError],
  );

  const backfillThumbnails = useCallback(
    async (input: { write?: boolean; confirm?: string | null; limit?: number } = {}) => {
      if (maintenanceRunningRef.current) return null;
      maintenanceRunningRef.current = true;
      setRunningMaintenanceAction('thumbnails');
      setDomainError('maintenance', null);

      try {
        const result = await runThumbnailBackfillMaintenance(input);
        if (isMountedRef.current) {
          setThumbnailBackfillResult(result);
          if (result.mode === 'write')
            addToast?.(
              t('maintenance.thumbnailsBackfilled', { count: result.wroteRows }),
              result.errors > 0 ? 'info' : 'success',
            );
        }
        await refreshMaintenanceAudit();
        return result;
      } catch (thumbnailError) {
        const message =
          thumbnailError instanceof Error ? thumbnailError.message : t('settings.err.backfill');
        if (isMountedRef.current) {
          setDomainError('maintenance', message);
          addToast?.(message, 'error');
        }
        return null;
      } finally {
        maintenanceRunningRef.current = false;
        if (isMountedRef.current) {
          setRunningMaintenanceAction(null);
        }
      }
    },
    [addToast, refreshMaintenanceAudit, setDomainError],
  );

  const pruneToolingLogs = useCallback(
    async (input: { retainPerTask?: number } = {}) => {
      if (maintenanceRunningRef.current) return;
      maintenanceRunningRef.current = true;
      setRunningMaintenanceAction('tooling-logs');
      setDomainError('maintenance', null);

      try {
        const result = await pruneToolingLogsMaintenance(input);
        if (isMountedRef.current) {
          addToast?.(t('maintenance.logsPruned', { count: result.pruned }), 'success');
        }
        await refreshMaintenanceAudit();
      } catch (pruneError) {
        const message = pruneError instanceof Error ? pruneError.message : t('settings.err.prune');
        if (isMountedRef.current) {
          setDomainError('maintenance', message);
          addToast?.(message, 'error');
        }
      } finally {
        maintenanceRunningRef.current = false;
        if (isMountedRef.current) {
          setRunningMaintenanceAction(null);
        }
      }
    },
    [addToast, refreshMaintenanceAudit, setDomainError],
  );

  useEffect(() => {
    void refreshSettingsSummary();
  }, [refreshSettingsSummary]);

  const refreshImportedFolder = useEffectEvent((id: string) => {
    // A second tab or a page opened during the import may already have a listing.
    if (
      interruptedImports.current.delete(id) ||
      (!runningImports.current.has(id) && (outputSourceFiles[id] || folderReads.current.has(id)))
    )
      void loadOutputSourceFiles(id);
  });

  useEffect(() => {
    const stream = createStudioEventStream();
    const reloadProviders = () => {
      invalidateGenerationProviderReads();
      void refreshProviders();
    };
    const reloadSettings = () =>
      void readResource('settings', getEditableStudioSettings, (next) => {
        setSettings(next);
        setLanguage(next.language);
        if (next.wildcards) publishWildcardSettings(next.wildcards);
        if (next.helpers) publishHelperSettings(next.helpers);
      });
    const unsubscribe = stream.onAuthUpdated(reloadProviders);
    const offConnection = stream.onConnectionChange?.((online) => {
      if (online) {
        for (const id of interruptedImports.current) void loadOutputSourceFiles(id);
      } else {
        for (const [id, controller] of runningImports.current) {
          interruptedImports.current.add(id);
          controller.abort();
        }
      }
    });
    const unsubscribeGap = stream.onRevisionGap?.(() => {
      reloadSettings();
      reloadProviders();
    });
    // A change from another window or an agent (studio_update_settings) reaches this page too.
    const unsubscribeSettings =
      stream.onEvent?.((event) => {
        // A lost response can arrive as a completion event after the first rescan.
        if (event.type === 'output-source.imported') {
          const { sourceId } = event.payload as { sourceId: string };
          refreshImportedFolder(sourceId);
        }
        if (event.type === 'settings.updated') reloadSettings();
        // A model that finished downloading makes its provider usable, also with its list closed.
        const { state } = (event.payload ?? {}) as { state?: string };
        if (event.type === 'comfy.models' && state === 'done') reloadProviders();
      }) ?? (() => {});
    return () => {
      unsubscribe();
      offConnection?.();
      unsubscribeSettings();
      unsubscribeGap?.();
      stream.close();
    };
  }, [loadOutputSourceFiles, readResource, refreshProviders]);

  // How to repeat what failed. A failed save keeps its Save button, so it needs none.
  const retryError = domainErrors.settings
    ? null
    : domainErrors.refresh
      ? refreshSettings
      : domainErrors.outputSources
        ? refreshOutputSources
        : domainErrors.maintenance
          ? refreshMaintenanceAudit
          : null;

  return useMemo(
    () => ({
      data: {
        settingsDomain: {
          settings,
          isLoading,
          error,
          retryError,
          refresh: refreshSettings,
          update: updateSettings,
          patch: patchSettings,
        },
        providerDomain: {
          capabilities: providerCapabilities,
          runtimePreflight: providerRuntimePreflight,
        },
        outputSourcesDomain: {
          outputSources,
          outputSourceFiles,
          isLoadingOutputSources,
          loadingOutputSourceFiles,
          isRegisteringOutputSource,
          importingOutputSources,
          refreshOutputSources,
          registerOutputSource,
          removeOutputSource,
          loadOutputSourceFiles,
          importOutputSourceFiles,
          importAllNewOutputSourceFiles,
        },
        maintenanceDomain: {
          audit: maintenanceAudit,
          thumbnailBackfillResult,
          isLoadingAudit: isLoadingMaintenanceAudit,
          runningAction: runningMaintenanceAction,
          refreshAudit: refreshMaintenanceAudit,
          compactStorage,
          backfillThumbnails,
          pruneToolingLogs,
        },
      },
    }),
    [
      error,
      retryError,
      importAllNewOutputSourceFiles,
      importOutputSourceFiles,
      importingOutputSources,
      isLoading,
      isLoadingOutputSources,
      isRegisteringOutputSource,
      backfillThumbnails,
      compactStorage,
      loadOutputSourceFiles,
      loadingOutputSourceFiles,
      isLoadingMaintenanceAudit,
      maintenanceAudit,
      outputSourceFiles,
      outputSources,
      pruneToolingLogs,
      providerCapabilities,
      providerRuntimePreflight,
      refreshMaintenanceAudit,
      refreshOutputSources,
      refreshSettings,
      registerOutputSource,
      removeOutputSource,
      runningMaintenanceAction,
      settings,
      thumbnailBackfillResult,
      updateSettings,
      patchSettings,
    ],
  );
}
