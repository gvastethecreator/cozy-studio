import React, { useId } from 'react';
import { useT } from '../../../lib/i18n';
import type { MessageKey } from '../../../lib/i18n/en';
import { AnalysisPreset, PromptDetailLevel, PromptFormat } from '../types';
import { MediaUploader } from './MediaUploader';
import {
  IconActivity,
  IconCode,
  IconNetwork,
  IconPalette,
  IconSidebar,
  IconSliders,
  IconSparkles,
  IconTarget,
  IconTerminal,
  IconX,
} from './Icons';
import { useAppStore } from '../contexts/AppContext';
import { Button } from './ui/Button';
import { Select, Textarea, Label, Switch, Checkbox } from './ui/Form';
import { VideoFormatPicker } from './VideoFormatPicker';

interface InspectorProps {
  id: string;
  width?: number;
  hideEmptyUploader: boolean;
  onOpenStyleCatalog: () => void;
}

const PRESET_LABELS: Record<AnalysisPreset, MessageKey> = {
  [AnalysisPreset.GENERAL]: 'promptWizard.report.preset.general',
  [AnalysisPreset.REALISTIC]: 'promptWizard.report.preset.realistic',
  [AnalysisPreset.PORTRAIT]: 'promptWizard.report.preset.portrait',
  [AnalysisPreset.PRODUCT_PHOTOGRAPHY]: 'promptWizard.report.preset.product',
  [AnalysisPreset.ARCHITECTURAL]: 'promptWizard.report.preset.architecture',
  [AnalysisPreset.FASHION_EDITORIAL]: 'promptWizard.report.preset.fashion',
  [AnalysisPreset.MACRO_NATURE]: 'promptWizard.report.preset.macro',
  [AnalysisPreset.CINEMATIC]: 'promptWizard.report.preset.cinematic',
  [AnalysisPreset.DIGITAL_ART]: 'promptWizard.report.preset.digitalArt',
  [AnalysisPreset.CONCEPT_ART]: 'promptWizard.report.preset.conceptArt',
  [AnalysisPreset.CHARACTER_DESIGN]: 'promptWizard.report.preset.character',
  [AnalysisPreset.ANIME_MANGA]: 'promptWizard.report.preset.anime',
  [AnalysisPreset.PIXEL_ART]: 'promptWizard.report.preset.pixelArt',
  [AnalysisPreset.UI_DESIGN]: 'promptWizard.report.preset.ui',
  [AnalysisPreset.LOGO_VECTOR]: 'promptWizard.report.preset.logo',
  [AnalysisPreset.INFOGRAPHIC]: 'promptWizard.report.preset.infographic',
  [AnalysisPreset.GAME_ASSET]: 'promptWizard.report.preset.gameAsset',
  [AnalysisPreset.ARTWORK]: 'promptWizard.report.preset.artwork',
};

const DETAIL_LABELS: Record<PromptDetailLevel, MessageKey> = {
  [PromptDetailLevel.BRIEF]: 'promptWizard.report.detail.brief',
  [PromptDetailLevel.BALANCED]: 'promptWizard.report.detail.balanced',
  [PromptDetailLevel.DETAILED]: 'promptWizard.report.detail.detailed',
  [PromptDetailLevel.EXTREME]: 'promptWizard.report.detail.extreme',
};

const VARIANTS: { id: string; label: MessageKey }[] = [
  { id: 'replica', label: 'promptWizard.report.variant.replica' },
  { id: 'character_sheet', label: 'promptWizard.report.variant.characterSheet' },
  { id: 'action', label: 'promptWizard.report.variant.action' },
  { id: 'loop', label: 'promptWizard.report.variant.loop' },
  { id: 'time_lapse', label: 'promptWizard.report.variant.timeLapse' },
  { id: 'inversion', label: 'promptWizard.report.variant.inversion' },
];

