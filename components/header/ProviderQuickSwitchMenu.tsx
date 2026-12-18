import React from 'react';
import { IconCheck as Check, IconSettings as SettingsIcon } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useT } from '../../lib/i18n';
import { requestStudioSettingsDomain } from '../../lib/studioSettingsDomains';
import type { CommandCenterProviderProjection } from '../../lib/commandCenterProjection';
import type { GenerationProviderId } from '../../packages/shared/src';
import { isUntestedGenerationProvider } from '../../packages/shared/src/providers/registry';
import { ProviderBrandMark, ProviderUntestedBadge } from '../ProviderBrandMark';

export default function ProviderQuickSwitchMenu({
  providerId,
  providerOptions,
  isProviderSaving,
  selectProvider,
  onOpenSettings,
  onClose,
}: {
  providerId: GenerationProviderId;
  providerOptions: CommandCenterProviderProjection[];
  isProviderSaving: boolean;
  selectProvider: (providerId: GenerationProviderId) => void;
  onOpenSettings?: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <>
      <div className="space-y-0.5" role="group" aria-label={t('providers.menu.title')}>
        {providerOptions.map((option) => {
          const isSelected = option.id === providerId;
          // An off provider stays a choice: Create then offers Start ComfyUI.
          const isUnavailable = !option.canExecute && option.status !== 'off';
          const detailLabel = option.label !== option.shortLabel ? option.label : null;
          const accessibleName = detailLabel
            ? `${option.shortLabel}, ${detailLabel}`
            : option.shortLabel;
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
              aria-pressed={isSelected}
              aria-label={
                isUntestedGenerationProvider(option.id)
                  ? `${accessibleName}, ${t('providers.untested')}`
                  : accessibleName
              }
              disabled={isProviderSaving || isUnavailable}
              data-tooltip-title={option.label}
              data-tooltip={optionTooltip}
              onClick={() => selectProvider(option.id)}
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
                {option.status === 'not_configured' ? null : (
                  <ProviderUntestedBadge providerId={option.id} />
                )}
              </span>
              {option.canExecute ? null : (
                <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground">
                  {option.statusDetail}
                </span>
              )}
              {isSelected ? <Check width={15} height={15} aria-hidden="true" /> : null}
            </Button>
          );
        })}
      </div>
      {onOpenSettings ? (
        <Button
          variant="ghost"
          type="button"
          data-dropdown-item
          onClick={() => {
            onClose();
            requestStudioSettingsDomain('providers');
            onOpenSettings();
          }}
          className="studio-menu-row mt-1"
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
