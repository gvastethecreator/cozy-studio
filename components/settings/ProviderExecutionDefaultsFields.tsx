import { useId, type ReactNode } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { localizedServerText } from '../../lib/serverText';
import { findNeonModel } from '../../packages/shared/src/providers/neon';
import type { ProviderDefaultSettings } from '../../packages/shared/src/studioSettings';
import type { GenerationProviderRuntimePreflight } from '../../packages/shared/src/providerCapabilities';
import { t, useT } from '../../lib/i18n';
import { effortLabel } from '../../lib/composerOptionLabels';
import { formatAntigravityModelLabel } from '../../packages/shared/src/antigravityUsage';
import {
  DEFAULT_GOOGLE_IMAGE_MODEL,
  GOOGLE_IMAGE_MODEL_OPTIONS,
  GOOGLE_NANO_BANANA_3_MODEL,
  resolveGoogleImageModel,
} from '../../packages/shared/src/googleImageContract';
import {
  CODEX_HTTP_CHAT_MODEL,
  CODEX_HTTP_IMAGE_DISPLAY_NAME,
  CODEX_HTTP_IMAGE_MODELS,
  CODEX_HTTP_REASONING,
  isCodexHttpImageModel,
} from '../../packages/shared/src/codexExecutionContract';
import {
  GENERIC_DEFAULTS_FIELDS,
  type ProviderDefaultsFields,
} from '../../packages/shared/src/providers/manifest';
import { getProviderManifest } from '../../packages/shared/src/providers/registry';

interface ProviderDefaultsProps {
  value: ProviderDefaultSettings;
  onChange: (patch: Partial<ProviderDefaultSettings>) => void;
  /** What the provider answered: its models and its own default. */
  preflight?: GenerationProviderRuntimePreflight;
}

const settingsPanel = (providerId: string) =>
  getProviderManifest(providerId)?.ui.settings ?? {
    kind: 'fields' as const,
    fields: GENERIC_DEFAULTS_FIELDS,
  };

