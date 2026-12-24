import { IconPlus, IconRefresh, IconServer, IconUpload } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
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
import {
  createCustomProvider,
  exportCustomProvider,
  listCustomProviders,
  testCustomProvider,
  validateCustomProvider,
  type ComfyProviderCheckView,
  type CustomProviderView,
} from '../../services/studio-api/providers';
import { ComfyStartButton } from '../ComfyStartButton';
import { ProviderUntestedBadge } from '../ProviderBrandMark';
import { formatDate, useT, type TranslationKey } from '../../lib/i18n';
import {
  IssueList,
  NODE_MAP_LABELS,
  RemoveConfirm,
  issueText,
  downloadProviderFile,
  issuesFromError,
} from './CustomProviderPage';
import { ComfyIcon } from '../comfy/comfyParts';
import { WidgetRow } from '../shell/widgetParts';
import { DetailFacts } from './RowDetails';
import { UseProviderButton } from './ProviderAccountRow';
import {
  ComfyOffState,
  ProviderRow,
  keepFocusOnProvider,
  type ProviderInUse,
  type ProviderRowState,
} from './ProviderRow';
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
 * One menu for every way to add a provider (ADR 0017, level 2), for the heading of the providers to
 * connect, and what each opens above the list: the ComfyUI models, a file to review or an agent's
 * question.
 */
