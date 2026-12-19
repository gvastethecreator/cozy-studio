import { IconPackage, IconPlus, IconUpload } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  customProviderHost,
  type ComfyNodeMapField,
  type CustomProviderDescriptor,
  type CustomProviderIssue,
  type CustomProviderKind,
} from '../../packages/shared/src/customProviders';
import type { GenerationProviderCapabilitiesResponse } from '../../packages/shared/src/providerCapabilities';
import type { ProviderSecretStatus } from '../../packages/shared/src/providerSecrets';
import { providerReadyLabel } from '../../lib/subscriptionAuthUi';
import { providerReadyPillClass } from '../../lib/providerBrand';
import {
  createCustomProvider,
  exportCustomProvider,
  listCustomProviders,
  testCustomProvider,
  validateCustomProvider,
  type ComfyProviderCheckView,
  type CustomProviderView,
} from '../../services/studio-api/providers';
import { ComfyOffLine } from '../ComfyStartButton';
import { ProviderBrandMark, ProviderUntestedBadge } from '../ProviderBrandMark';
import { formatDate, useT, type TranslationKey } from '../../lib/i18n';
import {
  IssueList,
  NODE_MAP_LABELS,
  ProviderMenu,
  RemoveConfirm,
  downloadProviderFile,
  issuesFromError,
} from './CustomProviderPage';
import { SettingsInfo } from './SettingsLayout';
import { ComfyModelStatus, ProviderPresetGallery } from './ProviderPresetGallery';
import { ComfySetupRequestCard } from './ComfyModelSetupDialog';
import type { ServerText } from '../../packages/shared/src/serverMessages';
import { localizedServerText } from '../../lib/serverText';

type Capability = GenerationProviderCapabilitiesResponse['providers'][number];

const KIND_LABELS: Record<CustomProviderKind, TranslationKey> = {
  'openai-images': 'settings.customProviders.kind.openaiCompatible',
  'comfy-workflow': 'settings.customProviders.kind.comfyWorkflow',
};

/** The saved custom providers and the last change, shared by the list and a provider's page. */
export function useCustomProviders(onRefreshProviders?: () => Promise<void> | void) {
  const { t } = useT();
  const [records, setRecords] = useState<CustomProviderView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const response = await listCustomProviders();
      setRecords(response.providers);
      setLoadError(null);
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : t('settings.customProviders.loadFailed'),
      );
    }
  }, [t]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const afterChange = async (message: string) => {
    setStatus(message);
    await reload();
    await onRefreshProviders?.();
  };
  return { records, loadError, status, afterChange };
}

export type CustomProviders = ReturnType<typeof useCustomProviders>;

/**
 * Settings → Providers → Custom providers (ADR 0017, level 2): one line per provider, with Test,
 * Edit and a menu for Export and Remove. Add and Edit open the provider's page.
 */
