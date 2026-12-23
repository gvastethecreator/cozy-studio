import React, { useCallback, useEffect, useState } from 'react';
import { IconCheck as Check, IconSettings as SettingsIcon } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useCodeExtensions } from '../../lib/codeExtensionState';
import { useT } from '../../lib/i18n';
import { requestStudioSettingsDomain } from '../../lib/studioSettingsDomains';
import type { CommandCenterProviderProjection } from '../../lib/commandCenterProjection';
import type { GenerationProviderId } from '../../packages/shared/src';
import { isUntestedGenerationProvider } from '../../packages/shared/src/providers/registry';
import { getComfyModelDownload } from '../../services/studio-api/comfy';
import { ComfyIcon } from '../comfy/comfyParts';
import { ProviderBrandMark, ProviderUntestedBadge } from '../ProviderBrandMark';
import { useComfyModelsEvents } from '../settings/ComfyModelSetupDialog';

/** Opens the ComfyUI models. While one downloads, the row says how far it is. */
function ComfyModelsItem({ onOpen }: { onOpen: () => void }) {
  const { t, formatPercent } = useT();
  const [share, setShare] = useState<number | null>(null);
  const read = useCallback(() => {
    getComfyModelDownload().then(
      ({ download }) =>
        setShare(
          download?.state === 'running' && download.totalBytes
            ? (100 * download.bytesDone) / download.totalBytes
            : null,
        ),
      () => setShare(null),
    );
  }, []);
  useEffect(() => read(), [read]);
  useComfyModelsEvents(read);
  return (
    <Button
      variant="ghost"
      type="button"
      data-dropdown-item
      onClick={onOpen}
      className="studio-menu-row mt-1"
    >
      <span className="grid size-6 shrink-0 place-items-center" aria-hidden="true">
        <ComfyIcon size={16} />
      </span>
      <span className="min-w-0 flex-1">{t('comfyModels.title')}</span>
      {share === null ? null : (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {formatPercent(share)}
        </span>
      )}
    </Button>
  );
}

export default function ProviderQuickSwitchMenu({
  providerId,
  providerOptions,
  isProviderSaving,
  selectProvider,
  onOpenComfyModels,
  onOpenSettings,
  onClose,
}: {
  providerId: GenerationProviderId;
  providerOptions: CommandCenterProviderProjection[];
  isProviderSaving: boolean;
  selectProvider: (providerId: GenerationProviderId) => void;
  onOpenComfyModels: () => void;
  onOpenSettings?: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  // Only an enabled extension with presets has models to offer.
  const hasModels = useCodeExtensions().some(
    ({ state, permissions }) => state === 'enabled' && permissions.includes('providers.presets'),
  );
  // Off stays a choice: Create then offers to start it. Offline says nothing about one provider.
  const canChoose = (option: CommandCenterProviderProjection) =>
    option.canExecute ||
    option.status === 'off' ||
    option.status === 'offline' ||
    option.id === providerId;
  const toConnect = onOpenSettings ? providerOptions.filter((option) => !canChoose(option)) : [];
  const openProviderSettings = () => {
    onClose();
    requestStudioSettingsDomain('providers', 'accounts');
    onOpenSettings?.();
  };
  const row = (option: CommandCenterProviderProjection, connect: boolean) => {
    const isSelected = option.id === providerId;
    const detailLabel = option.label !== option.shortLabel ? option.label : null;
    const accessibleName = detailLabel ? `${option.shortLabel}, ${detailLabel}` : option.shortLabel;
    const optionTooltip =
      option.tooltip && option.tooltip !== option.statusDetail
        ? `${option.statusDetail} · ${option.tooltip}`
        : option.statusDetail;
    return (
      <Button
        key={option.id}
        variant="ghost"
        type="button"
        data-dropdown-item
        aria-pressed={connect ? undefined : isSelected}
        aria-label={
          connect
            ? t('providers.menu.connectOne', { name: accessibleName, state: option.statusDetail })
            : isUntestedGenerationProvider(option.id)
              ? `${accessibleName}, ${t('providers.untested')}`
              : accessibleName
        }
        disabled={isProviderSaving || (!connect && !option.canExecute && option.status !== 'off')}
        data-tooltip-title={option.label}
        data-tooltip={optionTooltip}
        onClick={() => (connect ? openProviderSettings() : selectProvider(option.id))}
        className="studio-menu-row"
      >
        <ProviderBrandMark
          providerId={option.id}
          size="xs"
          canExecute={option.canExecute}
          status={option.status}
        />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="truncate font-medium">{option.shortLabel}</span>
          {connect ? null : <ProviderUntestedBadge providerId={option.id} />}
        </span>
        {option.canExecute ? null : (
          <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground">
            {option.statusDetail}
          </span>
        )}
        {isSelected ? <Check width={15} height={15} aria-hidden="true" /> : null}
      </Button>
    );
  };
  return (
    <>
      <div className="space-y-0.5" role="group" aria-label={t('providers.menu.title')}>
        <p className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
          {t('providers.menu.draft')}
        </p>
        {providerOptions
          .filter((option) => !toConnect.includes(option))
          .map((option) => row(option, false))}
      </div>
      {toConnect.length ? (
        <div className="mt-1 space-y-0.5" role="group" aria-label={t('providers.menu.connect')}>
          <p className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground" aria-hidden="true">
            {t('providers.menu.connect')}
          </p>
          {toConnect.map((option) => row(option, true))}
        </div>
      ) : null}
      {hasModels ? (
        <ComfyModelsItem
          onOpen={() => {
            onClose();
            onOpenComfyModels();
          }}
        />
      ) : null}
      {onOpenSettings ? (
        <Button
          variant="ghost"
          type="button"
          data-dropdown-item
          onClick={() => {
            onClose();
            requestStudioSettingsDomain('providers', 'defaultProvider');
            onOpenSettings();
          }}
          className={hasModels ? 'studio-menu-row' : 'studio-menu-row mt-1'}
        >
          <span className="grid size-6 shrink-0 place-items-center" aria-hidden="true">
            <SettingsIcon width={16} height={16} />
          </span>
          {t('providers.menu.settings')}
        </Button>
      ) : null}
    </>
  );
}
