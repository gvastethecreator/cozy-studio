import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/Slider';
import { IconCheck as Check } from '@tabler/icons-react';
import React from 'react';
import { getStyleRuntimePresetDisplayName, type StyleRuntimePreset } from './stylesData';
import {
  createSelectedStyleLayer,
  formatStyleLayerFieldWeight,
  STYLE_LAYER_FIELD_DEFINITIONS,
  type SelectedStyleLayer,
  type SelectedStyleSlot,
  type StyleLayerAvoidRulesMode,
  type StyleLayerFieldId,
} from './styleLayerComposer';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';
import { t, type TranslationKey } from '../../lib/i18n';

const STYLE_LAYER_FIELD_LABEL_KEYS: Record<string, TranslationKey> = {
  aesthetic: 'styleEditor.dna.aesthetic',
  subjectTreatment: 'styleEditor.dna.subject',
  colorTone: 'styleEditor.dna.color',
  lightingShadow: 'styleEditor.dna.lighting',
  textureMaterial: 'styleEditor.dna.texture',
  cameraComposition: 'styleEditor.dna.camera',
  atmosphereMood: 'styleEditor.dna.mood',
  renderingQuality: 'styleEditor.dna.quality',
};

const STYLE_AVOID_RULE_MODES: { id: StyleLayerAvoidRulesMode; labelKey: TranslationKey }[] = [
  { id: 'merge', labelKey: 'styleBrowser.advanced.mode.merge' },
  { id: 'ignore', labelKey: 'styleBrowser.advanced.mode.ignore' },
  { id: 'strict', labelKey: 'styleBrowser.advanced.mode.strict' },
];

function styleSlotName(preset: StyleRuntimePreset) {
  return getStyleRuntimePresetDisplayName(preset);
}

interface StyleAdvancedControlsPanelProps {
  selectedStyles: SelectedStyleSlot[];
  selectedStyleLayers: SelectedStyleLayer[];
  preserveCamera: boolean;
  onToggleStyleEnabled: (presetId: string) => void;
  onToggleField: (presetId: string, fieldId: StyleLayerFieldId) => void;
  onUpdateFieldWeight: (presetId: string, fieldId: StyleLayerFieldId, weight: number) => void;
  onSetAvoidRulesMode: (presetId: string, mode: StyleLayerAvoidRulesMode) => void;
}

