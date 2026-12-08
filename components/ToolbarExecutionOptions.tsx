import React from 'react';
import { Check } from 'iconoir-react';
import { Toggle } from '@/components/ui/toggle';
import {
  formatCodexModelLabel,
  formatCodexSpeedLabel,
  getCodexSpeedOptions,
} from '../lib/codexExecution';
import type { CodexModel } from '../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../packages/shared/src/googleImageContract';
import type { ToolbarModel } from './Toolbar';

function ToolbarGoogleExecutionOptions({ model }: { model: ToolbarModel }) {
  const {
    googleImageModels,
    selectedGoogleImageModel,
    googleImageSizes,
    selectedGoogleImageSize,
    handleSelectGoogleImageModel,
    handleSelectGoogleImageSize,
    generationConfig,
    updateConfig,
  } = model;
  const nanoBanana3 = selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL;
  const options = generationConfig.googleImageOptions ?? {};
  const operation = options.operation ?? 'prompt';
  const thinkingLevel = options.thinkingLevel ?? 'default';
  const operations = [
    { id: 'prompt', label: 'Generate / edit' },
    { id: 'upscale', label: 'Upscale sources' },
    { id: 'svg_layering', label: 'Layered SVG' },
  ] as const;
  const promptTemplates = [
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
  return (
    <div className="create-execution-body">
      <section aria-labelledby="google-image-model-label">
        <h4 id="google-image-model-label">Image model</h4>
        <div className="create-execution-options">
          <Toggle
            variant="default"

            pressed={!generationConfig.googleImageModel}
            onClick={() => updateConfig('googleImageModel', undefined)}
            className=" create-execution-choice"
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
                className=" create-execution-choice"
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
      <section aria-labelledby="google-image-size-label">
        <h4 id="google-image-size-label">Output size</h4>
        <div className="create-execution-sizes" role="group" aria-label="Google image size">
          {googleImageSizes.map((size) => (
            <Toggle
              variant="default"

              key={size}
              data-google-image-size={size}
              pressed={selectedGoogleImageSize === size}
              aria-label={`Google image size: ${size}`}
              onClick={() => handleSelectGoogleImageSize(size)}
              className=" create-execution-choice"
            >
              <span className="create-execution-copy">
                <strong>{size}</strong>
              </span>
            </Toggle>
          ))}
        </div>
      </section>
      {nanoBanana3 && (
        <>
          <section aria-labelledby="google-image-operation-label">
            <h4 id="google-image-operation-label">Nano Banana 3 operation</h4>
            <div className="create-execution-options">
              {operations.map((item) => (
                <Toggle
                  key={item.id}
                  pressed={operation === item.id}
                  className="create-execution-choice"
                  onClick={() => {
                    updateConfig('googleImageOptions', {
                      ...options,
                      operation: item.id === 'prompt' ? undefined : item.id,
                      ...(item.id === 'svg_layering' ? { previousInteractionId: undefined } : {}),
                    });
                    if (
                      item.id === 'upscale' &&
                      (selectedGoogleImageSize === '1K' || !selectedGoogleImageSize)
                    ) {
                      updateConfig('imageSize', '2K');
                    }
                  }}
                >
                  {item.label}
                </Toggle>
              ))}
            </div>
            {operation === 'prompt' && (
              <>
                <p className="text-xs text-muted-foreground">
                  Add a source image and choose a prompt template, or write your own.
                </p>
                <div className="create-execution-options">
                  {promptTemplates.map(([label, prompt]) => (
                    <button
                      key={label}
                      type="button"
                      className="create-execution-choice studio-ghost-control text-sm"
                      onClick={() => {
                        const current = model.localPrompt.trim();
                        model.setLocalPrompt(current ? `${current}\n\n${prompt}` : prompt);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
            {operation === 'upscale' && (
              <p className="text-xs text-muted-foreground">
                Preserves source composition, aspect ratio and background. For 8K, use a 2K source.
              </p>
            )}
          </section>
          {operation !== 'svg_layering' && (
            <section aria-labelledby="google-interaction-label">
              <h4 id="google-interaction-label">Continue previous interaction (optional)</h4>
              <input
                aria-labelledby="google-interaction-label"
                value={options.previousInteractionId ?? ''}
                maxLength={512}
                placeholder="Google interaction ID"
                className="studio-ghost-control w-full min-h-10 px-3 text-sm"
                onChange={(event) =>
                  updateConfig('googleImageOptions', {
                    ...options,
                    previousInteractionId: event.target.value || undefined,
                  })
                }
              />
              <p className="text-xs text-muted-foreground">
                Reuse provider-side context. For upscale, omit source files when entering an
                interaction ID.
              </p>
            </section>
          )}
          {operation !== 'upscale' && (
            <section aria-labelledby="google-image-thinking-label">
              <h4 id="google-image-thinking-label">Thinking level</h4>
              <div className="create-execution-options">
                {(['default', 'minimal', 'medium', 'high'] as const).map((level) => (
                  <Toggle
                    key={level}
                    pressed={thinkingLevel === level}
                    className="create-execution-choice"
                    onClick={() =>
                      updateConfig('googleImageOptions', {
                        ...options,
                        thinkingLevel: level === 'default' ? undefined : level,
                      })
                    }
                  >
                    {level === 'default'
                      ? 'Provider default'
                      : level[0].toUpperCase() + level.slice(1)}
                  </Toggle>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function ToolbarExecutionOptions({ model }: { model: ToolbarModel }) {
  const {
    activeProviderId,
    selectedCodexTransport,
    showSizeControl,
    executionImageSizeOptions,
    selectedExecutionImageSize,
    handleSelectExecutionImageSize,
  } = model;
  if (activeProviderId === 'google') {
    return <ToolbarGoogleExecutionOptions model={model} />;
  }
  return (
    <div className="create-execution-body">
      <ToolbarTextModels model={model} />

      {selectedCodexTransport === 'subscription_http' ? (
        <>
          <ToolbarImageModels model={model} />
          {showSizeControl && (
            <section aria-labelledby="codex-image-size-label">
              <h4 id="codex-image-size-label">Output size</h4>
              <div className="create-execution-sizes" role="group" aria-label="ChatGPT image size">
                {executionImageSizeOptions.map((option) => (
                  <Toggle
                    variant="default"

                    key={option.tier}
                    data-codex-image-size={option.tier}
                    pressed={selectedExecutionImageSize?.tier === option.tier}
                    aria-label={`${option.tier}: ${option.width}×${option.height}`}
                    data-tooltip={`${option.width}×${option.height}${option.experimental ? ' · experimental' : ''}`}
                    onClick={() => handleSelectExecutionImageSize(option.tier)}
                    className=" create-execution-choice"
                  >
                    <span className="create-execution-copy">
                      <strong>{option.tier}</strong>
                      <small>
                        {option.width}×{option.height}
                      </small>
                    </span>
                  </Toggle>
                ))}
              </div>
              {selectedExecutionImageSize?.experimental && (
                <p className="create-execution-note">
                  ChatGPT marks output above 2560×1440 as experimental.
                </p>
              )}
            </section>
          )}
          <p className="create-execution-note">Reasoning and speed are managed by ChatGPT.</p>
        </>
      ) : (
        <ToolbarExecutionTuning model={model} />
      )}
    </div>
  );
}

function ToolbarTextModels({ model }: { model: ToolbarModel }) {
  const {
    selectedCodexTransport,
    selectedExecutionModel,
    generationConfig,
    codexModels,
    handleSelectExecutionModel,
  } = model;
  return (
    <section aria-labelledby="codex-execution-model-label">
      <h4 id="codex-execution-model-label">Text model</h4>
      {selectedCodexTransport === 'subscription_http' ? (
        <div className="create-execution-managed">
          <strong>{selectedExecutionModel?.displayName || generationConfig.executionModel}</strong>
          <span>Managed by ChatGPT</span>
        </div>
      ) : (
        <div className="create-execution-model-list">
          {codexModels.map((model) => (
            <ToolbarTextModelOption
              key={model.id}
              model={model}
              isSelected={model.id === selectedExecutionModel?.id}
              onSelect={handleSelectExecutionModel}
            />
          ))}
        </div>
      )}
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
          className=" create-execution-choice"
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
              aria-label={`${imageModel.displayName}${imageModel.id.startsWith('gpt-image-2.6-') ? ' (requested alias)' : ''}`}
              onClick={() => handleSelectExecutionImageModel(imageModel)}
              className=" create-execution-choice"
            >
              <span className="create-execution-copy">
                <strong>{imageModel.displayName}</strong>
              </span>
              {imageModel.lifecycle === 'previous' && (
                <span className="create-execution-badge">Previous</span>
              )}
              {imageModel.id.startsWith('gpt-image-2.6-') ? (
                <span className="create-execution-badge">Requested alias</span>
              ) : null}
              {isSelected && <Check width={14} height={14} aria-hidden="true" />}
            </Toggle>
          );
        })}
      </div>
    </section>
  );
}

function ToolbarExecutionTuning({ model }: { model: ToolbarModel }) {
  const {
    executionReasoningOptions,
    generationConfig,
    updateConfig,
    executionSpeedOptions,
    handleSelectExecutionSpeed,
  } = model;
  return (
    <div className="create-execution-tuning">
      <section aria-labelledby="codex-reasoning-label">
        <h4 id="codex-reasoning-label">Reasoning</h4>
        <div className="create-execution-segments">
          {executionReasoningOptions.map((effort) => {
            const isManaged = effort === 'provider_default';
            const label = isManaged ? 'Auto' : effort.charAt(0).toUpperCase() + effort.slice(1);
            return (
              <Toggle
                variant="default"

                key={effort}
                aria-label={`Reasoning: ${isManaged ? 'Managed' : effort}`}
                pressed={generationConfig.executionReasoningEffort === effort}
                onClick={() => {
                  if (!isManaged) updateConfig('executionReasoningEffort', effort);
                }}
                className=" create-execution-choice"
              >
                {label}
              </Toggle>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="codex-speed-label">
        <h4 id="codex-speed-label">Speed</h4>
        <div className="create-execution-segments">
          {executionSpeedOptions.map((speed) => (
            <Toggle
              variant="default"

              key={speed}
              aria-label={`Speed: ${formatCodexSpeedLabel(speed)}`}
              pressed={generationConfig.executionSpeed === speed}
              onClick={() => handleSelectExecutionSpeed(speed)}
              className=" create-execution-choice"
            >
              {formatCodexSpeedLabel(speed)}
            </Toggle>
          ))}
        </div>
      </section>
    </div>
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
      className=" create-execution-choice"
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