export function useAddProvider({
  providers,
  onOpen,
}: {
  providers: CustomProviders;
  /** Opens the page for `'new'`. */
  onOpen: (page: string) => void;
}) {
  const { t } = useT();
  const { loadError, status, afterChange } = providers;
  // The menu opens the ComfyUI models, and so does the ComfyUI row.
  const [modelsOpen, setModelsOpen] = useState(false);
  const [imported, setImported] = useState<{
    descriptor: CustomProviderDescriptor;
    warnings: CustomProviderIssue[];
    exists: boolean;
    workflow?: unknown;
  } | null>(null);
  const [importIssues, setImportIssues] = useState<CustomProviderIssue[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  // What the menu opens can start past the end of the view. It grows when its content arrives, so
  // the view follows it for a moment.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || !(modelsOpen || imported || importIssues.length)) return;
    const follow = new ResizeObserver(() => section.scrollIntoView({ block: 'start' }));
    follow.observe(section);
    const settled = window.setTimeout(() => follow.disconnect(), 1000);
    return () => {
      window.clearTimeout(settled);
      follow.disconnect();
    };
  }, [modelsOpen, imported, importIssues]);

  const clearImport = () => {
    setImported(null);
    setImportIssues([]);
  };

  const readImport = async (file: File) => {
    clearImport();
    setModelsOpen(false);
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

  const menu = (
    <>
      <Menu modal={false}>
        <MenuTrigger
          render={<Button variant="secondary" size="sm" />}
          type="button"
          data-tooltip={t('settings.providers.addOtherTip')}
        >
          <IconPlus aria-hidden="true" />
          {t('settings.providers.addOther')}
        </MenuTrigger>
        <MenuContent side="bottom" align="end" className="w-72 p-1.5">
          <MenuItem
            data-tooltip={t('settings.providers.addServerNote')}
            onSelect={() => onOpen('new')}
          >
            <IconServer className="size-4" aria-hidden="true" />
            {t('settings.providers.addServer')}
          </MenuItem>
          <MenuItem
            data-tooltip={t('settings.providerPresets.openNote')}
            onSelect={() => {
              clearImport();
              setModelsOpen(true);
            }}
          >
            <ComfyIcon size={16} />
            {t('comfyModels.title')}
          </MenuItem>
          <MenuItem onSelect={() => fileInput.current?.click()}>
            <IconUpload className="size-4" aria-hidden="true" />
            {t('settings.customProviders.importFile')}
          </MenuItem>
        </MenuContent>
      </Menu>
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
    </>
  );
  const opened = (
    <div ref={sectionRef} className="settings-provider-add">
      <ComfySetupRequestCard
        onAdded={(label) => afterChange(t('settings.providerPresets.added', { label }))}
      />
      {modelsOpen ? (
        <ProviderPresetGallery
          onClose={() => setModelsOpen(false)}
          onAdded={(label) => afterChange(t('settings.providerPresets.added', { label }))}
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
      ) : null}
    </div>
  );
  return {
    menu,
    opened,
    openModels: () => setModelsOpen(true),
    status: (
      <p role="status" aria-live="polite" className={status ? 'settings-footline' : 'sr-only'}>
        {status ?? ''}
      </p>
    ),
  };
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
        <strong>{descriptor.label}</strong> {t(KIND_LABELS[descriptor.kind])}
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
          {issueText(warning)}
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

/** A custom provider: the same row, with Test, Edit, Export and Remove in its details. */
export function CustomProviderRow({
  record,
  capability,
  apiKey,
  inUse,
  onUse,
  onEdit,
  onRemoved,
}: {
  record: CustomProviderView;
  capability: Capability | undefined;
  apiKey: ProviderSecretStatus | undefined;
  /** Set for the provider in use: its model sits in the row. */
  inUse?: ProviderInUse;
  /** Set when it can become the provider in use. */
  onUse?: () => void;
  onEdit: () => void;
  onRemoved: (label: string) => Promise<void>;
}) {
  const { t } = useT();
  const { descriptor } = record;
  const { id, label } = descriptor;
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
  const status = capability?.status ?? 'active';
  const off = status === 'off';
  const needsKey = descriptor.auth.type !== 'none' && apiKey !== undefined && !apiKey.configured;
  const isWorkflow = descriptor.kind === 'comfy-workflow';
  // The last test stays true until the next one: a server that does not answer is not ready.
  const testFailed = test !== null && !test.ok;
  const lacksModels = !off && modelCheck !== null && modelCheck.code !== 'ready';
  const lastRun = record.lastSuccessAt;
  const showsModelStatus =
    isWorkflow && Boolean(descriptor.modelFiles?.length || descriptor.requires?.files?.length);
  const failed = (error: unknown, fallback: TranslationKey) =>
    setTest({ ok: false, message: error instanceof Error ? error.message : t(fallback) });
  const runTest = () => {
    setTesting(true);
    testCustomProvider(id)
      .then((result) => setTest(result))
      .catch((error: unknown) => failed(error, 'settings.customProviders.row.testFailed'))
      .finally(() => {
        setTesting(false);
        setChecks((count) => count + 1);
        // The button that ran it was off meanwhile, or gives way to the one in the row.
        requestAnimationFrame(() => keepFocusOnProvider(id));
      });
  };
  const state: ProviderRowState = needsKey
    ? { tone: 'warning', text: t('settings.customProviders.row.needsKey') }
    : off
      ? { tone: 'muted', text: <ComfyOffState /> }
      : lacksModels
        ? { tone: 'warning', text: t('settings.comfyModels.notReady') }
        : testFailed
          ? { tone: 'warning', text: t('settings.customProviders.row.notAnswering') }
          : {
              tone: !canExecute ? 'muted' : status === 'incomplete' ? 'warning' : 'ready',
              text: providerReadyLabel({ canExecute, status }),
            };
  return (
    <ProviderRow
      providerId={id}
      name={label}
      badge={<ProviderUntestedBadge providerId={id} />}
      state={state}
      inUse={Boolean(inUse)}
      startOpen={Boolean(inUse) && needsKey}
      action={
        <>
          {needsKey ? (
            <Button type="button" variant="secondary" size="sm" onClick={onEdit}>
              {t('settings.customProviders.row.addKey')}
            </Button>
          ) : off ? (
            <ComfyStartButton short />
          ) : testFailed ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={testing}
              onClick={runTest}
            >
              <IconRefresh aria-hidden="true" />
              {t(
                testing
                  ? 'settings.customProviders.row.testing'
                  : 'settings.customProviders.row.testAgain',
              )}
            </Button>
          ) : null}
          {inUse
            ? inUse.model
            : onUse &&
              !needsKey &&
              !off &&
              !testFailed && <UseProviderButton providerId={id} onUse={onUse} />}
        </>
      }
      notice={
        <>
          {inUse?.notice}
          {showsModelStatus && !off ? (
            <ComfyModelStatus providerId={id} refreshKey={checks} onCheck={setModelCheck} />
          ) : null}
        </>
      }
      details={
        <>
          {inUse?.options}
          <DetailFacts>
            <WidgetRow label={t('settings.customProviders.import.server')} className="break-all">
              {customProviderHost(descriptor) ?? descriptor.baseUrl}
            </WidgetRow>
            <WidgetRow
              label={t('settings.customProviders.form.kind')}
              className="[overflow-wrap:anywhere]"
            >
              {t(KIND_LABELS[descriptor.kind])}
              {isWorkflow ? '' : ` · ${descriptor.model}`}
            </WidgetRow>
            {descriptor.cost ? (
              <WidgetRow label={t('settings.customProviders.import.price')}>
                {t('settings.customProviders.row.price', {
                  price: descriptor.cost.perImage,
                  currency: descriptor.cost.currency,
                })}
              </WidgetRow>
            ) : null}
            <WidgetRow label={t('settings.customProviders.row.lastUse')}>
              {!lastRun
                ? t('settings.customProviders.row.never')
                : Number.isNaN(new Date(lastRun).getTime())
                  ? lastRun
                  : formatDate(lastRun)}
            </WidgetRow>
          </DetailFacts>
          {confirmRemove ? (
            <RemoveConfirm
              descriptor={descriptor}
              onCancel={() => setConfirmRemove(false)}
              onRemoved={onRemoved}
            />
          ) : (
            <div className="flex flex-wrap items-center gap-(--space-2)">
              <Button type="button" variant="secondary" size="sm" onClick={onEdit}>
                {t('settings.customProviders.row.edit')}
              </Button>
              {off || needsKey || testFailed ? null : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={testing}
                  data-tooltip={t(
                    isWorkflow
                      ? 'settings.customProviders.row.testNoteComfy'
                      : 'settings.customProviders.row.testNote',
                  )}
                  onClick={runTest}
                >
                  {t(
                    testing
                      ? 'settings.customProviders.row.testing'
                      : 'settings.customProviders.row.test',
                  )}
                </Button>
              )}
              {off && onUse ? (
                <Button type="button" variant="secondary" size="sm" onClick={onUse}>
                  {t('settings.providers.useNamed', { provider: label })}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  void exportCustomProvider(id)
                    .then(downloadProviderFile)
                    .catch((error: unknown) =>
                      failed(error, 'settings.customProviders.row.exportFailed'),
                    )
                }
              >
                {t('settings.customProviders.row.export')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="settings-auth-remove ml-auto"
                onClick={() => setConfirmRemove(true)}
              >
                {t('settings.customProviders.row.remove')}
              </Button>
            </div>
          )}
          {/* The model status above says the same as a model, node or server answer of Test. */}
          {test && !off && !(showsModelStatus && test.code?.startsWith('comfy_')) ? (
            <p
              role="status"
              className={test.ok ? 'settings-google-status' : 'settings-provider-attention'}
            >
              {localizedServerText(test.messageText, test.message)}
            </p>
          ) : null}
        </>
      }
    />
  );
}
