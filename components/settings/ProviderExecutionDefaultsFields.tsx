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
import { useId } from 'react';
import {
  ANTIGRAVITY_REASONING_EFFORTS,
  formatAntigravityModelLabel,
} from '../../packages/shared/src/antigravityUsage';
import {
  DEFAULT_GOOGLE_IMAGE_MODEL,
  describeGoogleImageModelCapabilities,
  GOOGLE_IMAGE_MODEL_OPTIONS,
  GOOGLE_NANO_BANANA_3_MODEL,
  resolveGoogleImageModel,
} from '../../packages/shared/src/googleImageContract';
import { DIRECT_GIF_IMAGE_MODELS } from '../../packages/shared/src/openaiImageContract';
import {
  CODEX_HTTP_CHAT_MODEL,
  CODEX_HTTP_IMAGE_DISPLAY_NAME,
  CODEX_HTTP_IMAGE_MODELS,
  CODEX_HTTP_MODEL,
  CODEX_HTTP_REASONING,
  isCodexHttpImageModel,
} from '../../packages/shared/src/codexExecutionContract';

function ChatGptExecutionDefaults({
  value,
  onChange,
}: {
  value: ProviderDefaultSettings;
  onChange: (patch: Partial<ProviderDefaultSettings>) => void;
}) {
  const aliasNoteId = useId();
  const incompatible =
    (value.model && value.model !== CODEX_HTTP_CHAT_MODEL) ||
    (value.reasoningEffort && value.reasoningEffort !== CODEX_HTTP_REASONING) ||
    value.serviceTier;
  return (
    <div className="md:col-span-2 space-y-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] p-4">
      <p className="text-xs text-[color:var(--wb-ink)]">
        ChatGPT HTTP · {CODEX_HTTP_MODEL.displayName}
      </p>
      <p className="text-xs text-[color:var(--wb-muted)]">Medium quality · Managed execution</p>
      <Field className="flex min-w-0 flex-col gap-2">
        <FieldLabel
          aria-label="ChatGPT default image model"
          className="text-xs text-[color:var(--wb-dim)]"
        >
          Image model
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
              label: 'Studio default (' + ' ' + String(CODEX_HTTP_IMAGE_DISPLAY_NAME) + ' ' + ')',
            },
            ...[
              CODEX_HTTP_IMAGE_MODELS.map((model) => ({
                value: String(model.id),
                label:
                  String(model.displayName) +
                  ' ' +
                  String(model.id.startsWith('gpt-image-2.6-') ? ' (requested alias)' : ''),
              })),
            ]
              .flat()
              .filter((item) => item != null && typeof item === 'object'),
          ]}
        >
          <SelectTrigger
            aria-label="ChatGPT default image model"
            aria-describedby={aliasNoteId}
            className=""
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('')}>
              Studio default ({CODEX_HTTP_IMAGE_DISPLAY_NAME})
            </SelectItem>
            {CODEX_HTTP_IMAGE_MODELS.map((model) => (
              <SelectItem key={model.id} value={String(model.id)}>
                {model.displayName}
                {model.id.startsWith('gpt-image-2.6-') ? ' (requested alias)' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <p id={aliasNoteId} className="text-xs text-[color:var(--wb-muted)]">
        The 2.6 names request aliases. ChatGPT may report a generic image model instead.
      </p>
      {incompatible ? (
        <p role="status" className="text-xs text-[color:var(--wb-warning)] ">
          The saved execution defaults do not match HTTP. Apply the current HTTP settings before
          generating.
        </p>
      ) : null}
      <Button
        variant="ghost"
        type="button"
        onClick={() =>
          onChange({
            model: CODEX_HTTP_CHAT_MODEL,
            reasoningEffort: CODEX_HTTP_REASONING,
            serviceTier: null,
          })
        }
        className="rounded bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] px-3 py-2 text-xs text-[color:var(--wb-ink)]"
      >
        Apply HTTP execution settings
      </Button>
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
  const capabilities = describeGoogleImageModelCapabilities(effectiveModel);
  const defaultOption = GOOGLE_IMAGE_MODEL_OPTIONS.find(
    (option) => option.id === (providerDefaultModel || DEFAULT_GOOGLE_IMAGE_MODEL),
  );
  const isNb3 = effectiveModel === GOOGLE_NANO_BANANA_3_MODEL;
  const capabilityLine = [
    `${capabilities.sizes[0]}–${capabilities.sizes.at(-1)}`,
    `${capabilities.maxReferenceImages} refs`,
    capabilities.supportsTransparentBackground ? 'Transparent PNG' : null,
    capabilities.supportsHardMask ? 'Hard masks' : null,
    capabilities.supportsUpscale ? 'Upscale' : null,
    capabilities.supportsSvgLayering ? 'Layered SVG' : null,
    capabilities.supportsExtendedRatios ? 'Extended ratios' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="md:col-span-2 grid gap-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] p-4 md:grid-cols-2">
      <div className="md:col-span-2">
        <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
          Google Nano Banana defaults
        </div>
        <p className="mt-1 text-[length:var(--wbp-label)] leading-relaxed text-[color:var(--wb-dim)]">
          {capabilityLine}
        </p>
      </div>
      <Field className="flex min-w-0 flex-col gap-2">
        <FieldLabel
          aria-label="Provider default model"
          className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
        >
          Model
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
              label: `Provider default (${defaultOption?.displayName ?? DEFAULT_GOOGLE_IMAGE_MODEL})`,
            },
            ...GOOGLE_IMAGE_MODEL_OPTIONS.map((option) => ({
              value: option.id,
              label: `${option.displayName} (${option.id})`,
            })),
          ]}
        >
          <SelectTrigger aria-label="Provider default model" className="min-w-0 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="">
              Provider default ({defaultOption?.displayName ?? DEFAULT_GOOGLE_IMAGE_MODEL})
            </SelectItem>
            {GOOGLE_IMAGE_MODEL_OPTIONS.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.displayName} ({option.id})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {isNb3 ? (
        <Field className="flex min-w-0 flex-col gap-2">
          <FieldLabel
            aria-label="Nano Banana 3 default thinking level"
            className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
          >
            Thinking level (NB 3)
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
              { value: '', label: 'Provider default' },
              { value: 'minimal', label: 'Minimal' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
            ]}
          >
            <SelectTrigger
              aria-label="Nano Banana 3 default thinking level"
              className="min-w-0 w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">Provider default</SelectItem>
              <SelectItem value="minimal">Minimal</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="high">High</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      ) : (
        <div className="flex items-end pb-2 text-xs text-[color:var(--wb-muted)]">
          Select Nano Banana 3 for 8K, hard masks, upscaling, layered SVG, and thinking level.
        </div>
      )}
    </div>
  );
}