export const StyleAdvancedControlsPanel: React.FC<StyleAdvancedControlsPanelProps> = ({
  selectedStyles,
  selectedStyleLayers,
  preserveCamera,
  onToggleStyleEnabled,
  onToggleField,
  onUpdateFieldWeight,
  onSetAvoidRulesMode,
}) => {
  if (selectedStyles.length === 0) {
    return (
      <div className="rounded-[var(--wb-radius)] border border-dashed border-border bg-[color:var(--wb-panel)] px-3 py-4 text-center text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)] shadow-(--shadow-raised)">
        {t('styleBrowser.advanced.selectFirst')}
      </div>
    );
  }

  return (
    <div
      data-style-advanced-controls
      className="min-w-0 rounded-[var(--wb-radius)] border border-border bg-[color:var(--wb-panel)] p-2 shadow-(--shadow-raised)"
    >
      <div className="space-y-2">
        {selectedStyles.map((slot, index) => {
          const layer = selectedStyleLayers[index] ?? createSelectedStyleLayer(slot, index);
          const enabled = slot.enabled ?? true;
          const presetName = styleSlotName(slot.preset);
          return (
            <div
              key={slot.preset.id}
              className={`rounded-[var(--wb-radius)] border p-2.5 transition-colors ${
                enabled
                  ? 'border-border bg-[color:var(--wb-panel)]/84'
                  : 'border-border bg-[color:var(--wb-panel)]/52 text-[color:var(--wb-muted)] opacity-75'
              }`}
            >
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                    {t('styleBrowser.advanced.slot')} {index + 1} /{' '}
                    {slot.packId === USER_STYLE_PACK_ID
                      ? t('settings.group.userStyles')
                      : slot.packName}
                  </div>
                  <div className="truncate text-[length:var(--wbp-label)] font-semibold tracking-tight text-[color:var(--wb-ink)]">
                    {presetName}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => onToggleStyleEnabled(slot.preset.id)}
                  aria-pressed={enabled}
                  className={`flex h-7 shrink-0 items-center gap-1 rounded-[var(--wb-radius)] border px-2 text-[length:var(--wbp-label)] font-semibold tracking-normal transition-colors ${
                    enabled
                      ? 'border-transparent bg-accent-tint text-[color:var(--wb-ink)]'
                      : 'border-border bg-[color:var(--surface-group)] text-[color:var(--wb-muted)]'
                  }`}
                >
                  <Check width={11} height={11} />
                  {enabled ? t('styleBrowser.advanced.on') : t('styleBrowser.advanced.off')}
                </Button>
              </div>

              <div className="mb-2 flex flex-wrap gap-1">
                {STYLE_AVOID_RULE_MODES.map((mode) => {
                  const active = (slot.avoidRulesMode ?? 'merge') === mode.id;
                  return (
                    <Button
                      variant="ghost"
                      type="button"
                      key={mode.id}
                      onClick={() => onSetAvoidRulesMode(slot.preset.id, mode.id)}
                      className={`h-7 rounded-[var(--wb-radius)] border px-2 text-[length:var(--wbp-label)] font-semibold tracking-normal transition-colors ${
                        active
                          ? 'border-transparent bg-accent-tint text-[color:var(--wb-ink)]'
                          : 'border-border bg-[color:var(--surface-group)] text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]'
                      }`}
                    >
                      {t(mode.labelKey)}
                    </Button>
                  );
                })}
              </div>

              <div className="grid gap-2">
                {STYLE_LAYER_FIELD_DEFINITIONS.map((field) => {
                  const fieldState = layer.fields[field.id];
                  const cameraHint =
                    preserveCamera && field.id === 'cameraComposition'
                      ? t('styleBrowser.advanced.preserveCamera')
                      : undefined;
                  const fieldEnabled = enabled && fieldState.enabled && !cameraHint;
                  return (
                    <div
                      key={field.id}
                      data-tooltip={cameraHint}
                      className="grid grid-cols-[4.9rem_minmax(0,1fr)] items-center gap-2 rounded-[var(--wb-radius)] border border-border bg-[color:var(--wb-well)] p-1.5"
                    >
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => onToggleField(slot.preset.id, field.id)}
                        disabled={!enabled || Boolean(cameraHint)}
                        aria-description={cameraHint}
                        aria-pressed={fieldEnabled}
                        className={`h-7 rounded-[var(--wb-radius)] border px-2 text-left text-[length:var(--wbp-label)] font-semibold tracking-normal transition-colors ${
                          fieldEnabled
                            ? 'border-border bg-[color:var(--wb-well)] text-[color:var(--wb-ink)]'
                            : 'border-border bg-[color:var(--surface-group)] text-[color:var(--wb-dim)]'
                        }`}
                      >
                        {t(STYLE_LAYER_FIELD_LABEL_KEYS[field.id] ?? field.label)}
                      </Button>
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Slider
                          min={0.1}
                          max={1}
                          step={0.05}
                          disabled={!fieldEnabled}
                          value={fieldState.weight}
                          className=""
                          aria-label={t('styleBrowser.advanced.weightLabel', {
                            field: t(STYLE_LAYER_FIELD_LABEL_KEYS[field.id] ?? field.label),
                            preset: presetName,
                          })}
                          onValueChange={(nextValue) =>
                            onUpdateFieldWeight(slot.preset.id, field.id, nextValue)
                          }
                        />
                        <span className="w-7 text-right text-[length:var(--wbp-label)] font-semibold tabular-nums text-[color:var(--wb-muted)]">
                          {formatStyleLayerFieldWeight(fieldState.weight)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