/** Output formats. Model names stay as they are; descriptive formats are translated. */
const FORMAT_GROUPS: { label: MessageKey; formats: PromptFormat[] }[] = [
  {
    label: 'promptWizard.report.format.group.common',
    formats: [PromptFormat.NATURAL, PromptFormat.MIDJOURNEY_V7, PromptFormat.VIDEO],
  },
  {
    label: 'promptWizard.report.format.group.image',
    formats: [
      PromptFormat.OPENAI_GEN_1_5,
      PromptFormat.DALLE_3,
      PromptFormat.FLUX_2_PRO,
      PromptFormat.FLUX_2_DEV,
      PromptFormat.FLUX_1_PRO,
      PromptFormat.FLUX_STRUCTURED,
      PromptFormat.MIDJOURNEY_V6_1,
      PromptFormat.MIDJOURNEY_NIJI_7,
      PromptFormat.STABLE_DIFFUSION_3_5,
      PromptFormat.SDXL_REFINER,
      PromptFormat.Z_IMAGE_ATOMIC,
      PromptFormat.Z_IMAGE_PROMPT,
    ],
  },
  {
    label: 'promptWizard.report.format.group.text',
    formats: [
      PromptFormat.STORYTELLING,
      PromptFormat.COMFY_UI_JSON,
      PromptFormat.TECHNICAL_LORA,
      PromptFormat.REACT_TAILWIND_CODE,
      PromptFormat.JSON,
    ],
  },
];

const FORMAT_LABELS: Partial<Record<PromptFormat, MessageKey>> = {
  [PromptFormat.NATURAL]: 'promptWizard.report.format.natural',
  [PromptFormat.VIDEO]: 'promptWizard.report.format.video',
  [PromptFormat.STORYTELLING]: 'promptWizard.report.format.storytelling',
  [PromptFormat.COMFY_UI_JSON]: 'promptWizard.report.format.comfy',
  [PromptFormat.TECHNICAL_LORA]: 'promptWizard.report.format.lora',
  [PromptFormat.REACT_TAILWIND_CODE]: 'promptWizard.report.format.react',
  [PromptFormat.JSON]: 'promptWizard.report.format.json',
};

