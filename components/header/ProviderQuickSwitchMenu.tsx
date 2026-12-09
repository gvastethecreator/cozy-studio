import React from 'react';
import { Check } from 'iconoir-react';
import { Button } from '@/components/ui/button';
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
  return (
    <>
      <div className="px-2 pb-2 pt-1">
        <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
          Image provider
        </div>
        <div className="mt-1 text-[11px] font-semibold text-[color:var(--wb-ink)]">
          Applies to the next generation.
        </div>
      </div>
      <div className="space-y-1">
        {providerOptions.map((option) => {
          const isSelected = option.id === providerId;
          const isUnavailable = !option.canExecute;
          return (
            <Button
              key={option.id}
              variant="ghost"
              type="button"
              data-dropdown-item
              aria-pressed={isSelected}
              aria-label={
                isUntestedGenerationProvider(option.id) ? `${option.label}, untested` : option.label
              }
              disabled={isProviderSaving || isUnavailable}
              data-tooltip={option.tooltip}
              onClick={() => selectProvider(option.id)}
              className={`flex min-h-12 w-full items-center gap-3 rounded-[var(--wb-radius)] border px-3 py-2 text-left transition-[color,background-color,border-color,opacity,transform] ${
                isSelected
                  ? 'border-[color:var(--border)] bg-accent-tint text-[color:var(--wb-ink)]'
                  : 'border-transparent bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] text-[color:var(--wb-ink)] hover:border-[color:var(--wb-border)] hover:bg-white/[0.07]'
              } disabled:cursor-not-allowed `}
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
                    {option.label}
                  </span>
                  {option.status === 'not_configured' ? null : (
                    <ProviderUntestedBadge providerId={option.id} />
                  )}
                </span>
                <span className="mt-0.5 block text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-muted)]">
                  {option.statusDetail}
                </span>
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
          Provider settings and diagnostics
        </Button>
      ) : null}
    </>
  );
}
