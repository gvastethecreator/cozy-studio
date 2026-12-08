import { Field, FieldLabel } from '@/components/ui/field';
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
  EXTERNAL_SCAN_PATH_HELP,
  EXTERNAL_SCAN_PATH_LABEL,
  type StudioSettingsFormState,
} from '../../lib/studioSettingsForm';
import { type StudioSettingsDomainId } from '../../lib/studioSettingsDomains';
import { SettingsProvidersPanel } from './SettingsProvidersPanel';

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
  return (
    <div className="settings-form-stack">
      {domain === 'library' && (
        <section className="settings-group">
          <h3>Studio data folder</h3>
          <p className="settings-path">{libraryDir ?? 'Loading data folder…'}</p>
          <h3>Import discovery</h3>
          <Field className="settings-row">
            <FieldLabel className="block">
              <strong>{EXTERNAL_SCAN_PATH_LABEL}</strong>
              <small>{EXTERNAL_SCAN_PATH_HELP}</small>
            </FieldLabel>
            <Input
              className=""
              value={formState.preferredOutputPath}
              aria-label={EXTERNAL_SCAN_PATH_LABEL}
              placeholder="D:/images"
              onChange={(event) =>
                setFormState((prev) => ({ ...prev, preferredOutputPath: event.target.value }))
              }
            />
          </Field>
          <label className="settings-row">
            <strong>Discover external images</strong>
            <Switch
              aria-label="Discover external images"
              checked={formState.autoDetectOutputSources}
              onCheckedChange={(nextChecked) =>
                setFormState((prev) => ({ ...prev, autoDetectOutputSources: nextChecked }))
              }
            />
          </label>
        </section>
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
