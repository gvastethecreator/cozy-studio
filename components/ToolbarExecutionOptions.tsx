import React from 'react';
import {
  IconCheck as Check,
  IconDeviceDesktopFilled as Monitor,
  IconX as Xmark,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Toggle } from '@/components/ui/toggle';
import { CozyLoader as Loader2 } from './CozyMascot';
import { OutputBackgroundControl } from './create/OutputBackgroundControl';
import type { ImageGenerationConfig } from '../types';
import {
  formatCodexModelLabel,
  formatCodexSpeedLabel,
  getCodexSpeedOptions,
} from '../lib/codexExecution';
import { useT } from '../lib/i18n';
import type { CodexModel, CodexServiceTier } from '../packages/shared/src';
import {
  ANTIGRAVITY_REASONING_EFFORTS,
  formatAntigravityModelLabel,
} from '../packages/shared/src/antigravityUsage';
import type { GoogleImageSize } from '../packages/shared/src/googleImageContract';
import type { ToolbarModel } from './Toolbar';

function ToolbarGoogleModelOptions({ model }: { model: ToolbarModel }) {
  const {
    googleImageModels,
    selectedGoogleImageModel,
    handleSelectGoogleImageModel,
    generationConfig,
    updateConfig,
  } = model;
  void selectedGoogleImageModel;

  return (
    <div className="create-execution-body">
      <section aria-labelledby="google-image-model-label">
        <h4 id="google-image-model-label">Image model</h4>
        <div className="create-execution-options">
          <Toggle
            variant="default"
            pressed={!generationConfig.googleImageModel}
            onClick={() => updateConfig('googleImageModel', undefined)}
            className="create-execution-choice"
          >
            <span className="create-execution-copy">
              <strong>Account default</strong>
            </span>
            {!generationConfig.googleImageModel && (
              <Check width={14} height={14} aria-hidden="true" />
            )}
          </Toggle>
          {googleImageModels.map((imageModel) => {
            const isSelected = imageModel.id === generationConfig.googleImageModel;
            return (
              <Toggle
                variant="default"
                key={imageModel.id}
                data-google-image-model={imageModel.id}
                pressed={isSelected}
                aria-label={imageModel.displayName}
                onClick={() => handleSelectGoogleImageModel(imageModel)}
                className="create-execution-choice"
              >
                <span className="create-execution-copy">
                  <strong>{imageModel.displayName}</strong>
                </span>
                {isSelected && <Check width={14} height={14} aria-hidden="true" />}
              </Toggle>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function ToolbarAntigravityModelOptions({ model }: { model: ToolbarModel }) {
  const { t } = useT();
  const {
    antigravityModels,
    antigravityDefaultModel,
    generationConfig,
    handleSelectAntigravityModel,
  } = model;
  const selectedModelId = generationConfig.antigravityModel?.trim() || '';
  const defaultLabel = antigravityDefaultModel
    ? `CLI default (${formatAntigravityModelLabel(
        antigravityDefaultModel,
        antigravityModels.find((entry) => entry.id === antigravityDefaultModel)?.label,
      )})`
    : 'CLI default';

  return (
    <div className="create-execution-body">
      <section aria-labelledby="antigravity-model-label">
        <h4 id="antigravity-model-label">{t('composer.antigravity.modelLabel')}</h4>
        <div className="create-execution-model-list">
          <Toggle
            variant="default"
            pressed={!selectedModelId}
            onClick={() => handleSelectAntigravityModel(undefined)}
            className="create-execution-choice"
          >
            <span className="create-execution-copy">
              <strong>{defaultLabel}</strong>
            </span>
            {!selectedModelId && <Check width={14} height={14} aria-hidden="true" />}
          </Toggle>
          {antigravityModels.map((entry) => {
            const isSelected = entry.id === selectedModelId;
            const isRecommended = entry.id === antigravityDefaultModel;
            return (
              <Toggle
                variant="default"
                key={entry.id}
                data-antigravity-model={entry.id}
                pressed={isSelected}
                aria-label={entry.label}
                onClick={() => handleSelectAntigravityModel(entry.id)}
                className="create-execution-choice"
              >
                <span className="create-execution-copy">
                  <strong>{entry.label}</strong>
                </span>
                {isRecommended ? (
                  <span className="create-execution-badge">
                    {t('composer.antigravity.recommended')}
                  </span>
                ) : null}
                {isSelected && <Check width={14} height={14} aria-hidden="true" />}
              </Toggle>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default function ToolbarExecutionOptions({ model }: { model: ToolbarModel }) {
  const {
    activeProviderId,
    selectedCodexTransport,
    isLoadingCodexModelCatalog,
    executionSourceMessage,
    setIsExecutionOpen,
  } = model;
  const body =
    activeProviderId === 'google' ? (
      <ToolbarGoogleModelOptions model={model} />
    ) : activeProviderId === 'antigravity' ? (
      <ToolbarAntigravityModelOptions model={model} />
    ) : selectedCodexTransport === 'subscription_http' ? (
      <div className="create-execution-body">
        <ToolbarImageModels model={model} />
      </div>
    ) : (
      <div className="create-execution-body">
        <ToolbarCodexModels model={model} />
      </div>
    );
  return (
    <>
      <header className="create-execution-header">
        <div>
          <h3>Model</h3>
        </div>
        {activeProviderId === 'codex' && isLoadingCodexModelCatalog && (
          <Loader2 size={14} className="animate-spin" />
        )}
        <Button
          variant="secondary"
          size="icon"
          type="button"
          aria-label="Close generation settings"
          onClick={() => setIsExecutionOpen(false)}
          className=""
        >
          <Xmark width={14} height={14} />
        </Button>
      </header>
      {body}
      {executionSourceMessage && (
        <div className="create-execution-warning">{executionSourceMessage}</div>
      )}
    </>
  );
}

function ToolbarCodexModels({ model }: { model: ToolbarModel }) {
  const { selectedExecutionModel, codexModels, handleSelectExecutionModel } = model;
  return (
    <section aria-labelledby="codex-execution-model-label">
      <h4 id="codex-execution-model-label">Codex model</h4>
      <div className="create-execution-model-list">
        {codexModels.map((entry) => (
          <ToolbarTextModelOption
            key={entry.id}
            model={entry}
            isSelected={entry.id === selectedExecutionModel?.id}
            onSelect={handleSelectExecutionModel}
          />
        ))}
      </div>
    </section>
  );
}

function ToolbarImageModels({ model }: { model: ToolbarModel }) {
  const { executionImageModels, handleSelectExecutionImageModel, generationConfig, updateConfig } =
    model;
  return (
    <section aria-labelledby="codex-image-model-label">
      <h4 id="codex-image-model-label">Image model</h4>
      <div className="create-execution-options">
        <Toggle
          variant="default"
          pressed={!generationConfig.codexImageModel}
          onClick={() => updateConfig('codexImageModel', undefined)}
          className="create-execution-choice"
        >
          <span className="create-execution-copy">
            <strong>Account default</strong>
          </span>
          {!generationConfig.codexImageModel && <Check width={14} height={14} aria-hidden="true" />}
        </Toggle>
        {executionImageModels.map((imageModel) => {
          const isSelected = imageModel.id === generationConfig.codexImageModel;
          return (
            <Toggle
              variant="default"
              key={imageModel.id}
              data-codex-image-model={imageModel.id}
              pressed={isSelected}
              aria-label={imageModel.displayName}
              onClick={() => handleSelectExecutionImageModel(imageModel)}
              className="create-execution-choice"
            >
              <span className="create-execution-copy">
                <strong>{imageModel.displayName}</strong>
              </span>
              {imageModel.lifecycle === 'previous' && (
                <span className="create-execution-badge">Previous</span>
              )}
              {isSelected && <Check width={14} height={14} aria-hidden="true" />}
            </Toggle>
          );
        })}
      </div>
    </section>
  );
}

const ToolbarTextModelOption = React.memo(function ToolbarTextModelOption({
  model,
  isSelected,
  onSelect,
}: {
  model: CodexModel;
  isSelected: boolean;
  onSelect: (model: CodexModel) => void;
}) {
  const modelLabel = formatCodexModelLabel(model.id, model.displayName);
  return (
    <Toggle
      variant="default"
      data-codex-model={model.id}
      pressed={isSelected}
      aria-label={modelLabel}
      data-tooltip={model.description || modelLabel}
      onClick={() => onSelect(model)}
      className="create-execution-choice"
    >
      <span className="create-execution-copy">
        <strong>{model.displayName || modelLabel}</strong>
      </span>
      {model.isDefault && <span className="create-execution-badge">Default</span>}
      {getCodexSpeedOptions(model).includes('fast') && (
        <span className="create-execution-badge">Fast</span>
      )}
      {isSelected && <Check width={14} height={14} aria-hidden="true" />}
    </Toggle>
  );
});

const NANO_BANANA_3_PROMPT_TEMPLATES = [
  [
    'Decompose layers',
    'Decompose the input image into 3–6 registered full-canvas layers, with the inpainted background first and the remaining foreground objects on separate transparent PNGs.',
  ],
  [
    'Isolate objects',
    'Isolate the requested objects from the input on separate transparent RGBA PNGs, keeping the original shapes and colors.',
  ],
  ['Depth map', 'Generate a pixel-aligned monocular metric depth map for the input image.'],
  ['Normal map', 'Generate a pixel-aligned RGB surface normal map for the input image.'],
  [
    'Segmentation map',
    'Generate a pixel-aligned color-coded segmentation map for the input image.',
  ],
] as const;

export function ToolbarNanoBananaAdvanced({
  options,
  operation,
  localPrompt,
  setLocalPrompt,
  updateGoogleOptions,
}: {
  options: NonNullable<ImageGenerationConfig['googleImageOptions']>;
  operation: 'prompt' | 'upscale' | 'svg_layering';
  localPrompt: string;
  setLocalPrompt: (prompt: string) => void;
  updateGoogleOptions: (next: ImageGenerationConfig['googleImageOptions']) => void;
}) {
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <Input
          aria-label="Continue previous interaction"
          value={options.previousInteractionId ?? ''}
          maxLength={512}
          placeholder="Google interaction ID"
          className="min-w-0 flex-1 font-mono text-xs"
          onChange={(event) =>
            updateGoogleOptions({
              ...options,
              previousInteractionId: event.target.value || undefined,
            })
          }
        />
        {options.previousInteractionId ? (
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="Clear previous interaction ID"
            onClick={() =>
              updateGoogleOptions({
                ...options,
                previousInteractionId: undefined,
              })
            }
            className="size-8 shrink-0"
          >
            <Xmark width={14} height={14} aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {operation === 'prompt' && (
        <div className="flex flex-wrap gap-1">
          {NANO_BANANA_3_PROMPT_TEMPLATES.map(([label, prompt]) => (
            <Button
              key={label}
              variant="secondary"
              type="button"
              size="xs"
              onClick={() => {
                const current = localPrompt.trim();
                setLocalPrompt(current ? `${current}\n\n${prompt}` : prompt);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ToolbarActiveGoogleChips({
  options,
  updateGoogleOptions,
}: {
  options: NonNullable<ImageGenerationConfig['googleImageOptions']>;
  updateGoogleOptions: (next: ImageGenerationConfig['googleImageOptions']) => void;
}) {
  const { t } = useT();
  const chips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (options.operation === 'upscale') {
    chips.push({
      key: 'upscale',
      label: t('composer.google.upscaleChip'),
      clear: () => updateGoogleOptions({ ...options, operation: undefined }),
    });
  } else if (options.operation === 'svg_layering') {
    chips.push({
      key: 'svg_layering',
      label: t('composer.google.svgChip'),
      clear: () => updateGoogleOptions({ ...options, operation: undefined }),
    });
  }
  if (options.previousInteractionId?.trim()) {
    const shortId = options.previousInteractionId.trim();
    const previewId = shortId.length > 14 ? `${shortId.slice(0, 12)}…` : shortId;
    chips.push({
      key: 'chain',
      label: `${t('composer.google.chainChip')} (${previewId})`,
      clear: () => updateGoogleOptions({ ...options, previousInteractionId: undefined }),
    });
  }
  if (options.thinkingLevel && options.operation !== 'upscale') {
    chips.push({
      key: 'thinking',
      label: t('composer.google.thinkingChip', { level: options.thinkingLevel }),
      clear: () => updateGoogleOptions({ ...options, thinkingLevel: undefined }),
    });
  }
  if (chips.length === 0) return null;
  return (
    <div
      role="group"
      aria-label="Active Nano Banana 3 options"
      className="flex flex-wrap items-center gap-1.5 px-2 pt-1.5"
    >
      {chips.map((chip) => (
        <span
          key={chip.key}
          data-google-active-chip={chip.key}
          className="inline-flex items-center gap-1 rounded-[var(--wb-radius)] border border-accent-500/30 bg-accent-500/10 px-2 py-0.5 text-[11px] font-medium text-[color:var(--wb-ink)]"
        >
          <span>{chip.label}</span>
          <button
            type="button"
            onClick={chip.clear}
            aria-label={t('composer.google.clearMode', { mode: chip.label })}
            className="inline-flex min-h-5 min-w-5 items-center justify-center rounded text-[color:var(--wb-muted)] transition-colors hover:bg-white/10 hover:text-[color:var(--wb-ink)] focus-visible:outline-2 focus-visible:outline-offset-1"
          >
            <Xmark width={11} height={11} aria-hidden="true" />
          </button>
        </span>
      ))}
    </div>
  );
}

export function ToolbarMobileSheet({
  open,
  isContextOnly,
  onClose,
  onClosed,
  children,
}: {
  open: boolean;
  isContextOnly: boolean;
  onClose: () => void;
  onClosed: () => void;
  children: React.ReactNode;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen) onClosed();
      }}
      side="bottom"
    >
      <SheetContent
        showCloseButton={false}
        showHandle={false}
        finalFocus={
          isContextOnly
            ? '[aria-label="Open frame context controls"]'
            : '[aria-label="Open generation controls"]'
        }
        aria-label={isContextOnly ? 'Frame context' : 'Generation'}
        className="max-h-[min(62dvh,28rem)] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-[color:var(--wb-line)] pb-2">
          <div className="text-sm text-muted-foreground">
            {isContextOnly ? 'Frame context' : 'Generation'}
          </div>
          <Button
            variant="secondary"
            size="icon"
            type="button"
            onClick={onClose}
            aria-label="Close generation controls"
          >
            <Xmark width={14} height={14} />
          </Button>
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}

export function ToolbarSizeField({
  model,
  variant = 'rail',
}: {
  model: ToolbarModel;
  variant?: 'rail' | 'dock';
}) {
  if (variant === 'dock') {
    const {
      sizeButtonRef,
      isSizeOpen,
      setIsSizeOpen,
      setIsExecutionOpen,
      selectedExecutionImageSize,
      generationConfig,
      currentSizes,
      handleSelectExecutionImageSize,
      btnClass,
    } = model;
    return (
      <Select<string>
        modal={false}
        value={selectedExecutionImageSize?.tier ?? generationConfig.imageSize ?? '1K'}
        open={isSizeOpen}
        onOpenChange={(open) => {
          setIsSizeOpen(open);
          if (open) setIsExecutionOpen(false);
        }}
        items={currentSizes.map((option) => ({
          value: option.tier,
          label: `${option.tier}: ${option.width}×${option.height}`,
        }))}
        onValueChange={(value: string | null) => {
          const option = currentSizes.find((candidate) => candidate.tier === value);
          if (option) handleSelectExecutionImageSize(option.tier);
        }}
      >
        <SelectTrigger
          ref={sizeButtonRef}
          aria-label={`Image size: ${generationConfig.imageSize || '1K'}`}
          className={`${btnClass} min-w-0`}
        >
          <Monitor width={14} height={14} />
          <span>{generationConfig.imageSize || '1K'}</span>
        </SelectTrigger>
        <SelectContent side="top" align="start">
          {currentSizes.map((option) => (
            <SelectItem key={option.tier} value={option.tier}>
              <strong>{option.tier}</strong>
              <small className="block text-muted-foreground">
                {option.width}×{option.height}
              </small>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  const {
    sizeButtonRef,
    isSizeOpen,
    selectedExecutionImageSize,
    generationConfig,
    setIsSizeOpen,
    setIsAspectRatioOpen,
    setIsExecutionOpen,
    setIsBatchOpen,
    executionImageSizeOptions,
    handleSelectExecutionImageSize,
  } = model;
  return (
    <div className="create-field">
      <span className="create-field-label" id="create-size-label">
        Size
      </span>
      <Select<string>
        modal={false}
        value={selectedExecutionImageSize?.tier ?? generationConfig.imageSize ?? '1K'}
        open={isSizeOpen}
        onOpenChange={(open) => {
          setIsSizeOpen(open);
          if (open) {
            setIsAspectRatioOpen(false);
            setIsExecutionOpen(false);
            setIsBatchOpen(false);
          }
        }}
        items={executionImageSizeOptions.map((option) => ({
          value: option.tier,
          label: `${option.tier}: ${option.width}×${option.height}`,
        }))}
        onValueChange={(value: string | null) => {
          const option = executionImageSizeOptions.find((candidate) => candidate.tier === value);
          if (option) handleSelectExecutionImageSize(option.tier);
        }}
      >
        <SelectTrigger
          ref={sizeButtonRef}
          className="create-select-field min-w-0"
          aria-label={`Image size: ${selectedExecutionImageSize?.tier ?? generationConfig.imageSize ?? '1K'}`}
        >
          <span className="create-select-value">
            <strong>{selectedExecutionImageSize?.tier ?? '1K'}</strong>
            <small>
              {selectedExecutionImageSize
                ? `${selectedExecutionImageSize.width}×${selectedExecutionImageSize.height}`
                : 'Default'}
            </small>
          </span>
        </SelectTrigger>
        <SelectContent align="start" className="min-w-56" aria-label="Image size">
          {executionImageSizeOptions.map((option) => (
            <SelectItem
              key={option.tier}
              value={option.tier}
              aria-label={`${option.tier}: ${option.width}×${option.height}`}
            >
              <span className="create-select-value">
                <strong>{option.tier}</strong>
                <small>
                  {option.width}×{option.height}
                  {option.experimental ? ' · experimental' : ''}
                </small>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const NANO_BANANA_3_OPERATIONS = [
  { value: 'prompt', label: 'Generate / edit' },
  { value: 'upscale', label: 'Upscale sources' },
  { value: 'svg_layering', label: 'Layered SVG' },
] as const;

const NANO_BANANA_3_THINKING = [
  { value: 'default', label: 'Provider default' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
] as const;

function TuningSelectField({
  label,
  ariaLabel,
  value,
  options,
  onValueChange,
  itemDataAttr,
}: {
  label: string;
  ariaLabel: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onValueChange: (value: string) => void;
  itemDataAttr?: (value: string) => Record<string, string>;
}) {
  return (
    <div className="create-field flex min-w-0 flex-col gap-1.5">
      <span className="create-field-label text-[13px] font-medium text-[color:var(--wb-muted)]">
        {label}
      </span>
      <Select<string>
        modal={false}
        value={value}
        onValueChange={(next: string | null) => {
          if (next) onValueChange(next);
        }}
        items={options.map((item) => ({ value: item.value, label: item.label }))}
      >
        <SelectTrigger className="w-full min-w-0" aria-label={ariaLabel}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start">
          {options.map((item) => (
            <SelectItem key={item.value} value={item.value} {...itemDataAttr?.(item.value)}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function ToolbarTuningOptions({ model }: { model: ToolbarModel }) {
  const {
    activeProviderId,
    activeRecipe,
    tuningControls,
    selectedCodexTransport,
    selectedGoogleImageModel,
    googleImageSizes,
    selectedGoogleImageSize,
    handleSelectGoogleImageSize,
    generationConfig,
    updateConfig,
    executionReasoningOptions,
    executionSpeedOptions,
    handleSelectExecutionSpeed,
    handleSelectAntigravityEffort,
    outputMimeType,
    selectOutputMimeType,
    setIsTuningOpen,
  } = model;
  const googleOptions = generationConfig.googleImageOptions ?? {};
  const googleOperation = googleOptions.operation ?? 'prompt';
  const currentGoogleSize = selectedGoogleImageSize ?? googleImageSizes[0] ?? '1K';
  const show = (control: (typeof tuningControls)[number]) => tuningControls.includes(control);

  return (
    <>
      <header className="create-execution-header">
        <div>
          <h3>Options</h3>
        </div>
        <Button
          variant="secondary"
          size="icon"
          type="button"
          aria-label="Close provider options"
          onClick={() => setIsTuningOpen(false)}
        >
          <Xmark width={14} height={14} />
        </Button>
      </header>
      <div className="create-execution-body">
        {show('background') ? (
          <OutputBackgroundControl
            config={{ ...generationConfig, recipeId: activeRecipe }}
            providerId={activeProviderId}
            googleImageModel={selectedGoogleImageModel?.id}
            transport={selectedCodexTransport}
            onChange={(value) => updateConfig('outputBackground', value)}
          />
        ) : null}

        {activeProviderId === 'google' && show('size') ? (
          <TuningSelectField
            label="Size"
            ariaLabel={`Google image size: ${currentGoogleSize}`}
            value={currentGoogleSize}
            options={googleImageSizes.map((size) => ({ value: size, label: size }))}
            onValueChange={(value) => handleSelectGoogleImageSize(value as GoogleImageSize)}
            itemDataAttr={(size) => ({ 'data-google-image-size': size })}
          />
        ) : null}

        {activeProviderId === 'google' && show('operation') ? (
          <TuningSelectField
            label="Operation"
            ariaLabel="Nano Banana 3 operation"
            value={googleOperation}
            options={NANO_BANANA_3_OPERATIONS}
            onValueChange={(value) => {
              const next = value as 'prompt' | 'upscale' | 'svg_layering';
              updateConfig('googleImageOptions', {
                ...googleOptions,
                operation: next === 'prompt' ? undefined : next,
                ...(next === 'svg_layering' ? { previousInteractionId: undefined } : {}),
              });
              if (
                next === 'upscale' &&
                (selectedGoogleImageSize === '1K' || !selectedGoogleImageSize)
              ) {
                updateConfig('imageSize', '2K');
              }
            }}
          />
        ) : null}

        {activeProviderId === 'google' && show('thinking') ? (
          <TuningSelectField
            label="Thinking level"
            ariaLabel="Thinking level"
            value={googleOptions.thinkingLevel ?? 'default'}
            options={NANO_BANANA_3_THINKING}
            onValueChange={(value) => {
              const next = value as 'default' | 'minimal' | 'medium' | 'high';
              updateConfig('googleImageOptions', {
                ...googleOptions,
                thinkingLevel: next === 'default' ? undefined : next,
              });
            }}
          />
        ) : null}

        {activeProviderId === 'google' && show('interaction') ? (
          <div className="create-field flex min-w-0 flex-col gap-1.5">
            <span className="create-field-label text-[13px] font-medium text-[color:var(--wb-muted)]">
              Interaction & templates
            </span>
            <ToolbarNanoBananaAdvanced
              options={googleOptions}
              operation={googleOperation}
              localPrompt={model.localPrompt}
              setLocalPrompt={model.setLocalPrompt}
              updateGoogleOptions={(next) => updateConfig('googleImageOptions', next)}
            />
          </div>
        ) : null}

        {activeProviderId === 'codex' && show('reasoning') ? (
          <TuningSelectField
            label="Reasoning"
            ariaLabel="Reasoning"
            value={generationConfig.executionReasoningEffort ?? 'provider_default'}
            options={executionReasoningOptions.map((effort) => ({
              value: effort,
              label:
                effort === 'provider_default'
                  ? 'Auto'
                  : effort.charAt(0).toUpperCase() + effort.slice(1),
            }))}
            onValueChange={(value) => {
              if (value !== 'provider_default') {
                updateConfig(
                  'executionReasoningEffort',
                  value as ImageGenerationConfig['executionReasoningEffort'],
                );
              }
            }}
          />
        ) : null}

        {activeProviderId === 'codex' && show('speed') ? (
          <TuningSelectField
            label="Speed"
            ariaLabel="Speed"
            value={generationConfig.executionSpeed ?? 'standard'}
            options={executionSpeedOptions.map((speed) => ({
              value: speed,
              label: formatCodexSpeedLabel(speed),
            }))}
            onValueChange={(value) => handleSelectExecutionSpeed(value as CodexServiceTier)}
          />
        ) : null}

        {activeProviderId === 'antigravity' && show('reasoning') ? (
          <TuningSelectField
            label="Reasoning effort"
            ariaLabel="Antigravity reasoning effort"
            value={generationConfig.antigravityReasoningEffort?.trim() || 'auto'}
            options={[
              { value: 'auto', label: 'Auto' },
              ...ANTIGRAVITY_REASONING_EFFORTS.map((effort) => ({
                value: effort,
                label:
                  effort === 'xhigh' ? 'XHigh' : effort.charAt(0).toUpperCase() + effort.slice(1),
              })),
            ]}
            onValueChange={(value) =>
              handleSelectAntigravityEffort(
                value === 'auto'
                  ? undefined
                  : (value as ImageGenerationConfig['antigravityReasoningEffort']),
              )
            }
          />
        ) : null}

        {activeProviderId === 'openai' && show('outputFormat') ? (
          <TuningSelectField
            label="Output format"
            ariaLabel="Output format"
            value={String(outputMimeType)}
            options={[
              { value: 'image/png', label: 'Static image' },
              { value: 'image/gif', label: 'Animated GIF' },
            ]}
            onValueChange={(value) =>
              selectOutputMimeType(value as NonNullable<ImageGenerationConfig['outputMimeType']>)
            }
          />
        ) : null}
      </div>
    </>
  );
}