export function CustomProvidersSection({
  providers,
  capabilities,
  secretStatus,
  onOpen,
  scrollIntoViewOnMount = false,
}: {
  providers: CustomProviders;
  capabilities: Capability[];
  secretStatus: ProviderSecretStatus[];
  /** Opens the page for a provider id, or `'new'` for a new provider. */
  onOpen: (page: string) => void;
  /** Set when the user comes back from a provider page. */
  scrollIntoViewOnMount?: boolean;
}) {
  const { t } = useT();
  const { records, loadError, status, afterChange } = providers;
  const [imported, setImported] = useState<{
    descriptor: CustomProviderDescriptor;
    warnings: CustomProviderIssue[];
    exists: boolean;
    workflow?: unknown;
  } | null>(null);
  const [importIssues, setImportIssues] = useState<CustomProviderIssue[]>([]);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scrollIntoViewOnMount) sectionRef.current?.scrollIntoView?.({ block: 'start' });
  }, [scrollIntoViewOnMount]);

  const readImport = async (file: File) => {
    setImported(null);
    setImportIssues([]);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setImportIssues([{ field: '', message: t('settings.customProviders.notProviderFile') }]);
      return;
    }
    try {
      const result = await validateCustomProvider(parsed);
      const workflow =
        parsed && typeof parsed === 'object'
          ? (parsed as { workflow?: unknown }).workflow
          : undefined;
      if (result.ok) setImported({ ...result, workflow });
      else setImportIssues(result.issues);
    } catch (error) {
      setImportIssues(issuesFromError(error));
    }
  };

  const capabilityById = new Map(capabilities.map((entry) => [entry.providerId, entry]));

  return (
    <div ref={sectionRef} className="settings-provider-subsection settings-custom-providers">
      <div className="settings-custom-providers-header">
        <h4>{t('settings.customProviders.title')}</h4>
        <SettingsInfo
          label={t('settings.customProviders.title')}
          text={t('settings.customProviders.info')}
        />
        <div className="settings-custom-providers-actions">
          <Button type="button" variant="secondary" size="xs" onClick={() => onOpen('new')}>
            <IconPlus className="size-3" aria-hidden="true" />
            {t('settings.customProviders.add')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            aria-pressed={presetsOpen}
            data-tooltip={t('settings.providerPresets.openNote')}
            onClick={() => setPresetsOpen((open) => !open)}
          >
            <IconPackage className="size-3" aria-hidden="true" />
            {t('settings.providerPresets.open')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => fileInput.current?.click()}
          >
            <IconUpload className="size-3" aria-hidden="true" />
            {t('settings.customProviders.import')}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label={t('settings.customProviders.importFile')}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void readImport(file);
            }}
          />
        </div>
      </div>

      <ComfySetupRequestCard
        onAdded={(label) => afterChange(t('settings.providerPresets.added', { label }))}
      />
      {presetsOpen ? (
        <ProviderPresetGallery
          onClose={() => setPresetsOpen(false)}
          onAdded={async (label) => {
            setPresetsOpen(false);
            await afterChange(t('settings.providerPresets.added', { label }));
          }}
        />
      ) : null}
      {importIssues.length > 0 ? <IssueList issues={importIssues} /> : null}
      {imported ? (
        <ImportPreview
          preview={imported}
          onCancel={() => setImported(null)}
          onAdd={async () => {
            try {
              const result = await createCustomProvider(
                imported.workflow === undefined
                  ? imported.descriptor
                  : { ...imported.descriptor, workflow: imported.workflow },
              );
              setImported(null);
              await afterChange(
                t('settings.customProviders.addedAddKey', {
                  label: result.provider.descriptor.label,
                }),
              );
            } catch (error) {
              setImportIssues(issuesFromError(error));
            }
          }}
        />
      ) : null}

      {loadError ? (
        <p role="alert" className="settings-field-error">
          {loadError}
        </p>
      ) : records && records.length === 0 ? (
        <p className="settings-note">{t('settings.customProviders.empty')}</p>
      ) : null}

      {records && records.length > 0 ? (
        <ul className="settings-custom-provider-list">
          {records.map((record) => (
            <CustomProviderRow
              key={record.descriptor.id}
              record={record}
              capability={capabilityById.get(record.descriptor.id)}
              apiKey={secretStatus.find((secret) => secret.providerId === record.descriptor.id)}
              onEdit={() => onOpen(record.descriptor.id)}
              onRemoved={(label) => afterChange(t('settings.customProviders.removed', { label }))}
            />
          ))}
        </ul>
      ) : null}

      <p role="status" aria-live="polite" className={status ? 'settings-google-status' : 'sr-only'}>
        {status ?? ''}
      </p>
    </div>
  );
}

