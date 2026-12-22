import { localizedServerText } from '../../lib/serverText';
import { findNeonModel, type NeonCatalog } from '../../packages/shared/src/providers/neon';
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
import type { ProviderDefaultSettings } from '../../packages/shared/src/studioSettings';
import { t, useT } from '../../lib/i18n';
import { effortLabel } from '../../lib/composerOptionLabels';
import { useId } from 'react';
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
  CODEX_HTTP_MODEL,
  CODEX_HTTP_REASONING,
  isCodexHttpImageModel,
} from '../../packages/shared/src/codexExecutionContract';
import {
  GENERIC_DEFAULTS_FIELDS,
  type ProviderDefaultsFields,
} from '../../packages/shared/src/providers/manifest';
import { getProviderManifest } from '../../packages/shared/src/providers/registry';

function ChatGptExecutionDefaults({
  value,
  onChange,
}: {
  value: ProviderDefaultSettings;
  onChange: (patch: Partial<ProviderDefaultSettings>) => void;
}) {
  const studioLabel = t('settings.defaults.studio', { model: CODEX_HTTP_IMAGE_DISPLAY_NAME });
  const incompatible =
    (value.model && value.model !== CODEX_HTTP_CHAT_MODEL) ||
    (value.reasoningEffort && value.reasoningEffort !== CODEX_HTTP_REASONING) ||
    value.serviceTier;
  return (
    <div className="md:col-span-2 grid gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] p-(--space-4) md:grid-cols-2">
      <Field className="flex min-w-0 flex-col gap-(--space-2)">
        <FieldLabel
          aria-label={t('settings.defaults.chatImage')}
          className="text-xs text-[color:var(--wb-dim)]"
        >
          {t('composer.options.imageModel')}
        </FieldLabel>
        <Select<string>
          modal={false}
          value={String(value.imageModel ?? '')}
          onValueChange={(nextValue: string | null) =>
            onChange({
              imageModel: nextValue !== null && isCodexHttpImageModel(nextValue) ? nextValue : null,
            })
          }
          items={[
            {
              value: String(''),
              label: studioLabel,
            },
            ...CODEX_HTTP_IMAGE_MODELS.map((model) => ({
              value: String(model.id),
              label: model.displayName,
            })),
          ]}
        >
          <SelectTrigger aria-label={t('settings.defaults.chatImage')} className="">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('')}>{studioLabel}</SelectItem>
            {CODEX_HTTP_IMAGE_MODELS.map((model) => (
              <SelectItem key={model.id} value={String(model.id)}>
                {model.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {/* Only older saved values need the fix; it sits beside the reason. */}
      {incompatible ? (
        <div className="flex flex-wrap items-center gap-(--space-2) md:col-span-2">
          <p role="status" className="min-w-0 flex-1 text-xs text-[color:var(--wb-warning)]">
            {t('settings.defaults.httpAlert')}
          </p>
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
        </div>
      ) : null}
    </div>
  );
}

function GoogleExecutionDefaults({
  value,
  onChange,
  providerDefaultModel,
}: {
  value: ProviderDefaultSettings;
  onChange: (patch: Partial<ProviderDefaultSettings>) => void;
  providerDefaultModel?: string | null;
}) {
  const effectiveModel = resolveGoogleImageModel(value.model ?? providerDefaultModel);
  const defaultOption = GOOGLE_IMAGE_MODEL_OPTIONS.find(
    (option) => option.id === (providerDefaultModel || DEFAULT_GOOGLE_IMAGE_MODEL),
  );
  const googleDefault =
    t('settings.defaults.provider') +
    ' (' +
    (defaultOption?.displayName ?? DEFAULT_GOOGLE_IMAGE_MODEL) +
    ')';
  const isNb3 = effectiveModel === GOOGLE_NANO_BANANA_3_MODEL;

  return (
    <div className="md:col-span-2 grid gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] p-(--space-4) md:grid-cols-2">
      <Field className="flex min-w-0 flex-col gap-(--space-2)">
        <FieldLabel
          aria-label={t('settings.defaults.model')}
          className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
        >
          {t('composer.options.model')}
        </FieldLabel>
        <Select<string>
          modal={false}
          value={String(value.model ?? '')}
          onValueChange={(nextValue: string | null) =>
            onChange({
              model: (nextValue ?? '').trim() || null,
              serviceTier: null,
            })
          }
          items={[
            {
              value: '',
              label: googleDefault,
            },
            ...GOOGLE_IMAGE_MODEL_OPTIONS.map((option) => ({
              value: option.id,
              label: `${option.displayName} (${option.id})`,
            })),
          ]}
        >
          <SelectTrigger aria-label={t('settings.defaults.model')} className="min-w-0 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="">{googleDefault}</SelectItem>
            {GOOGLE_IMAGE_MODEL_OPTIONS.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.displayName} ({option.id})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {isNb3 ? (
        <Field className="flex min-w-0 flex-col gap-(--space-2)">
          <FieldLabel
            aria-label={t('settings.defaults.thinking')}
            className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
          >
            {t('settings.defaults.level')}
          </FieldLabel>
          <Select<string>
            modal={false}
            value={
              value.reasoningEffort === 'minimal' ||
              value.reasoningEffort === 'medium' ||
              value.reasoningEffort === 'high'
                ? value.reasoningEffort
                : ''
            }
            onValueChange={(nextValue: string | null) =>
              onChange({
                reasoningEffort:
                  nextValue === 'minimal' || nextValue === 'medium' || nextValue === 'high'
                    ? nextValue
                    : null,
                serviceTier: null,
              })
            }
            items={[
              { value: '', label: t('settings.defaults.provider') },
              { value: 'minimal', label: t('composer.options.thinking.minimal') },
              { value: 'medium', label: t('composer.options.thinking.medium') },
              { value: 'high', label: t('composer.options.thinking.high') },
            ]}
          >
            <SelectTrigger aria-label={t('settings.defaults.thinking')} className="min-w-0 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('settings.defaults.provider')}</SelectItem>
              <SelectItem value="minimal">{t('composer.options.thinking.minimal')}</SelectItem>
              <SelectItem value="medium">{t('composer.options.thinking.medium')}</SelectItem>
              <SelectItem value="high">{t('composer.options.thinking.high')}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      ) : (
        <div className="flex items-end pb-(--space-2) text-xs text-[color:var(--wb-muted)]">
          {t('settings.defaults.googleHint')}
        </div>
      )}
    </div>
  );
}

function ProviderModelField({
  value,
  onChange,
  neonCatalog,
  availableModels,
  availableModelOptions,
  providerDefaultModel,
  field,
}: {
  value: ProviderDefaultSettings;
  onChange: (patch: Partial<ProviderDefaultSettings>) => void;
  neonCatalog?: NeonCatalog;
  availableModels?: string[];
  availableModelOptions?: Array<{ id: string; label: string }>;
  providerDefaultModel?: string | null;
  field: ProviderDefaultsFields['model'];
}) {
  const suggestionsId = useId();
  const isText = field.source === 'text';
  const suggestions = field.suggestions ?? [];
  const modelOptions = availableModels ?? [];
  const labelById = new Map(
    (availableModelOptions ?? []).map((option) => [option.id, option.label]),
  );
  const labelFor = (modelId: string) =>
    (value.providerId === 'neon' ? findNeonModel(modelId)?.short : undefined) ??
    labelById.get(modelId) ??
    (field.titleCaseIds ? formatAntigravityModelLabel(modelId) : modelId);
  const storedModel = value.model?.trim() || '';
  const unavailableModel = storedModel && !modelOptions.includes(storedModel);
  const hasModels = !isText && modelOptions.length > 0;
  const defaultSource =
    field.defaultFrom === 'cli'
      ? t('composer.options.cliDefault')
      : t('settings.defaults.provider');
  const defaultLabel =
    value.providerId === 'neon' && providerDefaultModel
      ? labelFor(providerDefaultModel) + ' · ' + t('neon.default')
      : providerDefaultModel
        ? defaultSource + ' (' + labelFor(providerDefaultModel) + ')'
        : defaultSource;
  const unavailableLabel = t('settings.defaults.unavailable', { model: storedModel });
  return (
    <Field className="flex min-w-0 flex-col gap-(--space-2)">
      <FieldLabel
        aria-label={t('settings.defaults.model')}
        className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
      >
        {t('composer.options.model')}
      </FieldLabel>
      {neonCatalog && !hasModels ? (
        <span
          className="settings-google-meta"
          title={localizedServerText(neonCatalog.images[0]?.locked, t('server.neon.absent'))}
        >
          {neonCatalog.images.length ? t('neon.noneEnabled') : t('neon.empty')}
        </span>
      ) : hasModels ? (
        <Select<string>
          modal={false}
          value={String(value.model ?? '')}
          onValueChange={(nextValue: string | null) =>
            onChange({ model: (nextValue ?? '').trim() || null })
          }
          items={[
            { value: String(''), label: String(defaultLabel) },
            ...[unavailableModel ? { value: String(storedModel), label: unavailableLabel } : null]
              .flat()
              .filter((item) => item != null && typeof item === 'object'),
            ...[modelOptions.map((model) => ({ value: String(model), label: labelFor(model) }))]
              .flat()
              .filter((item) => item != null && typeof item === 'object'),
          ]}
        >
          <SelectTrigger aria-label={t('settings.defaults.model')} className=" min-w-0 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('')}>{defaultLabel}</SelectItem>
            {unavailableModel && !neonCatalog?.images.some((m) => m.id === storedModel) ? (
              <SelectItem value={String(storedModel)}>{unavailableLabel}</SelectItem>
            ) : null}
            {modelOptions.map((model) => (
              <SelectItem key={model} value={String(model)}>
                {labelFor(model)}
              </SelectItem>
            ))}
            {neonCatalog?.images
              .filter((m) => m.locked)
              .map((m) => (
                <SelectItem disabled key={m.id} value={m.id}>
                  {m.short} · {localizedServerText(m.locked, t('neon.locked'))}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      ) : (
        <>
          <Input
            value={value.model ?? ''}
            onChange={(event) => onChange({ model: event.target.value.trim() || null })}
            // The default model itself, as a placeholder says it; the field is too narrow for more.
            placeholder={
              isText && providerDefaultModel ? labelFor(providerDefaultModel) : defaultSource
            }
            list={suggestions.length > 0 ? suggestionsId : undefined}
            aria-label={t('settings.defaults.model')}
            className="min-w-0 w-full font-mono placeholder:text-xs"
            title={isText ? (providerDefaultModel ?? undefined) : undefined}
          />
          {suggestions.length > 0 ? (
            <datalist id={suggestionsId}>
              {suggestions.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
          ) : null}
        </>
      )}
      {hasModels && unavailableModel ? (
        <p
          role="status"
          className="text-[length:var(--wbp-label)] leading-relaxed text-[color:var(--wb-warning)] [overflow-wrap:anywhere]"
        >
          {t('settings.defaults.unlisted', { model: storedModel })}
        </p>
      ) : null}
    </Field>
  );
}

export function ProviderExecutionDefaultsFields({
  value,
  onChange,
  neonCatalog,
  availableModels,
  availableModelOptions,
  providerDefaultModel,
}: {
  value: ProviderDefaultSettings;
  onChange: (patch: Partial<ProviderDefaultSettings>) => void;
  neonCatalog?: NeonCatalog;
  availableModels?: string[];
  availableModelOptions?: Array<{ id: string; label: string }>;
  providerDefaultModel?: string | null;
}) {
  useT();
  const panel = getProviderManifest(value.providerId)?.ui.settings ?? {
    kind: 'fields',
    fields: GENERIC_DEFAULTS_FIELDS,
  };
  if (panel.kind === 'chatgpt_http')
    return <ChatGptExecutionDefaults value={value} onChange={onChange} />;
  if (panel.kind === 'google_image')
    return (
      <GoogleExecutionDefaults
        value={value}
        onChange={onChange}
        providerDefaultModel={providerDefaultModel}
      />
    );

  const { fields } = panel;
  const effortOptions =
    fields.reasoning &&
    fields.reasoning.map((option) => ({ ...option, label: effortLabel(option.value) }));
  const serviceTiers = fields.serviceTier?.map((option) =>
    option.value === 'fast' ? { ...option, label: t('composer.options.fast') } : option,
  );

  return (
    <div
      className={`md:col-span-2 grid gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] p-(--space-4) ${value.providerId === 'neon' ? '' : 'md:grid-cols-3'}`}
    >
      <ProviderModelField
        value={value}
        onChange={onChange}
        neonCatalog={neonCatalog}
        availableModels={availableModels}
        availableModelOptions={availableModelOptions}
        providerDefaultModel={providerDefaultModel}
        field={fields.model}
      />
      {effortOptions === false ? null : (
        <Field className="flex min-w-0 flex-col gap-(--space-2)">
          <FieldLabel
            aria-label={t('settings.defaults.effort')}
            className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
          >
            {t('composer.options.reasoning')}
          </FieldLabel>
          {effortOptions ? (
            <Select<string>
              modal={false}
              value={String(value.reasoningEffort ?? '')}
              onValueChange={(nextValue: string | null) =>
                onChange({ reasoningEffort: (nextValue ?? '').trim() || null })
              }
              items={[
                { value: String(''), label: t('settings.defaults.provider') },
                ...effortOptions,
              ]}
            >
              <SelectTrigger aria-label={t('settings.defaults.effort')} className=" min-w-0 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={String('')}>{t('settings.defaults.provider')}</SelectItem>
                {effortOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              value={value.reasoningEffort ?? ''}
              onChange={(event) => onChange({ reasoningEffort: event.target.value.trim() || null })}
              placeholder={t('settings.defaults.provider')}
              aria-label={t('settings.defaults.effort')}
              className=" min-w-0 w-full font-mono"
            />
          )}
        </Field>
      )}
      {serviceTiers ? (
        <Field className="flex min-w-0 flex-col gap-(--space-2)">
          <FieldLabel
            aria-label={t('settings.defaults.tier')}
            className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
          >
            {t('settings.defaults.tierLabel')}
          </FieldLabel>
          <Select<string>
            modal={false}
            value={String(value.serviceTier ?? '')}
            onValueChange={(nextValue: string | null) =>
              onChange({
                serviceTier: nextValue === 'fast' || nextValue === 'flex' ? nextValue : null,
              })
            }
            items={[{ value: String(''), label: t('settings.defaults.provider') }, ...serviceTiers]}
          >
            <SelectTrigger aria-label={t('settings.defaults.tier')} className=" min-w-0 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String('')}>{t('settings.defaults.provider')}</SelectItem>
              {serviceTiers.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
    </div>
  );
}