export const Inspector: React.FC<InspectorProps> = ({
  id,
  width,
  hideEmptyUploader,
  onOpenStyleCatalog,
}) => {
  const { t } = useT();
  const formatId = useId();
  const {
    isInspectorOpen,
    toggleInspector,
    currentSession,
    handleMediaUpload,
    updateInspectorState,
  } = useAppStore();

  const uploadedMedia = currentSession?.media || null;
  const state = currentSession?.inspectorState;
  const showUploader = uploadedMedia !== null || !hideEmptyUploader;
  const format = (state?.formats[0] as PromptFormat | undefined) ?? PromptFormat.NATURAL;
  const formatLabel = (value: PromptFormat) =>
    FORMAT_LABELS[value] ? t(FORMAT_LABELS[value]) : value;

  return (
    <aside
      id={id}
      aria-label={t('promptWizard.report.inspector.label')}
      aria-hidden={!isInspectorOpen}
      inert={!isInspectorOpen}
      data-docked={width !== undefined}
      hidden={!isInspectorOpen}
      style={{ width }}
      className="studio-surface wizard-inspector"
    >
      <div className="flex h-full w-full flex-col overflow-y-auto overscroll-contain">
        {!currentSession ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-2 p-5 text-center text-app-muted"
            role="status"
          >
            <IconActivity className="size-5" aria-hidden="true" />
            <span>{t('promptWizard.report.inspector.loading')}</span>
          </div>
        ) : (
          <>
            <div className="border-b border-app-line p-3">
              <div
                className={`flex items-center justify-between gap-2 ${showUploader ? 'mb-3' : ''}`}
              >
                <div className="flex items-center gap-2">
                  <div className="wizard-action-icon">
                    <IconSparkles className="size-4" aria-hidden="true" />
                  </div>
                  <h2 className="wizard-section-title">
                    {t('promptWizard.report.inspector.title')}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={toggleInspector}
                  aria-label={t('promptWizard.report.inspector.close')}
                  className="studio-ghost-control wizard-inspector-close"
                >
                  <IconSidebar className="size-4" aria-hidden="true" />
                </button>
              </div>
              {showUploader && (
                <MediaUploader
                  onUpload={handleMediaUpload}
                  currentMedia={uploadedMedia}
                  variant="compact"
                />
              )}
            </div>

            {state && (
              <div className="space-y-4 p-3">
                <div className="studio-list-row space-y-3 p-3">
                  <Label
                    label={t('promptWizard.report.inspector.outputs')}
                    icon={<IconTarget className="size-3 text-brand-400" />}
                  />
                  <div className="space-y-3">
                    <Switch
                      label={t('promptWizard.report.inspector.report')}
                      checked={state.generateTechnicalReport}
                      onChange={(checked) =>
                        updateInspectorState({ generateTechnicalReport: checked })
                      }
                    />
                    <Switch
                      label={t('promptWizard.report.inspector.prompts')}
                      checked={state.generateGeneralPrompts}
                      onChange={(checked) =>
                        updateInspectorState({ generateGeneralPrompts: checked })
                      }
                    />
                    <div className="space-y-2 border-t border-app-line pt-2">
                      <Label label={t('promptWizard.report.inspector.variants')} />
                      <div className="grid grid-cols-2 gap-3">
                        {VARIANTS.map((variant) => (
                          <Checkbox
                            key={variant.id}
                            label={t(variant.label)}
                            checked={state.selectedVariants?.includes(variant.id) || false}
                            onChange={() => {
                              const current = state.selectedVariants ?? [];
                              updateInspectorState({
                                selectedVariants: current.includes(variant.id)
                                  ? current.filter((value) => value !== variant.id)
                                  : [...current, variant.id],
                              });
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <Select
                    label={t('promptWizard.report.inspector.focus')}
                    icon={<IconSliders className="size-3" />}
                    value={state.preset}
                    onChange={(e) =>
                      updateInspectorState({ preset: e.target.value as AnalysisPreset })
                    }
                    options={Object.values(AnalysisPreset).map((preset) => ({
                      label: t(PRESET_LABELS[preset]),
                      value: preset,
                    }))}
                  />

                  <div className="space-y-1">
                    <label
                      htmlFor={formatId}
                      className="wizard-field-label flex items-center gap-2"
                    >
                      <IconCode className="size-3" aria-hidden="true" />
                      {t('promptWizard.report.format.label')}
                    </label>
                    <select
                      id={formatId}
                      className="studio-field w-full"
                      value={format}
                      onChange={(event) => updateInspectorState({ formats: [event.target.value] })}
                    >
                      {!FORMAT_GROUPS.some((group) => group.formats.includes(format)) && (
                        <option value={format}>{format}</option>
                      )}
                      {FORMAT_GROUPS.map((group) => (
                        <optgroup key={group.label} label={t(group.label)}>
                          {group.formats.map((value) => (
                            <option key={value} value={value}>
                              {formatLabel(value)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  {format === PromptFormat.VIDEO && (
                    <VideoFormatPicker
                      value={state.video}
                      onChange={(video) => updateInspectorState({ video })}
                    />
                  )}

                  <Select
                    label={t('promptWizard.report.inspector.length')}
                    icon={<IconTerminal className="size-3" />}
                    value={state.detailLevel}
                    onChange={(e) =>
                      updateInspectorState({ detailLevel: e.target.value as PromptDetailLevel })
                    }
                    options={Object.values(PromptDetailLevel).map((level) => ({
                      label: t(DETAIL_LABELS[level]),
                      value: level,
                    }))}
                  />

                  <Switch
                    label={t('promptWizard.report.inspector.tags')}
                    icon={<IconNetwork className="size-4" />}
                    checked={state.includeSemanticTags}
                    onChange={(checked) => updateInspectorState({ includeSemanticTags: checked })}
                    description={t('promptWizard.report.inspector.tagsHint')}
                  />
                </div>

                <div className="space-y-2">
                  <Textarea
                    label={t('promptWizard.report.inspector.notes')}
                    value={state.customInstructions}
                    onChange={(e) => updateInspectorState({ customInstructions: e.target.value })}
                    placeholder={t('promptWizard.report.inspector.notesPlaceholder')}
                    rows={4}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    onClick={onOpenStyleCatalog}
                    icon={<IconPalette className="size-4" />}
                  >
                    {t('promptWizard.report.inspector.addStyle')}
                  </Button>
                  <p className="text-xs text-app-muted">
                    {t('promptWizard.report.inspector.addStyleHint')}
                  </p>
                  {state.styles.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-xs text-app-muted">
                        {t('promptWizard.report.inspector.oldStyles')}
                      </p>
                      <ul className="flex flex-wrap gap-1">
                        {state.styles.map((style) => (
                          <li key={style}>
                            <button
                              type="button"
                              className="studio-ghost-control text-xs"
                              aria-label={t('promptWizard.report.inspector.removeStyle', {
                                name: style,
                              })}
                              onClick={() =>
                                updateInspectorState({
                                  styles: state.styles.filter((value) => value !== style),
                                })
                              }
                            >
                              {style}
                              <IconX className="size-3" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
