import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { SettingsAppearancePanel } from './SettingsAppearancePanel';
import { SettingsOutputPanel } from './SettingsOutputPanel';
import type React from 'react';
import { type GenerationProviderId } from '../../packages/shared/src/generationContracts';
import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
} from '../../packages/shared/src/providerCapabilities';
import {
  EXTERNAL_SCAN_PATH_LABEL,
  type StudioSettingsFormState,
} from '../../lib/studioSettingsForm';
import { type StudioSettingsDomainId } from '../../lib/studioSettingsDomains';
import { SettingsProvidersPanel } from './SettingsProvidersPanel';
import { SettingsGroup, SettingsRow } from './SettingsLayout';
import { useT } from '../../lib/i18n';

interface SettingsFormPanelProps {
  domain: Extract<StudioSettingsDomainId, 'appearance' | 'library' | 'providers' | 'output'>;
  formState: StudioSettingsFormState;
  onFormChange: React.Dispatch<React.SetStateAction<StudioSettingsFormState>>;
  libraryDir: string | null;
  providerOptions: GenerationProviderId[];
  providerCapabilities: GenerationProviderCapabilitiesResponse | null;
  providerRuntimePreflight: GenerationProviderRuntimePreflightResponse | null;
  onRefreshProviders?: () => Promise<void> | void;
}

export function SettingsFormPanel({
  domain,
  formState,
  onFormChange: setFormState,
  libraryDir,
  providerOptions,
  providerCapabilities,
  providerRuntimePreflight,
  onRefreshProviders,
}: SettingsFormPanelProps) {
  const { t } = useT();
  return (
    <div className="settings-form-stack">
      {domain === 'library' && (
        <SettingsGroup id="library.view">
          <SettingsRow id="libraryDetailsPanel">
            <Switch
              aria-label={t('settings.row.libraryDetailsPanel')}
              checked={formState.libraryDetailsPanel}
              onCheckedChange={(nextChecked) =>
                setFormState((prev) => ({ ...prev, libraryDetailsPanel: nextChecked }))
              }
            />
          </SettingsRow>
        </SettingsGroup>
      )}
      {domain === 'library' && (
        <SettingsGroup id="library.data">
          <SettingsRow id="dataFolder">
            <output className="settings-path" data-tooltip={libraryDir ?? undefined}>
              {libraryDir ?? t('settings.library.loadingDataFolder')}
            </output>
          </SettingsRow>
          <SettingsRow id="externalFolder">
            <Input
              value={formState.preferredOutputPath}
              aria-label={t('settings.library.externalScanPath')}
              placeholder="D:/images"
              onChange={(event) =>
                setFormState((prev) => ({ ...prev, preferredOutputPath: event.target.value }))
              }
            />
          </SettingsRow>
          <SettingsRow id="discoverImages">
            <Switch
              aria-label={t('settings.library.discoverExternal')}
              checked={formState.autoDetectOutputSources}
              onCheckedChange={(nextChecked) =>
                setFormState((prev) => ({ ...prev, autoDetectOutputSources: nextChecked }))
              }
            />
          </SettingsRow>
          <SettingsRow id="autoTagGenerated">
            <Switch
              aria-label={t('settings.row.autoTagGenerated')}
              checked={formState.autoTagGenerated}
              onCheckedChange={(nextChecked) =>
                setFormState((prev) => ({ ...prev, autoTagGenerated: nextChecked }))
              }
            />
          </SettingsRow>
        </SettingsGroup>
      )}
      {domain === 'appearance' && (
        <SettingsAppearancePanel value={formState} onChange={setFormState} />
      )}
      {domain === 'providers' && (
        <SettingsProvidersPanel
          formState={formState}
          onFormChange={setFormState}
          providerOptions={providerOptions}
          providerCapabilities={providerCapabilities}
          providerRuntimePreflight={providerRuntimePreflight}
          onRefreshProviders={onRefreshProviders}
        />
      )}
      {domain === 'output' && (
        <SettingsOutputPanel value={formState} onChange={setFormState} libraryDir={libraryDir} />
      )}
    </div>
  );
}
