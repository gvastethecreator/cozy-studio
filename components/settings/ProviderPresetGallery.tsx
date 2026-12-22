import { IconCopy, IconDownload, IconRefresh } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { ComfyModelCheckEntry } from '../../packages/shared/src/comfyModels';
import {
  checkCustomProviderModels,
  type ComfyProviderCheckView,
} from '../../services/studio-api/providers';
import { useT } from '../../lib/i18n';
import { ComfyModels } from '../comfy/ComfyModels';
import { ComfyModelSetupDialog, ModelLicense, useComfyModelsEvents } from './ComfyModelSetupDialog';

/**
 * Settings → Providers → Custom providers → ComfyUI models: the presets of enabled extensions
 * (Extension API 1.4.0), the same list Create opens. Adding one creates an ordinary ComfyUI provider.
 */
export function ProviderPresetGallery({
  onAdded,
  onClose,
}: {
  onAdded: (label: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <section
      className="settings-custom-provider-card settings-provider-presets"
      aria-label={t('comfyModels.title')}
    >
      <ComfyModels
        title={
          <strong className="text-sm font-semibold text-[color:var(--wb-ink)]">
            {t('comfyModels.title')}
          </strong>
        }
        onAdded={onAdded}
        onClose={onClose}
      />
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
