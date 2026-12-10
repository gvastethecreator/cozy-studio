import React from 'react';
import { IconCheck as Check } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useT } from '../../lib/i18n';
import { requestStudioSettingsDomain } from '../../lib/studioSettingsDomains';
import type { CommandCenterProviderProjection } from '../../lib/commandCenterProjection';
import type { GenerationProviderId } from '../../packages/shared/src';
import { isUntestedGenerationProvider } from '../../packages/shared/src/generationContracts';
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
      <div className="px-2 pb-1 pt-1">
        <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
          {t('providers.menu.title')}
        </div>
      </div>
      <div className="space-y-0.5">
        {providerOptions.map((option) => {
          const isSelected = option.id === providerId;
          const isUnavailable = !option.canExecute;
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
                  ? `${accessibleName}, untested`
                  : accessibleName
              }
              disabled={isProviderSaving || isUnavailable}
              data-tooltip={optionTooltip}
              onClick={() => selectProvider(option.id)}
              className={`flex min-h-(--control-height-lg) w-full items-center gap-2.5 rounded-[var(--wb-radius)] px-2.5 py-1 text-left text-[color:var(--wb-ink)] transition-[color,background-color,opacity] ${
                isSelected
                  ? 'bg-accent-tint'
                  : 'bg-transparent hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]'
              } disabled:cursor-not-allowed`}
            >
              <ProviderBrandMark
                providerId={option.id}
                size="sm"
                canExecute={option.canExecute}
                status={option.status}
              />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal">
                    {option.shortLabel}
                  </span>
                  {option.status === 'not_configured' ? null : (
                    <ProviderUntestedBadge providerId={option.id} />
                  )}
                </span>
                {detailLabel ? (
                  <span className="block truncate text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                    {detailLabel}
                  </span>
                ) : null}
              </span>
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
          className="mt-2 w-full rounded-[var(--wb-radius)] border-t border-[color:var(--wb-line)] px-3 py-2 text-left text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)] transition-colors hover:text-[color:var(--wb-ink)]"
        >
          {t('providers.menu.settings')}
        </Button>
      ) : null}
    </>
  );
}
