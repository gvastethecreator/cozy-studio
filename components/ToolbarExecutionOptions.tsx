import { localizedServerText } from '../lib/serverText';
import { Badge } from '@/components/ui/badge';
import React from 'react';
import {
  IconCheck as Check,
  IconLock as Lock,
  IconAlertTriangleFilled as Warning,
  IconDeviceDesktopFilled as Monitor,
  IconX as Xmark,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import { CozyLoader as Loader2 } from './CozyMascot';
import { OutputBackgroundControl } from './create/OutputBackgroundControl';
import type { ImageGenerationConfig } from '../types';
import {
  formatCodexModelLabel,
  formatCodexSpeedLabel,
  getCodexSpeedOptions,
} from '../lib/codexExecution';
import {
  resolveComposerProviderKind,
  resolveProviderImageSize,
} from '../lib/composerProviderProjection';
import { effortLabel, outputFormatLabel } from '../lib/composerOptionLabels';
import { t as translate, useT, type TranslationKey } from '../lib/i18n';
import type { CodexModel, CodexServiceTier } from '../packages/shared/src';
import {
  ANTIGRAVITY_REASONING_EFFORTS,
  formatAntigravityModelLabel,
} from '../packages/shared/src/antigravityUsage';
import type {
  ComfyWorkflowControlSpec,
  ComfyWorkflowChoices,
} from '../packages/shared/src/customProviders';
import type { GoogleImageSize } from '../packages/shared/src/googleImageContract';
import { neonPixelSize } from '../packages/shared/src/providers/neon';
import { getProviderManifest } from '../packages/shared/src/providers/registry';
import { getRecipeOutputFidelity } from '../lib/recipeModules';
import { useCodeExtensions } from '../lib/codeExtensionState';
import { canUseRecipe } from '../lib/recipeIdentity';
import {
  VISUAL_PERCEPTION_QUICK_PRESETS,
  VISUAL_PERCEPTION_RECOMMENDED_EXECUTION,
} from '../packages/shared/src/visualPerceptionContract';
import type { ToolbarModel } from './Toolbar';

function ToolbarGoogleModelOptions({ model }: { model: ToolbarModel }) {
  const { t } = useT();
  const { googleImageModels, handleSelectGoogleImageModel, generationConfig, updateConfig } = model;

  return (
    <div className="create-execution-body min-w-0">
      <section className="min-w-0" aria-label={t('composer.options.imageModel')}>
        <div className="create-execution-options">
          <Toggle
            variant="ghost"
            pressed={!generationConfig.googleImageModel}
            onClick={() => updateConfig('googleImageModel', undefined)}
            className="studio-menu-row create-execution-choice"
          >
            <span className="create-execution-copy">
              <strong>{t('composer.options.accountDefault')}</strong>
            </span>
            {!generationConfig.googleImageModel && (
              <Check width={14} height={14} aria-hidden="true" />
            )}
          </Toggle>
          {googleImageModels.map((imageModel) => {
            const isSelected = imageModel.id === generationConfig.googleImageModel;
            return (
              <Toggle
                variant="ghost"
                key={imageModel.id}
                data-google-image-model={imageModel.id}
                pressed={isSelected}
                aria-label={imageModel.displayName}
                onClick={() => handleSelectGoogleImageModel(imageModel)}
                className="studio-menu-row create-execution-choice"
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
    ? `${t('composer.options.cliDefault')} (${formatAntigravityModelLabel(
        antigravityDefaultModel,
        antigravityModels.find((entry) => entry.id === antigravityDefaultModel)?.label,
      )})`
    : t('composer.options.cliDefault');

  return (
    <div className="create-execution-body min-w-0">
      <section className="min-w-0" aria-label={t('composer.antigravity.modelLabel')}>
        <div className="create-execution-model-list">
          <Toggle
            variant="ghost"
            pressed={!selectedModelId}
            onClick={() => handleSelectAntigravityModel(undefined)}
            className="studio-menu-row create-execution-choice"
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
                variant="ghost"
                key={entry.id}
                data-antigravity-model={entry.id}
                pressed={isSelected}
                aria-label={entry.label}
                onClick={() => handleSelectAntigravityModel(entry.id)}
                className="studio-menu-row create-execution-choice"
              >
                <span className="create-execution-copy">
                  <strong>{entry.label}</strong>
                </span>
                {isRecommended ? <Badge>{t('composer.antigravity.recommended')}</Badge> : null}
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
  const { t } = useT();
  const {
    activeProviderId,
    selectedCodexTransport,
    isLoadingCodexModelCatalog,
    executionSourceMessage,
    setIsExecutionOpen,
  } = model;
  const kind = resolveComposerProviderKind(activeProviderId);
  const body = model.gateway ? (
    <div className="create-execution-body min-w-0">
      <div className="create-execution-options">
        {!model.gatewayModels.length && (
          <p className="create-execution-warning">{t('server.neon.absent')}</p>
        )}
        {model.gatewayModels.map((option) => {
          const size = option.sizes.includes(model.gatewaySize) ? model.gatewaySize : '1K';
          const price = option.usd[size];
          const unsupported = !option.locked && !model.compatibleModels.includes(option);
          return (
            <Toggle
              variant="ghost"
              key={option.id}
              disabled={!!option.locked || unsupported}
              pressed={!option.locked && option.id === model.gateway?.id}
              className="studio-menu-row create-execution-choice disabled:opacity-100! data-disabled:opacity-100!"
              onClick={() => {
                model.updateConfig('neonModel', option.id);
                setIsExecutionOpen(false);
              }}
            >
              <span className="create-execution-copy">
                <strong>{option.label}</strong>
                <small>
                  {option.locked
                    ? localizedServerText(option.locked, t('neon.locked'))
                    : unsupported
                      ? t('neon.incompatible')
                      : option.conservative
                        ? t('neon.unknown')
                        : price === 0
                          ? t('neon.free')
                          : price !== undefined
                            ? t('neon.price', { size, price: String(price) })
                            : option.host
                              ? t('neon.via', { host: option.host })
                              : t('neon.variable')}
                </small>
              </span>
              {option.locked && <Lock width={14} height={14} aria-label={t('neon.locked')} />}
              {!option.locked && model.gateway?.id === option.id && (
                <Check width={14} height={14} aria-hidden="true" />
              )}
            </Toggle>
          );
        })}
      </div>
      <div className="create-execution-warning">
        {model.modelConflict
          ? t('neon.choose', { models: model.compatibleModels.map((m) => m.short).join(', ') })
          : t(model.catalogSource === 'built-in' ? 'neon.fallback' : 'neon.cost')}
      </div>
    </div>
  ) : model.customModels.length > 0 ? (
    <div className="create-execution-body min-w-0">
      <div className="create-execution-options">
        {model.customModels.map((id) => (
          <Toggle
            variant="ghost"
            key={id}
            pressed={id === model.customModel}
            className="studio-menu-row create-execution-choice"
            onClick={() => {
              model.updateConfig('customModel', id);
              setIsExecutionOpen(false);
            }}
          >
            <span className="create-execution-copy">
              <strong>{id}</strong>
            </span>
            {id === model.customModel && <Check width={14} height={14} aria-hidden="true" />}
          </Toggle>
        ))}
      </div>
    </div>
  ) : kind === 'google' ? (
    <ToolbarGoogleModelOptions model={model} />
  ) : kind === 'antigravity' ? (
    <ToolbarAntigravityModelOptions model={model} />
  ) : selectedCodexTransport === 'subscription_http' ? (
    <div className="create-execution-body min-w-0">
      <ToolbarImageModels model={model} />
    </div>
  ) : (
    <div className="create-execution-body min-w-0">
      <ToolbarCodexModels model={model} />
    </div>
  );
  const modelTitle =
    kind === 'antigravity'
      ? 'composer.antigravity.modelLabel'
      : kind === 'codex' && selectedCodexTransport !== 'subscription_http'
        ? 'composer.options.codexModel'
        : 'composer.options.imageModel';
  return (
    <>
      <header className="create-options-header">
        <h3>{t(modelTitle)}</h3>
        {kind === 'codex' && isLoadingCodexModelCatalog && (
          <Loader2 size={14} className="animate-spin" />
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          type="button"
          aria-label={t('composer.options.closeGeneration')}
          data-icon-action=""
          onClick={() => setIsExecutionOpen(false)}
        >
          <Xmark width={13} height={13} />
        </Button>
      </header>
      {body}
      {executionSourceMessage && (
        <div className="create-execution-warning">
          <Warning width={14} height={14} aria-hidden="true" />
          <span>{executionSourceMessage}</span>
        </div>
      )}
    </>
  );
}

function ToolbarCodexModels({ model }: { model: ToolbarModel }) {
  const { t } = useT();
  const { selectedExecutionModel, codexModels, handleSelectExecutionModel } = model;
  return (
    <section className="min-w-0" aria-label={t('composer.options.codexModel')}>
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
  const { t } = useT();
  const { executionImageModels, handleSelectExecutionImageModel, generationConfig, updateConfig } =
    model;
  return (
    <section className="min-w-0" aria-label={t('composer.options.imageModel')}>
      <div className="create-execution-options">
        <Toggle
          variant="ghost"
          pressed={!generationConfig.codexImageModel}
          onClick={() => updateConfig('codexImageModel', undefined)}
          className="studio-menu-row create-execution-choice"
        >
          <span className="create-execution-copy">
            <strong>{t('composer.options.accountDefault')}</strong>
          </span>
          {!generationConfig.codexImageModel && <Check width={14} height={14} aria-hidden="true" />}
        </Toggle>
        {executionImageModels.map((imageModel) => {
          const isSelected = imageModel.id === generationConfig.codexImageModel;
          return (
            <Toggle
              variant="ghost"
              key={imageModel.id}
              data-codex-image-model={imageModel.id}
              pressed={isSelected}
              aria-label={imageModel.displayName}
              onClick={() => handleSelectExecutionImageModel(imageModel)}
              className="studio-menu-row create-execution-choice"
            >
              <span className="create-execution-copy">
                <strong>{imageModel.displayName}</strong>
              </span>
              {imageModel.lifecycle === 'previous' && (
                <Badge>{t('composer.options.previous')}</Badge>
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
  const { t } = useT();
  const modelLabel = formatCodexModelLabel(model.id, model.displayName);
  return (
    <Toggle
      variant="ghost"
      data-codex-model={model.id}
      pressed={isSelected}
      aria-label={modelLabel}
      data-tooltip={model.description || modelLabel}
      onClick={() => onSelect(model)}
      className="studio-menu-row create-execution-choice"
    >
      <span className="create-execution-copy">
        <strong>{model.displayName || modelLabel}</strong>
      </span>
      {model.isDefault && <Badge>{t('settings.providers.defaultPill')}</Badge>}
      {getCodexSpeedOptions(model).includes('fast') && <Badge>{t('composer.options.fast')}</Badge>}
      {isSelected && <Check width={14} height={14} aria-hidden="true" />}
    </Toggle>
  );
});

const NANO_BANANA_3_LAYER_TEMPLATES = [
  [
    'composer.ui.decompose',
    'Decompose the input image into 3–6 registered full-canvas layers, with the inpainted background first and the remaining foreground objects on separate transparent PNGs.',
  ],
  [
    'composer.ui.isolate',
    'Isolate the requested objects from the input on separate transparent RGBA PNGs, keeping the original shapes and colors.',
  ],
] as const;

export function ToolbarNanoBananaAdvanced({
  options,
  operation,
  localPrompt,
  setLocalPrompt,
  updateGoogleOptions,
  onApplyPerceptionPreset,
}: {
  options: NonNullable<ImageGenerationConfig['googleImageOptions']>;
  operation: 'prompt' | 'upscale' | 'svg_layering';
  localPrompt: string;
  setLocalPrompt: (prompt: string) => void;
  updateGoogleOptions: (next: ImageGenerationConfig['googleImageOptions']) => void;
  onApplyPerceptionPreset?: (prompt: string) => void;
}) {
  const { t } = useT();
  const appendPrompt = (template: string) => {
    const current = localPrompt.trim();
    setLocalPrompt(current ? `${current}\n\n${template}` : template);
  };

  return (
    <>
      <div className="create-option-row">
        <span className="create-option-label">{t('composer.options.interaction')}</span>
        <div className="flex min-w-0 items-center gap-1">
          <Input
            size="sm"
            aria-label={translate('composer.ui.continue')}
            value={options.previousInteractionId ?? ''}
            maxLength={512}
            placeholder={t('composer.options.interactionPlaceholder')}
            className="min-w-0 flex-1 font-mono text-xs placeholder:font-sans"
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
              size="icon-xs"
              type="button"
              aria-label={translate('composer.ui.clearPrevious')}
              onClick={() =>
                updateGoogleOptions({
                  ...options,
                  previousInteractionId: undefined,
                })
              }
              className="shrink-0"
            >
              <Xmark width={13} height={13} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>
      {operation === 'prompt' ? (
        <>
          <TemplateChips
            label={t('composer.options.templates')}
            items={NANO_BANANA_3_LAYER_TEMPLATES.map(([label, prompt]) => ({
              key: label,
              label: t(label),
              onClick: () => appendPrompt(prompt),
            }))}
          />
          <PerceptionPresets onApply={onApplyPerceptionPreset ?? appendPrompt} />
        </>
      ) : null}
    </>
  );
}

function PerceptionPresets({ onApply }: { onApply: (prompt: string) => void }) {
  useCodeExtensions();
  const { t } = useT();
  if (!canUseRecipe('visual-perception')) return null;
  return (
    <TemplateChips
      label={t('composer.options.perception')}
      hint={t('composer.options.perceptionHint')}
      items={VISUAL_PERCEPTION_QUICK_PRESETS.map((preset) => ({
        key: preset.id,
        label: t(`composer.preset.${preset.id}` as TranslationKey),
        title: t(`composer.preset.${preset.id}.hint` as TranslationKey),
        onClick: () => onApply(preset.prompt),
      }))}
    />
  );
}

/** Prompt templates as one row of equal chips: a click adds the template to the prompt. */
function TemplateChips({
  label,
  hint,
  items,
}: {
  label: string;
  /** What a click does, as the label's tooltip. */
  hint?: string;
  items: Array<{ key: string; label: string; title?: string; onClick: () => void }>;
}) {
  return (
    <div className="create-option-row create-option-row-stack">
      <span className="create-option-label" data-tooltip={hint}>
        {label}
      </span>
      <div className="flex flex-wrap gap-1">
        {items.map((item) => (
          <Button
            key={item.key}
            variant="outline"
            type="button"
            size="xs"
            data-tooltip={item.title}
            className="font-normal"
            onClick={item.onClick}
          >
            {item.label}
          </Button>
        ))}
      </div>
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
      label: t('composer.google.thinkingChip', { level: effortLabel(options.thinkingLevel) }),
      clear: () => updateGoogleOptions({ ...options, thinkingLevel: undefined }),
    });
  }
  if (chips.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={translate('composer.ui.activeNano')}
      className="flex min-w-0 flex-wrap items-center gap-1.5 px-2 pt-1.5"
    >
      {chips.map((chip) => (
        <span
          key={chip.key}
          data-google-active-chip={chip.key}
          className="inline-flex items-center gap-1 rounded-[var(--wb-radius)] bg-accent-tint px-2 py-0.5 text-2xs font-medium text-[color:var(--wb-ink)]"
        >
          <span>{chip.label}</span>
          <button
            type="button"
            onClick={chip.clear}
            aria-label={t('composer.google.clearMode', { mode: chip.label })}
            className="inline-flex size-6 items-center justify-center rounded text-[color:var(--wb-muted)] transition-colors hover:text-[color:var(--wb-ink)] focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-focus-ring focus-visible:outline-offset-1"
          >
            <Xmark width={11} height={11} aria-hidden="true" />
          </button>
        </span>
      ))}
      {options.operation === 'upscale' && (
        <span className="studio-muted text-xs" role="status">
          {t('composer.google.upscaleInputs')}
        </span>
      )}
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
            ? '[data-generation-controls="frame"]'
            : '[data-generation-controls="generation"]'
        }
        aria-label={
          isContextOnly ? translate('composer.ui.frame') : translate('composer.options.generation')
        }
        className="max-h-[min(62dvh,28rem)] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-border pb-2">
          <div className="text-sm text-muted-foreground">
            {isContextOnly
              ? translate('composer.ui.frame')
              : translate('composer.options.generation')}
          </div>
          <Button
            variant="secondary"
            size="icon"
            type="button"
            onClick={onClose}
            aria-label={translate('composer.ui.closeGeneration')}
            data-icon-action=""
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
  const { t } = useT();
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
          aria-label={translate('composer.ui.sizeValue', {
            size: generationConfig.imageSize || '1K',
          })}
          className={`${btnClass} min-w-0`}
        >
          <Monitor width={14} height={14} />
          <span>{generationConfig.imageSize || '1K'}</span>
        </SelectTrigger>
        <SelectContent align="start">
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
        {translate('composer.options.size')}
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
          aria-label={translate('composer.ui.sizeValue', {
            size: selectedExecutionImageSize?.tier ?? generationConfig.imageSize ?? '1K',
          })}
        >
          <span className="create-select-value">
            <strong>{selectedExecutionImageSize?.tier ?? '1K'}</strong>
            <small>
              {selectedExecutionImageSize
                ? `${selectedExecutionImageSize.width}×${selectedExecutionImageSize.height}`
                : translate('create.workflow.default')}
            </small>
          </span>
        </SelectTrigger>
        <SelectContent
          align="start"
          className="min-w-56"
          aria-label={translate('composer.ui.size')}
        >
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
                  {option.experimental ? ` · ${t('toolbar.exec.experimental')}` : ''}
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
  { value: 'prompt', labelKey: 'composer.options.operation.prompt' },
  { value: 'upscale', labelKey: 'composer.options.operation.upscale' },
  { value: 'svg_layering', labelKey: 'composer.options.operation.svg' },
] as const;

const NANO_BANANA_3_THINKING = [
  { value: 'default', labelKey: 'composer.options.thinking.default' },
  { value: 'minimal', labelKey: 'composer.options.thinking.minimal' },
  { value: 'medium', labelKey: 'composer.options.thinking.medium' },
  { value: 'high', labelKey: 'composer.options.thinking.high' },
] as const;

/**
 * One option: the label on the left and its control on the right, on one line. `stack` puts the
 * label above a full-width control, for a choice set too wide to share the line.
 */
function TuningRow({
  label,
  labelId,
  stack = false,
  children,
}: {
  label: string;
  labelId?: string;
  stack?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={stack ? 'create-option-row create-option-row-stack' : 'create-option-row'}>
      <span id={labelId} className="create-option-label">
        {label}
      </span>
      {children}
    </div>
  );
}

function TuningGroup({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="create-option-group" aria-label={title}>
      {action !== undefined ? (
        <div className="flex min-h-6 items-center justify-between gap-2">
          <h4 className="text-2xs font-semibold text-[color:var(--wb-muted)]">{title}</h4>
          {action}
        </div>
      ) : (
        <h4>{title}</h4>
      )}
      {children}
    </section>
  );
}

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
  value: string | null;
  options: readonly { value: string; label: string }[];
  onValueChange: (value: string) => void;
  itemDataAttr?: (value: string) => Record<string, string>;
}) {
  return (
    <TuningRow label={label}>
      <Select<string>
        modal={false}
        value={value}
        onValueChange={(next: string | null) => {
          if (next) onValueChange(next);
        }}
        items={options.map((item) => ({ value: item.value, label: item.label }))}
      >
        <SelectTrigger size="sm" className="w-full min-w-0" aria-label={ariaLabel}>
          <SelectValue
            placeholder={
              value === null ? translate('extensions.provider.sizePlaceholder') : undefined
            }
          />
        </SelectTrigger>
        <SelectContent align="end">
          {options.map((item) => (
            <SelectItem key={item.value} value={item.value} {...itemDataAttr?.(item.value)}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </TuningRow>
  );
}

/** A small choice set as one segmented control. */
function TuningSegmentedField({
  label,
  ariaLabel,
  value,
  options,
  onValueChange,
}: {
  label: string;
  ariaLabel: string;
  value: string;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  onValueChange: (value: string) => void;
}) {
  return (
    <TuningRow label={label} stack={options.length > 2}>
      <ToggleGroup
        aria-label={ariaLabel}
        size="sm"
        required
        value={[value]}
        onValueChange={(next: string[]) => {
          if (next[0]) onValueChange(next[0]);
        }}
        className="create-option-segments"
      >
        {options.map((item) => (
          <Toggle
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            className="h-7 min-w-0 px-2 text-xs"
          >
            {item.label}
          </Toggle>
        ))}
      </ToggleGroup>
    </TuningRow>
  );
}

type WorkflowControlValue = string | number | boolean;

/** A number field that keeps what the user types and saves only a finite number. */
function WorkflowNumberField({
  id,
  value,
  fallback,
  onChange,
}: {
  id: string;
  value: number | undefined;
  fallback: number;
  onChange: (value: number | undefined) => void;
}) {
  const [draft, setDraft] = React.useState(value === undefined ? '' : String(value));
  React.useEffect(() => setDraft(value === undefined ? '' : String(value)), [value]);
  return (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      className="h-7 w-full min-w-0 text-xs tabular-nums"
      value={draft}
      placeholder={String(fallback)}
      onChange={(event) => {
        setDraft(event.target.value);
        const next = event.target.value.trim() === '' ? NaN : Number(event.target.value);
        if (Number.isFinite(next)) onChange(next);
        else if (event.target.value.trim() === '') onChange(undefined);
      }}
    />
  );
}

/**
 * The inputs a custom ComfyUI workflow shows in Create (ADR 0017, amendment). An empty field
 * keeps the workflow's own value, shown as the placeholder; a dot marks a value that differs.
 */
function ToolbarWorkflowControls({
  controls,
  choices,
  values,
  onChange,
  onReset,
}: {
  controls: readonly ComfyWorkflowControlSpec[];
  choices?: ComfyWorkflowChoices;
  values: Record<string, WorkflowControlValue>;
  onChange: (key: string, value: WorkflowControlValue | undefined) => void;
  onReset: () => void;
}) {
  const { t } = useT();
  const baseId = React.useId();
  const isChanged = (control: ComfyWorkflowControlSpec) =>
    values[control.key] !== undefined && values[control.key] !== control.default;
  const anyChanged = controls.some(isChanged);
  return (
    <TuningGroup
      title={t('composer.options.workflow')}
      action={
        anyChanged ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-2xs"
            onClick={onReset}
            data-tooltip={t('composer.options.workflowResetInfo')}
          >
            {t('composer.options.workflowReset')}
          </Button>
        ) : null
      }
    >
      {controls.map((control) => {
        const id = `${baseId}-${control.key}`;
        const stored = values[control.key];
        const options = choices?.[control.key] ?? [];
        const automatic = options.includes(String(control.default))
          ? t('composer.options.workflowAuto', { value: String(control.default) })
          : t('composer.options.workflowAutomatic');
        const changed = isChanged(control);
        const tooltip = t(
          changed ? 'composer.options.workflowChanged' : 'composer.options.workflowDefault',
          { value: String(control.default) },
        );
        return (
          <div key={control.key} className="create-option-row" data-tooltip={tooltip}>
            <label htmlFor={id} className="create-option-label flex min-w-0 items-center gap-1.5">
              <span className="truncate">{control.label}</span>
              {changed ? (
                <>
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rounded-full bg-[color:var(--wb-accent)]"
                  />
                  <span className="sr-only">{tooltip}</span>
                </>
              ) : null}
            </label>
            {control.type === 'choice' ? (
              <Select<string>
                modal={false}
                value={typeof stored === 'string' ? stored : ''}
                disabled={!options.length && stored === undefined}
                onValueChange={(next: string | null) => onChange(control.key, next || undefined)}
              >
                <SelectTrigger
                  id={id}
                  aria-label={control.label}
                  className="h-7 w-full min-w-0 text-xs"
                >
                  <span className="flex-1 truncate text-start">
                    {typeof stored === 'string'
                      ? stored
                      : options.length
                        ? automatic
                        : t('composer.options.workflowNoChoices')}
                  </span>
                </SelectTrigger>
                <SelectContent align="end" className="max-w-[min(28rem,90vw)]">
                  <SelectItem value="">{automatic}</SelectItem>
                  {options.map((option) => (
                    <SelectItem key={option} value={option}>
                      <span className="break-all">{option}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : control.type === 'boolean' ? (
              <Checkbox
                id={id}
                className="justify-self-end"
                checked={(stored ?? control.default) === true}
                onCheckedChange={(checked) => onChange(control.key, checked === true)}
              />
            ) : control.type === 'number' ? (
              <WorkflowNumberField
                id={id}
                value={typeof stored === 'number' ? stored : undefined}
                fallback={Number(control.default)}
                onChange={(next) => onChange(control.key, next)}
              />
            ) : (
              <Input
                id={id}
                className="h-7 min-w-0 text-xs"
                value={typeof stored === 'string' ? stored : ''}
                placeholder={String(control.default)}
                maxLength={2000}
                onChange={(event) =>
                  onChange(control.key, event.target.value === '' ? undefined : event.target.value)
                }
              />
            )}
          </div>
        );
      })}
    </TuningGroup>
  );
}

export function ToolbarTuningOptions({ model }: { model: ToolbarModel }) {
  const { t } = useT();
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
  const kind = resolveComposerProviderKind(activeProviderId);
  const manifest = getProviderManifest(activeProviderId);
  const outputFormats = manifest?.ui.outputFormats;
  const workflowControls = manifest?.workflowControls ?? [];
  const providerSizes = model.gateway
    ? model.gateway.sizes
    : (manifest?.origin === 'extension' ||
          manifest?.origin === 'custom' ||
          (activeProviderId === 'openai' && outputMimeType !== 'image/gif')) &&
        show('size')
      ? manifest?.facts.imageSizes
      : null;
  const isGoogle = kind === 'google';
  const pngOnly =
    getRecipeOutputFidelity(activeRecipe) === 'registered' ||
    generationConfig.outputBackground === 'transparent';
  const background = show('background') ? (
    <OutputBackgroundControl
      config={{ ...generationConfig, recipeId: activeRecipe }}
      providerId={activeProviderId}
      googleImageModel={selectedGoogleImageModel?.id}
      transport={selectedCodexTransport}
      onChange={(value) => updateConfig('outputBackground', value)}
    />
  ) : null;
  const applyPerceptionPreset = (presetPrompt: string) => {
    const current = model.localPrompt.trim();
    model.setLocalPrompt(current ? `${current}\n\n${presetPrompt}` : presetPrompt);
    selectOutputMimeType('image/png');
    updateConfig('googleImageOptions', {
      ...googleOptions,
      operation: undefined,
      thinkingLevel: VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.googleThinkingLevel,
    });
    if (!selectedGoogleImageSize || selectedGoogleImageSize === '1K') {
      updateConfig('imageSize', VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.imageSize);
    }
  };

  return (
    <>
      <header className="create-options-header">
        <h3>{t('composer.options.title')}</h3>
        <Button
          variant="ghost"
          size="icon-xs"
          type="button"
          aria-label={t('composer.options.closeProvider')}
          data-icon-action=""
          onClick={() => setIsTuningOpen(false)}
        >
          <Xmark width={13} height={13} />
        </Button>
      </header>
      <div className="create-options-body min-w-0">
        {isGoogle ? (
          <>
            <TuningGroup title={t('composer.options.output')}>
              {show('size') ? (
                <TuningSelectField
                  label={t('composer.options.size')}
                  ariaLabel={translate('composer.ui.googleSize', { size: currentGoogleSize })}
                  value={currentGoogleSize}
                  options={googleImageSizes.map((size) => ({ value: size, label: size }))}
                  onValueChange={(value) => handleSelectGoogleImageSize(value as GoogleImageSize)}
                  itemDataAttr={(size) => ({ 'data-google-image-size': size })}
                />
              ) : null}
              {show('outputFormat') ? (
                <TuningSegmentedField
                  label={t('composer.options.format')}
                  ariaLabel={translate('composer.ui.googleFormat')}
                  value={pngOnly ? 'image/png' : String(outputMimeType)}
                  options={[
                    { value: 'image/png', label: 'PNG' },
                    { value: 'image/jpeg', label: 'JPEG', disabled: pngOnly },
                  ]}
                  onValueChange={(value) =>
                    selectOutputMimeType(
                      value as NonNullable<ImageGenerationConfig['outputMimeType']>,
                    )
                  }
                />
              ) : null}
              {background}
            </TuningGroup>
            {show('operation') || show('thinking') ? (
              <TuningGroup title={t('composer.options.generation')}>
                {show('operation') ? (
                  <TuningSegmentedField
                    label={t('composer.options.operation')}
                    ariaLabel={translate('composer.ui.nanoOperation')}
                    value={googleOperation}
                    options={NANO_BANANA_3_OPERATIONS.map((item) => ({
                      value: item.value,
                      label: t(item.labelKey),
                    }))}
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
                {show('thinking') ? (
                  <TuningSegmentedField
                    label={t('composer.options.thinking')}
                    ariaLabel={translate('inspector.exec.thinkingLevel')}
                    value={googleOptions.thinkingLevel ?? 'default'}
                    options={NANO_BANANA_3_THINKING.map((item) => ({
                      value: item.value,
                      label: t(item.labelKey),
                    }))}
                    onValueChange={(value) => {
                      const next = value as 'default' | 'minimal' | 'medium' | 'high';
                      updateConfig('googleImageOptions', {
                        ...googleOptions,
                        thinkingLevel: next === 'default' ? undefined : next,
                      });
                    }}
                  />
                ) : null}
              </TuningGroup>
            ) : null}
            {show('interaction') ? (
              <TuningGroup title={t('composer.options.advanced')}>
                <ToolbarNanoBananaAdvanced
                  options={googleOptions}
                  operation={googleOperation}
                  localPrompt={model.localPrompt}
                  setLocalPrompt={model.setLocalPrompt}
                  updateGoogleOptions={(next) => updateConfig('googleImageOptions', next)}
                  onApplyPerceptionPreset={applyPerceptionPreset}
                />
              </TuningGroup>
            ) : null}
          </>
        ) : providerSizes ||
          show('background') ||
          show('reasoning') ||
          show('speed') ||
          (outputFormats && show('outputFormat')) ? (
          <TuningGroup title={t('composer.options.generation')}>
            {background}
            {providerSizes ? (
              <TuningSelectField
                label={t('composer.options.size')}
                ariaLabel={t('composer.options.size')}
                value={
                  model.gateway
                    ? model.gatewaySize
                    : (resolveProviderImageSize(activeProviderId, generationConfig.imageSize) ??
                      providerSizes[0] ??
                      null)
                }
                options={providerSizes.map((size) => {
                  const pixels = neonPixelSize(
                    model.gateway?.id,
                    size,
                    generationConfig.aspectRatio,
                  );
                  return {
                    value: size,
                    label:
                      model.gateway?.usd[size] !== undefined
                        ? t('neon.price', { size, price: String(model.gateway.usd[size]) })
                        : pixels
                          ? `${size} · ${pixels.replace('x', ' × ')}`
                          : size,
                  };
                })}
                onValueChange={(value) => {
                  const selected = providerSizes.find((size) => size === value);
                  if (selected) updateConfig('imageSize', selected);
                }}
              />
            ) : null}
            {kind === 'codex' && show('reasoning') ? (
              <TuningSelectField
                label={t('composer.options.reasoning')}
                ariaLabel={translate('composer.options.reasoning')}
                value={generationConfig.executionReasoningEffort ?? 'provider_default'}
                options={executionReasoningOptions.map((effort) => ({
                  value: effort,
                  label:
                    effort === 'provider_default'
                      ? t('composer.options.thinking.default')
                      : effortLabel(effort),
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
            {kind === 'codex' && show('speed') ? (
              <TuningSelectField
                label={t('composer.options.speed')}
                ariaLabel={translate('composer.options.speed')}
                value={generationConfig.executionSpeed ?? 'standard'}
                options={executionSpeedOptions.map((speed) => ({
                  value: speed,
                  label:
                    speed === 'fast'
                      ? t('composer.options.fast')
                      : speed === 'standard'
                        ? t('composer.ui.standard')
                        : formatCodexSpeedLabel(speed),
                }))}
                onValueChange={(value) => handleSelectExecutionSpeed(value as CodexServiceTier)}
              />
            ) : null}
            {kind === 'antigravity' && show('reasoning') ? (
              <>
                <TuningSelectField
                  label={t('composer.options.reasoning')}
                  ariaLabel={translate('composer.ui.agyReasoning')}
                  value={generationConfig.antigravityReasoningEffort?.trim() || 'auto'}
                  options={[
                    { value: 'auto', label: t('composer.options.thinking.default') },
                    ...ANTIGRAVITY_REASONING_EFFORTS.map((effort) => ({
                      value: effort,
                      label: effortLabel(effort),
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
                <PerceptionPresets
                  onApply={(prompt) => {
                    const current = model.localPrompt.trim();
                    model.setLocalPrompt(current ? `${current}\n\n${prompt}` : prompt);
                    if (!generationConfig.antigravityReasoningEffort?.trim()) {
                      handleSelectAntigravityEffort(
                        VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.antigravityReasoningEffort,
                      );
                    }
                  }}
                />
              </>
            ) : null}
            {outputFormats && show('outputFormat') ? (
              <TuningSelectField
                label={t('composer.options.format')}
                ariaLabel={translate('composer.ui.output')}
                value={String(outputMimeType)}
                options={outputFormats.map((item) => ({
                  ...item,
                  label: outputFormatLabel(activeProviderId, item),
                }))}
                onValueChange={(value) =>
                  selectOutputMimeType(
                    value as NonNullable<ImageGenerationConfig['outputMimeType']>,
                  )
                }
              />
            ) : null}
          </TuningGroup>
        ) : null}
        {show('workflow') && workflowControls.length > 0 ? (
          <ToolbarWorkflowControls
            controls={workflowControls}
            choices={model.workflowChoices}
            values={generationConfig.workflowControlValues?.[activeProviderId] ?? {}}
            onChange={(key, value) => {
              const all = generationConfig.workflowControlValues ?? {};
              const current = { ...all[activeProviderId] };
              if (value === undefined) delete current[key];
              else current[key] = value;
              updateConfig('workflowControlValues', { ...all, [activeProviderId]: current });
            }}
            onReset={() =>
              updateConfig('workflowControlValues', {
                ...(generationConfig.workflowControlValues ?? {}),
                [activeProviderId]: {},
              })
            }
          />
        ) : null}
      </div>
    </>
  );
}
