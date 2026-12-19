import { IconCopy, IconDownload, IconRefresh, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { ComfyModelCheckEntry } from '../../packages/shared/src/comfyModels';
import { customProviderHost } from '../../packages/shared/src/customProviders';
import {
  extensionWorkflowLabel,
  type ProviderPresetListing,
} from '../../packages/shared/src/extensionApi';
import {
  addProviderFromPreset,
  checkCustomProviderModels,
  listProviderPresets,
  type ComfyProviderCheckView,
} from '../../services/studio-api/providers';
import { useExtensionTitle } from '../../lib/codeExtensionState';
import { useT } from '../../lib/i18n';
import { issuesFromError } from './CustomProviderPage';
import { ComfyModelSetupDialog, ModelLicense, useComfyModelsEvents } from './ComfyModelSetupDialog';

/** The files a preset offers when ComfyUI has none of them: one per loader input. */
function offeredFiles(listing: ProviderPresetListing) {
  return (listing.descriptor?.modelFiles ?? []).map((requirement) => ({
    directory: requirement.directory,
    file:
      requirement.files.find((file) => file.name === requirement.offer) ?? requirement.files[0]!,
  }));
}

/**
 * Settings → Providers → Custom providers → Add from preset: the ComfyUI presets of enabled
 * extensions (Extension API 1.4.0). Adding one creates an ordinary ComfyUI provider.
 */
export function ProviderPresetGallery({
  onAdded,
  onClose,
}: {
  onAdded: (label: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t, language, formatBytes } = useT();
  const extensionTitle = useExtensionTitle();
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'error'; message: string }
    | { kind: 'ready'; presets: ProviderPresetListing[]; serverUrl: string | null }
  >({ kind: 'loading' });
  const [adding, setAdding] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listProviderPresets()
      .then((result) => live && setState({ kind: 'ready', ...result }))
      .catch(
        (error: unknown) =>
          live &&
          setState({
            kind: 'error',
            message:
              error instanceof Error ? error.message : t('settings.providerPresets.loadFailed'),
          }),
      );
    return () => {
      live = false;
    };
  }, [t]);

  const server =
    state.kind === 'ready' && state.serverUrl
      ? (customProviderHost({ baseUrl: state.serverUrl }) ?? state.serverUrl)
      : null;

  return (
    <section
      className="settings-custom-provider-card settings-provider-presets"
      aria-label={t('settings.providerPresets.title')}
    >
      <div className="settings-provider-presets-header">
        <strong>{t('settings.providerPresets.title')}</strong>
        <span className="settings-provider-presets-server">
          {state.kind !== 'ready'
            ? null
            : server
              ? t('settings.providerPresets.server', { host: server })
              : t('settings.providerPresets.noServer')}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t('settings.providerPresets.close')}
          data-icon-action=""
          data-tooltip={t('settings.providerPresets.close')}
          onClick={onClose}
        >
          <IconX className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      {state.kind === 'loading' ? (
        <p className="settings-note">{t('settings.providerPresets.loading')}</p>
      ) : state.kind === 'error' ? (
        <p role="alert" className="settings-field-error">
          {state.message}
        </p>
      ) : state.presets.length === 0 ? (
        <p className="settings-note">{t('settings.providerPresets.empty')}</p>
      ) : (
        <ul className="settings-provider-preset-grid">
          {state.presets.map((listing) => {
            const key = `${listing.extensionId}/${listing.presetId}`;
            const label = extensionWorkflowLabel(listing, language);
            const files = offeredFiles(listing);
            const bytes = files.reduce((sum, entry) => sum + (entry.file.size ?? 0), 0);
            const meta = listing.meta;
            const nonCommercial =
              meta?.commercial === false || files.some((entry) => entry.file.commercial === false);
            return (
              <li key={key} className="settings-provider-preset" data-preset={key}>
                <div className="settings-provider-preset-title">
                  <strong>{label.title}</strong>
                  <small>{extensionTitle(listing.extensionId, listing.extensionTitle)}</small>
                </div>
                <p className="settings-provider-preset-description">{label.description}</p>
                {meta ? (
                  <ul className="settings-provider-preset-facts">
                    <li>
                      {meta.task === 'model_generate'
                        ? t('jobs.task.model_generate')
                        : meta.task === 'image_edit'
                          ? t('settings.providerPresets.taskEdit')
                          : t('settings.providerPresets.taskGenerate')}
                    </li>
                    {meta.minVramGb > 0 ? (
                      <li data-tooltip={t('settings.providerPresets.vramNote')}>
                        {t('settings.providerPresets.vram', { gb: meta.minVramGb })}
                      </li>
                    ) : (
                      <li>{t('settings.providerPresets.vramUnmeasured')}</li>
                    )}
                    <li
                      data-tooltip-title={t('settings.providerPresets.files', {
                        count: files.length,
                        size: formatBytes(bytes),
                      })}
                      data-tooltip={files
                        .slice(0, 3)
                        .map(
                          (entry) =>
                            `${entry.file.name} (${entry.directory}${entry.file.size ? `, ${formatBytes(entry.file.size)}` : ''})`,
                        )
                        .join('\n')}
                    >
                      {t('settings.providerPresets.files', {
                        count: files.length,
                        size: formatBytes(bytes),
                      })}
                    </li>
                    <li data-attention={nonCommercial ? '' : undefined}>
                      <ModelLicense
                        name={meta.license}
                        url={meta.licenseUrl}
                        restricted={nonCommercial}
                      />
                    </li>
                  </ul>
                ) : null}
                {listing.issues.length > 0 ? (
                  <p className="settings-provider-attention">
                    {t('settings.providerPresets.invalid', { issue: listing.issues[0]! })}
                  </p>
                ) : null}
                <div className="settings-provider-preset-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={adding !== null || !listing.descriptor}
                    data-tooltip={t('settings.providerPresets.addNote')}
                    onClick={() => {
                      setAdding(key);
                      setAddError(null);
                      addProviderFromPreset({
                        extensionId: listing.extensionId,
                        presetId: listing.presetId,
                      })
                        .then((result) => onAdded(result.provider.descriptor.label))
                        .catch((error: unknown) =>
                          setAddError(issuesFromError(error)[0]?.message ?? null),
                        )
                        .finally(() => setAdding(null));
                    }}
                  >
                    {adding === key
                      ? t('settings.customProviders.adding')
                      : t('settings.providerPresets.add')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {addError ? (
        <p role="alert" className="settings-field-error">
          {addError}
        </p>
      ) : null}
    </section>
  );
}

/**
 * The model files of a ComfyUI provider, checked against its server when the row shows and after
 * each Test. Nothing shows while every file and node is there.
 */
export function ComfyModelStatus({
  providerId,
  refreshKey,
  onCheck,
}: {
  providerId: string;
  refreshKey: number;
  /** Receives the check, so the row can say the provider is not ready. */
  onCheck?: (check: ComfyProviderCheckView | null) => void;
}) {
  const { t, formatBytes } = useT();
  const [check, setCheck] = useState<ComfyProviderCheckView | null>(null);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const run = useCallback(() => {
    setChecking(true);
    checkCustomProviderModels(providerId)
      .then((result) => {
        setCheck(result);
        onCheck?.(result);
      })
      .catch(() => {
        setCheck(null);
        onCheck?.(null);
      })
      .finally(() => setChecking(false));
  }, [providerId, onCheck]);
  useEffect(() => {
    run();
  }, [run, refreshKey]);
  // A finished model download changes what ComfyUI lists.
  useComfyModelsEvents(
    useCallback(
      (payload: { state?: string; providerId?: string }) => {
        if (payload.state === 'done' && payload.providerId === providerId) run();
      },
      [providerId, run],
    ),
  );
  if (!check || check.code === 'ready')
    return settingUp ? (
      <ComfyModelSetupDialog providerId={providerId} onClose={() => setSettingUp(false)} />
    ) : null;
  const missing = check.models.filter(
    (entry): entry is ComfyModelCheckEntry => entry.state === 'missing',
  );
  // The total is shown only when every file says its size.
  const bytes = missing.every((entry) => entry.file.size)
    ? missing.reduce((sum, entry) => sum + (entry.file.size ?? 0), 0)
    : null;
  const manual = missing.some((entry) => entry.ref.includes('/'));
  const links = missing.flatMap((entry) => (entry.file.url ? [entry.file.url] : []));
  return (
    <div className="settings-comfy-models" role="status" data-code={check.code}>
      <div className="settings-comfy-models-line flex-wrap">
        <span className="settings-comfy-models-title grow basis-32">
          {check.code === 'comfy_models_missing' && !manual
            ? [
                t('settings.comfyModels.missing', { count: missing.length }),
                bytes ? formatBytes(bytes) : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : check.message}
        </span>
        {check.code === 'comfy_models_missing' && !manual ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-tooltip={t('settings.comfyModels.setUpNote')}
            onClick={() => setSettingUp(true)}
          >
            <IconDownload className="size-3" aria-hidden="true" />
            {t('settings.comfyModels.setUp')}
          </Button>
        ) : null}
        {links.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-tooltip={t('settings.comfyModels.copyLinksNote')}
            onClick={() => {
              void navigator.clipboard
                .writeText(links.join('\n'))
                .then(() => setCopied(true))
                .catch(() => setCopied(false));
            }}
          >
            <IconCopy className="size-3" aria-hidden="true" />
            {copied ? t('settings.comfyModels.copied') : t('settings.comfyModels.copyLinks')}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={checking}
          aria-label={t('settings.comfyModels.checkAgain')}
          data-tooltip={t('settings.comfyModels.checkAgain')}
          onClick={run}
        >
          <IconRefresh className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      {missing.length > 0 ? (
        <ul className="settings-comfy-models-list">
          {missing.map((entry) => (
            <li key={entry.ref}>
              <code>{entry.file.name}</code>
              <span>{entry.directory}</span>
              <span>{entry.file.size ? formatBytes(entry.file.size) : ''}</span>
              <ModelLicense
                name={entry.file.license}
                url={entry.file.licenseUrl}
                restricted={entry.file.commercial === false}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {check.code === 'comfy_models_missing' ? (
        <p className="settings-note">{t('settings.comfyModels.where')}</p>
      ) : null}
      {settingUp ? (
        <ComfyModelSetupDialog providerId={providerId} onClose={() => setSettingUp(false)} />
      ) : null}
    </div>
  );
}