/** A closed list. The empty value means what the provider or Studio picks. */
function DefaultsSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string | null) => void;
  options: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
}) {
  return (
    <Select<string>
      modal={false}
      value={value}
      onValueChange={(next: string | null) => onChange((next ?? '').trim() || null)}
      items={options.map((option) => ({ value: option.value, label: option.label }))}
    >
      <SelectTrigger aria-label={label} className="min-w-0 w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The models a provider lists itself, and a saved one it no longer has. */
function listedModels(
  value: ProviderDefaultSettings,
  preflight: ProviderDefaultsProps['preflight'],
) {
  const panel = settingsPanel(value.providerId);
  const listed = panel.kind === 'fields' && panel.fields.model.source !== 'text';
  const models = listed ? (preflight?.availableModels ?? []) : [];
  const stored = value.model?.trim() || '';
  return { models, missing: models.length > 0 && stored && !models.includes(stored) ? stored : '' };
}

function FieldsModelControl({
  value,
  onChange,
  preflight,
  field,
}: ProviderDefaultsProps & { field: ProviderDefaultsFields['model'] }) {
  const suggestionsId = useId();
  const neonCatalog = preflight?.neonCatalog;
  const defaultModel = preflight?.defaultModel;
  const { models, missing } = listedModels(value, preflight);
  const isNeon = value.providerId === 'neon';
  const labelById = new Map(
    (preflight?.availableModelOptions ?? []).map((option) => [option.id, option.label]),
  );
  const labelFor = (modelId: string) =>
    (isNeon ? findNeonModel(modelId)?.short : undefined) ??
    labelById.get(modelId) ??
    (field.titleCaseIds ? formatAntigravityModelLabel(modelId) : modelId);
  const defaultSource =
    field.defaultFrom === 'cli'
      ? t('composer.options.cliDefault')
      : t('settings.defaults.provider');
  const label = t('settings.defaults.model');
  if (neonCatalog && models.length === 0)
    return (
      <span
        className="settings-google-meta"
        data-tooltip={localizedServerText(neonCatalog.images[0]?.locked, t('server.neon.absent'))}
      >
        {neonCatalog.images.length ? t('neon.noneEnabled') : t('neon.empty')}
      </span>
    );
  if (models.length > 0)
    return (
      <DefaultsSelect
        label={label}
        value={value.model ?? ''}
        onChange={(model) => onChange({ model })}
        options={[
          {
            value: '',
            label: !defaultModel
              ? defaultSource
              : isNeon
                ? `${labelFor(defaultModel)} · ${t('neon.default')}`
                : `${defaultSource} (${labelFor(defaultModel)})`,
          },
          ...(missing && !neonCatalog?.images.some((model) => model.id === missing)
            ? [{ value: missing, label: t('settings.defaults.unavailable', { model: missing }) }]
            : []),
          ...models.map((model) => ({ value: model, label: labelFor(model) })),
          ...(neonCatalog?.images ?? [])
            .filter((model) => model.locked)
            .map((model) => ({
              value: model.id,
              label: `${model.short} · ${localizedServerText(model.locked, t('neon.locked'))}`,
              disabled: true,
            })),
        ]}
      />
    );
  const isText = field.source === 'text';
  const suggestions = field.suggestions ?? [];
  return (
    <>
      <Input
        value={value.model ?? ''}
        onChange={(event) => onChange({ model: event.target.value.trim() || null })}
        // The default model itself, as a placeholder says it; the field is too narrow for more.
        placeholder={isText && defaultModel ? labelFor(defaultModel) : defaultSource}
        list={suggestions.length > 0 ? suggestionsId : undefined}
        aria-label={label}
        className="min-w-0 w-full font-mono placeholder:text-xs"
        data-tooltip={isText ? (defaultModel ?? undefined) : undefined}
      />
      {suggestions.length > 0 ? (
        <datalist id={suggestionsId}>
          {suggestions.map((model) => (
            <option key={model} value={model} />
          ))}
        </datalist>
      ) : null}
    </>
  );
}

/** The model a provider uses when a job names none: one control, without a visible label. */
export function ProviderModelControl({ value, onChange, preflight }: ProviderDefaultsProps) {
  useT();
  const panel = settingsPanel(value.providerId);
  if (panel.kind === 'chatgpt_http')
    return (
      <DefaultsSelect
        label={t('settings.defaults.chatImage')}
        value={value.imageModel ?? ''}
        onChange={(model) =>
          onChange({ imageModel: model && isCodexHttpImageModel(model) ? model : null })
        }
        options={[
          {
            value: '',
            label: t('settings.defaults.studio', { model: CODEX_HTTP_IMAGE_DISPLAY_NAME }),
          },
          ...CODEX_HTTP_IMAGE_MODELS.map((model) => ({
            value: model.id,
            label: model.displayName,
          })),
        ]}
      />
    );
  if (panel.kind === 'google_image') {
    const defaultModel = preflight?.defaultModel || DEFAULT_GOOGLE_IMAGE_MODEL;
    const name =
      GOOGLE_IMAGE_MODEL_OPTIONS.find((option) => option.id === defaultModel)?.displayName ??
      DEFAULT_GOOGLE_IMAGE_MODEL;
    return (
      <DefaultsSelect
        label={t('settings.defaults.model')}
        value={value.model ?? ''}
        onChange={(model) => onChange({ model, serviceTier: null })}
        options={[
          { value: '', label: `${t('settings.defaults.provider')} (${name})` },
          ...GOOGLE_IMAGE_MODEL_OPTIONS.map((option) => ({
            value: option.id,
            label: `${option.displayName} (${option.id})`,
          })),
        ]}
      />
    );
  }
  return (
    <FieldsModelControl
      value={value}
      onChange={onChange}
      preflight={preflight}
      field={panel.fields.model}
    />
  );
}

/** What is wrong with the saved defaults, with its fix beside it. Nothing shows while they work. */
export function ProviderDefaultsNotice({ value, onChange, preflight }: ProviderDefaultsProps) {
  useT();
  const { missing } = listedModels(value, preflight);
  // Only older saved values need the fix.
  const incompatible =
    settingsPanel(value.providerId).kind === 'chatgpt_http' &&
    ((value.model && value.model !== CODEX_HTTP_CHAT_MODEL) ||
      (value.reasoningEffort && value.reasoningEffort !== CODEX_HTTP_REASONING) ||
      value.serviceTier);
  if (!incompatible && !missing) return null;
  return (
    <div className="flex flex-wrap items-center gap-(--space-2)">
      <p
        role="status"
        className="min-w-0 flex-1 text-xs text-[color:var(--wb-warning)] [overflow-wrap:anywhere]"
      >
        {incompatible
          ? t('settings.defaults.httpAlert')
          : t('settings.defaults.unlisted', { model: missing })}
      </p>
      {incompatible ? (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={() =>
            onChange({
              model: CODEX_HTTP_CHAT_MODEL,
              reasoningEffort: CODEX_HTTP_REASONING,
              serviceTier: null,
            })
          }
        >
          {t('settings.defaults.httpApply')}
        </Button>
      ) : null}
    </div>
  );
}

function OptionField({
  label,
  name,
  children,
}: {
  label: string;
  name: string;
  children: ReactNode;
}) {
  return (
    <Field className="flex min-w-0 flex-col gap-(--space-2)">
      <FieldLabel
        aria-label={name}
        className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
      >
        {label}
      </FieldLabel>
      {children}
    </Field>
  );
}

/** The other defaults a provider takes, such as reasoning and speed. Many take none. */
export function ProviderRunOptions({ value, onChange, preflight }: ProviderDefaultsProps) {
  useT();
  const panel = settingsPanel(value.providerId);
  if (panel.kind === 'chatgpt_http') return null;
  if (panel.kind === 'google_image') {
    if (
      resolveGoogleImageModel(value.model ?? preflight?.defaultModel) !== GOOGLE_NANO_BANANA_3_MODEL
    )
      return (
        <p className="text-xs text-[color:var(--wb-muted)]">{t('settings.defaults.googleHint')}</p>
      );
    const levels = ['minimal', 'medium', 'high'] as const;
    const level = levels.find((entry) => entry === value.reasoningEffort);
    return (
      <div className="settings-provider-options">
        <OptionField label={t('settings.defaults.level')} name={t('settings.defaults.thinking')}>
          <DefaultsSelect
            label={t('settings.defaults.thinking')}
            value={level ?? ''}
            onChange={(next) =>
              onChange({
                reasoningEffort: levels.find((entry) => entry === next) ?? null,
                serviceTier: null,
              })
            }
            options={[
              { value: '', label: t('settings.defaults.provider') },
              ...levels.map((entry) => ({
                value: entry,
                label: t(`composer.options.thinking.${entry}`),
              })),
            ]}
          />
        </OptionField>
      </div>
    );
  }

  const { reasoning, serviceTier } = panel.fields;
  if (reasoning === false && !serviceTier) return null;
  return (
    <div className="settings-provider-options">
      {reasoning === false ? null : (
        <OptionField label={t('composer.options.reasoning')} name={t('settings.defaults.effort')}>
          {reasoning ? (
            <DefaultsSelect
              label={t('settings.defaults.effort')}
              value={value.reasoningEffort ?? ''}
              onChange={(reasoningEffort) => onChange({ reasoningEffort })}
              options={[
                { value: '', label: t('settings.defaults.provider') },
                ...reasoning.map((option) => ({
                  value: option.value,
                  label: effortLabel(option.value),
                })),
              ]}
            />
          ) : (
            <Input
              value={value.reasoningEffort ?? ''}
              onChange={(event) => onChange({ reasoningEffort: event.target.value.trim() || null })}
              placeholder={t('settings.defaults.provider')}
              aria-label={t('settings.defaults.effort')}
              className="min-w-0 w-full font-mono"
            />
          )}
        </OptionField>
      )}
      {serviceTier ? (
        <OptionField label={t('settings.defaults.tierLabel')} name={t('settings.defaults.tier')}>
          <DefaultsSelect
            label={t('settings.defaults.tier')}
            value={value.serviceTier ?? ''}
            onChange={(next) =>
              onChange({ serviceTier: next === 'fast' || next === 'flex' ? next : null })
            }
            options={[
              { value: '', label: t('settings.defaults.provider') },
              ...serviceTier.map((option) => ({
                value: option.value,
                label: option.value === 'fast' ? t('composer.options.fast') : option.label,
              })),
            ]}
          />
        </OptionField>
      ) : null}
    </div>
  );
}