function ImportPreview({
  preview,
  onAdd,
  onCancel,
}: {
  preview: {
    descriptor: CustomProviderDescriptor;
    warnings: CustomProviderIssue[];
    exists: boolean;
  };
  onAdd: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useT();
  const { descriptor } = preview;
  const [busy, setBusy] = useState(false);
  return (
    <section
      className="settings-custom-provider-card"
      aria-label={t('settings.customProviders.import.title')}
    >
      <p>
        <strong>{descriptor.label}</strong> · {t(KIND_LABELS[descriptor.kind])}
      </p>
      <dl className="settings-custom-provider-facts">
        <dt>{t('settings.customProviders.import.server')}</dt>
        <dd>{customProviderHost(descriptor) ?? descriptor.baseUrl}</dd>
        {descriptor.kind === 'comfy-workflow' ? (
          <>
            <dt>{t('settings.customProviders.import.sets')}</dt>
            <dd>
              {Object.keys(descriptor.nodeMap)
                .map((field) => t(NODE_MAP_LABELS[field as ComfyNodeMapField]))
                .join(', ')}
            </dd>
          </>
        ) : (
          <>
            <dt>{t('settings.customProviders.import.models')}</dt>
            <dd>{descriptor.models.join(', ')}</dd>
          </>
        )}
        <dt>{t('settings.customProviders.import.key')}</dt>
        <dd>
          {descriptor.auth.type === 'none'
            ? t('settings.customProviders.import.keyNone')
            : descriptor.auth.type === 'bearer'
              ? t('settings.customProviders.import.keyBearer')
              : t('settings.customProviders.import.keyHeader', {
                  header: descriptor.auth.headerName,
                })}
        </dd>
        {descriptor.kind === 'openai-images' &&
        Object.keys(descriptor.request.extraInput).length > 0 ? (
          <>
            <dt>{t('settings.customProviders.import.extraInput')}</dt>
            <dd>{Object.keys(descriptor.request.extraInput).join(', ')}</dd>
          </>
        ) : null}
        {descriptor.cost ? (
          <>
            <dt>{t('settings.customProviders.import.price')}</dt>
            <dd>
              {t('settings.customProviders.import.priceValue', {
                price: descriptor.cost.perImage,
                currency: descriptor.cost.currency,
              })}
            </dd>
          </>
        ) : null}
      </dl>
      {preview.warnings.map((warning) => (
        <p key={warning.field} className="settings-provider-attention">
          {warning.message}
        </p>
      ))}
      {preview.exists ? (
        <p className="settings-field-error">{t('settings.customProviders.import.exists')}</p>
      ) : null}
      <div className="settings-google-actions">
        <Button
          type="button"
          size="xs"
          disabled={busy || preview.exists}
          onClick={() => {
            setBusy(true);
            void onAdd().finally(() => setBusy(false));
          }}
        >
          {busy ? t('settings.customProviders.adding') : t('settings.customProviders.add')}
        </Button>
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          {t('settings.customProviders.cancel')}
        </Button>
      </div>
    </section>
  );
}

function CustomProviderRow({
  record,
  capability,
  apiKey,
  onEdit,
  onRemoved,
}: {
  record: CustomProviderView;
  capability: Capability | undefined;
  apiKey: ProviderSecretStatus | undefined;
  onEdit: () => void;
  onRemoved: (label: string) => Promise<void>;
}) {
  const { t } = useT();
  const { descriptor } = record;
  const [test, setTest] = useState<{
    ok: boolean;
    message: string;
    messageText?: ServerText;
    code?: string;
  } | null>(null);
  const [testing, setTesting] = useState(false);
  const [checks, setChecks] = useState(0);
  const [modelCheck, setModelCheck] = useState<ComfyProviderCheckView | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const canExecute = capability?.canExecute ?? false;
  const off = capability?.status === 'off';
  const needsKey = descriptor.auth.type !== 'none' && apiKey !== undefined && !apiKey.configured;
  const kind =
    descriptor.kind === 'comfy-workflow'
      ? t('settings.customProviders.kind.comfyWorkflow')
      : descriptor.model;
  const lastRun = record.lastSuccessAt;
  const run = lastRun
    ? t('settings.customProviders.row.lastRun', {
        date: Number.isNaN(new Date(lastRun).getTime()) ? lastRun : formatDate(lastRun),
      })
    : t('settings.customProviders.row.notRun');
  const estimate = descriptor.cost
    ? t('settings.customProviders.row.estimate', {
        price: descriptor.cost.perImage,
        currency: descriptor.cost.currency,
      })
    : null;
  const summary = [run, estimate].filter(Boolean).join(' ');
  const showsModelStatus =
    descriptor.kind === 'comfy-workflow' &&
    Boolean(descriptor.modelFiles?.length || descriptor.requires?.files?.length);
  return (
    <li
      className="settings-custom-provider-item"
      data-provider={descriptor.id}
      data-unavailable={canExecute ? undefined : ''}
    >
      <div className="settings-custom-provider-item-line">
        <ProviderBrandMark providerId={descriptor.id} size="sm" />
        <span className="settings-custom-provider-item-name">
          <span>
            {descriptor.label}
            {/* "Needs key" already says why it is not set up. */}
            <ProviderUntestedBadge
              providerId={descriptor.id}
              status={needsKey ? undefined : capability?.status}
            />
          </span>
          <small>
            {[customProviderHost(descriptor), kind].filter(Boolean).join(' · ')}
            <span className="sr-only"> · {summary}</span>
          </small>
        </span>
        <span className="settings-custom-provider-item-actions">
          {needsKey ? (
            <Badge className="settings-custom-provider-needs-key">
              {t('settings.customProviders.row.needsKey')}
            </Badge>
          ) : !off && modelCheck && modelCheck.code !== 'ready' ? (
            <Badge
              className={providerReadyPillClass({ canExecute: false, status: 'planned' })}
              data-tooltip={localizedServerText(modelCheck.messageText, modelCheck.message)}
            >
              {t('settings.comfyModels.notReady')}
            </Badge>
          ) : (
            <Badge
              className={providerReadyPillClass({
                canExecute,
                status: capability?.status ?? 'active',
              })}
              data-tooltip={summary}
            >
              {providerReadyLabel({ canExecute, status: capability?.status ?? 'active' })}
            </Badge>
          )}
          {needsKey ? (
            <Button type="button" variant="secondary" size="xs" onClick={onEdit}>
              {t('settings.customProviders.row.addKey')}
            </Button>
          ) : off ? null : (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={testing}
              data-tooltip={
                descriptor.kind === 'comfy-workflow'
                  ? t('settings.customProviders.row.testNoteComfy')
                  : t('settings.customProviders.row.testNote')
              }
              onClick={() => {
                setTesting(true);
                testCustomProvider(descriptor.id)
                  .then((result) => setTest(result))
                  .catch((error: unknown) =>
                    setTest({
                      ok: false,
                      message:
                        error instanceof Error
                          ? error.message
                          : t('settings.customProviders.row.testFailed'),
                    }),
                  )
                  .finally(() => {
                    setTesting(false);
                    setChecks((count) => count + 1);
                  });
              }}
            >
              {testing
                ? t('settings.customProviders.row.testing')
                : t('settings.customProviders.row.testShort')}
            </Button>
          )}
          <Button type="button" variant="secondary" size="xs" onClick={onEdit}>
            {t('settings.customProviders.row.edit')}
          </Button>
          <ProviderMenu
            label={descriptor.label}
            onExport={() =>
              exportCustomProvider(descriptor.id)
                .then(downloadProviderFile)
                .catch((error: unknown) =>
                  setTest({
                    ok: false,
                    message:
                      error instanceof Error
                        ? error.message
                        : t('settings.customProviders.row.exportFailed'),
                  }),
                )
            }
            onRemove={() => setConfirmRemove(true)}
          />
        </span>
      </div>
      {off ? (
        <ComfyOffLine />
      ) : showsModelStatus ? (
        <ComfyModelStatus providerId={descriptor.id} refreshKey={checks} onCheck={setModelCheck} />
      ) : null}
      {/* The model status below says the same as a model, node or server answer of Test. */}
      {test && !off && !(showsModelStatus && test.code?.startsWith('comfy_')) ? (
        <p
          role="status"
          className={test.ok ? 'settings-google-status' : 'settings-provider-attention'}
        >
          {localizedServerText(test.messageText, test.message)}
        </p>
      ) : null}
      {confirmRemove ? (
        <RemoveConfirm
          descriptor={descriptor}
          onCancel={() => setConfirmRemove(false)}
          onRemoved={onRemoved}
        />
      ) : null}
    </li>
  );
}