function ProviderModelField({
  value,
  onChange,
  availableModels,
  availableModelOptions,
  providerDefaultModel,
  isAgentCli,
}: {
  value: ProviderDefaultSettings;
  onChange: (patch: Partial<ProviderDefaultSettings>) => void;
  availableModels?: string[];
  availableModelOptions?: Array<{ id: string; label: string }>;
  providerDefaultModel?: string | null;
  isAgentCli: boolean;
}) {
  const suggestionsId = useId();
  const isOpenAI = value.providerId === 'openai';
  const modelOptions = availableModels ?? [];
  const labelById = new Map(
    (availableModelOptions ?? []).map((option) => [option.id, option.label]),
  );
  const labelFor = (modelId: string) =>
    labelById.get(modelId) ??
    (value.providerId === 'antigravity' ? formatAntigravityModelLabel(modelId) : modelId);
  const storedModel = value.model?.trim() || '';
  const unavailableModel = storedModel && !modelOptions.includes(storedModel);
  const hasModels = !isOpenAI && modelOptions.length > 0;
  const defaultSource = isAgentCli ? 'CLI' : 'Provider';
  const defaultLabel = providerDefaultModel
    ? `${defaultSource} default (${labelFor(providerDefaultModel)})`
    : `${defaultSource} default`;
  return (
    <Field className="flex min-w-0 flex-col gap-2">
      <FieldLabel
        aria-label="Provider default model"
        className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
      >
        Model
      </FieldLabel>
      {hasModels ? (
        <Select<string>
          modal={false}
          value={String(value.model ?? '')}
          onValueChange={(nextValue: string | null) =>
            onChange({ model: (nextValue ?? '').trim() || null })
          }
          items={[
            { value: String(''), label: String(defaultLabel) },
            ...[
              unavailableModel
                ? { value: String(storedModel), label: String(storedModel) + ' ' + '(unavailable)' }
                : null,
            ]
              .flat()
              .filter((item) => item != null && typeof item === 'object'),
            ...[modelOptions.map((model) => ({ value: String(model), label: labelFor(model) }))]
              .flat()
              .filter((item) => item != null && typeof item === 'object'),
          ]}
        >
          <SelectTrigger aria-label="Provider default model" className=" min-w-0 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('')}>{defaultLabel}</SelectItem>
            {unavailableModel ? (
              <SelectItem value={String(storedModel)}>{storedModel} (unavailable)</SelectItem>
            ) : null}
            {modelOptions.map((model) => (
              <SelectItem key={model} value={String(model)}>
                {labelFor(model)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <>
          <Input
            value={value.model ?? ''}
            onChange={(event) => onChange({ model: event.target.value.trim() || null })}
            placeholder={isOpenAI ? defaultLabel : 'Provider default'}
            list={isOpenAI ? suggestionsId : undefined}
            aria-label="Provider default model"
            className=" min-w-0 w-full font-mono"
          />
          {isOpenAI ? (
            <datalist id={suggestionsId}>
              {DIRECT_GIF_IMAGE_MODELS.map((model) => (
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
          {storedModel} is not in the current provider model list. Choose the provider default or a
          listed model.
        </p>
      ) : null}
    </Field>
  );
}

export function ProviderExecutionDefaultsFields({
  value,
  onChange,
  availableModels,
  availableModelOptions,
  providerDefaultModel,
}: {
  value: ProviderDefaultSettings;
  onChange: (patch: Partial<ProviderDefaultSettings>) => void;
  availableModels?: string[];
  availableModelOptions?: Array<{ id: string; label: string }>;
  providerDefaultModel?: string | null;
}) {
  if (value.providerId === 'chatgpt')
    return <ChatGptExecutionDefaults value={value} onChange={onChange} />;
  if (value.providerId === 'google')
    return (
      <GoogleExecutionDefaults
        value={value}
        onChange={onChange}
        providerDefaultModel={providerDefaultModel}
      />
    );

  const isAntigravity = value.providerId === 'antigravity';
  const isAgentCli = value.providerId === 'grok' || isAntigravity;
  const effortOptions = isAntigravity
    ? ANTIGRAVITY_REASONING_EFFORTS.map((effort) => ({
        value: effort,
        label: effort === 'xhigh' ? 'XHigh' : effort.charAt(0).toUpperCase() + effort.slice(1),
      }))
    : [
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
      ];

  return (
    <div className="md:col-span-2 grid gap-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] p-4 md:grid-cols-3">
      <div className="md:col-span-3">
        <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
          Execution defaults
        </div>
        <p className="mt-1 text-[length:var(--wbp-label)] leading-relaxed text-[color:var(--wb-dim)]">
          Used unless a generation overrides them. Leave blank to use provider defaults.
        </p>
      </div>
      <ProviderModelField
        value={value}
        onChange={onChange}
        availableModels={availableModels}
        availableModelOptions={availableModelOptions}
        providerDefaultModel={providerDefaultModel}
        isAgentCli={isAgentCli}
      />
      <Field className="flex min-w-0 flex-col gap-2">
        <FieldLabel
          aria-label="Provider default reasoning effort"
          className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
        >
          Reasoning
        </FieldLabel>
        {isAgentCli ? (
          <Select<string>
            modal={false}
            value={String(value.reasoningEffort ?? '')}
            onValueChange={(nextValue: string | null) =>
              onChange({ reasoningEffort: (nextValue ?? '').trim() || null })
            }
            items={[{ value: String(''), label: 'Provider default' }, ...effortOptions]}
          >
            <SelectTrigger
              aria-label="Provider default reasoning effort"
              className=" min-w-0 w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String('')}>Provider default</SelectItem>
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
            placeholder="Provider default"
            aria-label="Provider default reasoning effort"
            className=" min-w-0 w-full font-mono"
          />
        )}
      </Field>
      {isAgentCli ? null : (
        <Field className="flex min-w-0 flex-col gap-2">
          <FieldLabel
            aria-label="Provider default service tier"
            className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]"
          >
            Service Tier
          </FieldLabel>
          <Select<string>
            modal={false}
            value={String(value.serviceTier ?? '')}
            onValueChange={(nextValue: string | null) =>
              onChange({
                serviceTier: nextValue === 'fast' || nextValue === 'flex' ? nextValue : null,
              })
            }
            items={[
              { value: String(''), label: 'Provider default' },
              { value: String('fast'), label: 'Fast' },
              { value: String('flex'), label: 'Flex' },
            ]}
          >
            <SelectTrigger aria-label="Provider default service tier" className=" min-w-0 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String('')}>Provider default</SelectItem>
              <SelectItem value={String('fast')}>Fast</SelectItem>
              <SelectItem value={String('flex')}>Flex</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
    </div>
  );
}
