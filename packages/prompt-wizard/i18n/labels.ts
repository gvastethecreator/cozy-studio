// The names a person reads for a prompt format or an analysis preset. The stored value is an
// English enum value ("Natural Prose (Default)", "General Analysis"); show these labels instead.
// Model names (Midjourney, Flux…) stay as they are.
import { AnalysisPreset, PromptFormat } from '../types/ai';
import type { WizardMessageKey } from './index';

type Translate = (key: WizardMessageKey) => string;

const FORMAT_LABELS: Partial<Record<string, WizardMessageKey>> = {
  [PromptFormat.NATURAL]: 'promptWizard.report.format.natural',
  [PromptFormat.VIDEO]: 'promptWizard.report.format.video',
  [PromptFormat.STORYTELLING]: 'promptWizard.report.format.storytelling',
  [PromptFormat.COMFY_UI_JSON]: 'promptWizard.report.format.comfy',
  [PromptFormat.TECHNICAL_LORA]: 'promptWizard.report.format.lora',
  [PromptFormat.REACT_TAILWIND_CODE]: 'promptWizard.report.format.react',
  [PromptFormat.JSON]: 'promptWizard.report.format.json',
};

const PRESET_LABELS: Record<string, WizardMessageKey> = {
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

/** The key for a format, or null for a model name that is shown as it is. */
export function promptFormatLabelKey(format: string): WizardMessageKey | null {
  return FORMAT_LABELS[format] ?? null;
}

/** The key for a preset. A retired or unknown preset reads as General, like the stored session. */
export function analysisPresetLabelKey(preset: string): WizardMessageKey {
  return PRESET_LABELS[preset] ?? 'promptWizard.report.preset.general';
}

export function promptFormatLabel(format: string, t: Translate): string {
  const key = promptFormatLabelKey(format);
  return key ? t(key) : format;
}

export function analysisPresetLabel(preset: string, t: Translate): string {
  return t(analysisPresetLabelKey(preset));
}
