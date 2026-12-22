import { Button } from '@/components/ui/button';
import React from 'react';
import { IconChevronDown as ChevronDown } from '@tabler/icons-react';

import { cn } from '../../lib/utils';
import type { CommandCenterProviderProjection } from '../../lib/commandCenterProjection';
import type { GenerationProviderId } from '../../packages/shared/src';
import { ProviderBrandMark } from '../ProviderBrandMark';
import Tooltip from '../StudioTooltip';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { t } from '../../lib/i18n';

const ProviderQuickSwitchMenu = React.lazy(() => import('./ProviderQuickSwitchMenu'));
const ComfyModelsDialog = React.lazy(() => import('../comfy/ComfyModelsDialog'));

export interface ProviderQuickSwitchProps {
  provider: CommandCenterProviderProjection;
  providerOptions: CommandCenterProviderProjection[];
  compactMode?: boolean;
  hasSiblingChip?: boolean;
  isProviderSaving: boolean;
  onSelectProvider: (providerId: GenerationProviderId) => Promise<void> | void;
  onOpenSettings?: () => void;
  placement?: 'bottom-right' | 'top-left' | 'top-right';
  triggerClassName?: string;
  showLabel?: boolean;
  className?: string;
  variant?: 'toolbar' | 'rail';
}

export function ProviderQuickSwitch({
  provider,
  providerOptions,
  compactMode = false,
  hasSiblingChip = false,
  isProviderSaving,
  onSelectProvider,
  onOpenSettings,
  placement = 'bottom-right',
  triggerClassName,
  showLabel = true,
  className,
  variant = 'toolbar',
}: ProviderQuickSwitchProps) {
  const [open, setOpen] = React.useState(false);
  const [modelsOpen, setModelsOpen] = React.useState(false);
  const isRail = variant === 'rail';

  const selectProvider = React.useCallback(
    (providerId: GenerationProviderId) => {
      if (providerId === provider.id || isProviderSaving) return;
      setOpen(false);
      void onSelectProvider(providerId);
    },
    [isProviderSaving, onSelectProvider, provider.id],
  );

  return (
    <div className={cn('relative min-w-0', isRail ? 'flex w-full min-w-0' : null, className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip
          content={
            isRail ? `${provider.label} · ${provider.statusDetail}` : t('header.provider.change')
          }
          position="top"
          hidden={open}
          className="flex w-full min-w-0"
        >
          <ProviderTrigger
            provider={provider}
            compactMode={compactMode}
            hasSiblingChip={hasSiblingChip}
            triggerClassName={triggerClassName}
            showLabel={showLabel}
            isRail={isRail}
            open={open}
          />
        </Tooltip>
        <PopoverContent
          id="provider-quick-switch"
          side={placement.startsWith('top') ? 'top' : 'bottom'}
          align={placement.endsWith('right') ? 'end' : 'start'}
          aria-label={t('header.provider.groupLabel')}
          className="w-[min(92vw,21rem)] gap-1 p-2"
        >
          {open ? (
            <React.Suspense fallback={null}>
              <ProviderQuickSwitchMenu
                providerId={provider.id}
                providerOptions={providerOptions}
                isProviderSaving={isProviderSaving}
                selectProvider={selectProvider}
                onOpenComfyModels={() => setModelsOpen(true)}
                onOpenSettings={onOpenSettings}
                onClose={() => setOpen(false)}
              />
            </React.Suspense>
          ) : null}
        </PopoverContent>
      </Popover>
      {modelsOpen ? (
        <React.Suspense fallback={null}>
          <ComfyModelsDialog
            selectedProviderId={provider.id}
            onUse={onSelectProvider}
            onClose={() => setModelsOpen(false)}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
}

function ProviderTrigger({
  provider,
  compactMode,
  hasSiblingChip,
  triggerClassName,
  showLabel,
  isRail,
  open,
}: Pick<
  ProviderQuickSwitchProps,
  'provider' | 'compactMode' | 'hasSiblingChip' | 'triggerClassName' | 'showLabel'
> & {
  isRail: boolean;
  open: boolean;
}) {
  const providerLabel = provider.id === 'codex' ? 'Codex' : provider.label;
  return (
    <PopoverTrigger
      render={<Button variant="ghost" />}
      type="button"
      aria-label={t('header.provider.triggerLabel', { provider: providerLabel })}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls="provider-quick-switch"
      className={
        triggerClassName ??
        `studio-command-surface studio-hit-target flex h-8 w-8 items-center justify-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-1 text-[color:var(--wb-ink)] transition-[color,background-color,border-color,opacity,transform] hover:border-accent-400/2 hover:bg-accent-500/10 hover:text-[color:var(--wb-ink)] lg:w-auto lg:justify-start lg:gap-1.5 lg:px-2 ${compactMode ? 'lg:max-w-20' : 'lg:max-w-32'}`
      }
    >
      <ProviderBrandMark
        providerId={provider.id}
        size="xs"
        canExecute={provider.canExecute}
        status={provider.status}
      />
      {showLabel ? (
        <span
          className={
            isRail
              ? 'create-engine-name create-provider-chip-label'
              : `hidden min-w-0 truncate text-[length:var(--wbp-label)] font-semibold tracking-normal lg:inline`
          }
        >
          {isRail ? (hasSiblingChip ? provider.shortLabel : providerLabel) : provider.toolbarLabel}
        </span>
      ) : null}
      <ChevronDown
        width={12}
        height={12}
        aria-hidden="true"
        className={
          isRail
            ? `shrink-0 transition-transform ${open ? 'rotate-180' : ''}`
            : `hidden shrink-0 transition-transform lg:block ${open ? 'rotate-180' : ''}`
        }
      />
    </PopoverTrigger>
  );
}
