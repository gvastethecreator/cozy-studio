// Prompt Wizard texts, one module per package. Each package edits only its own
// `<area>.{en,es}.ts`; `en.ts` and `es.ts` spread these two objects once.
import { analysisEn } from './analysis.en';
import { analysisEs } from './analysis.es';
import { promptsEn } from './prompts.en';
import { promptsEs } from './prompts.es';
import { reportEn } from './report.en';
import { reportEs } from './report.es';
import { settingsEn } from './settings.en';
import { settingsEs } from './settings.es';
import { sheetEn } from './sheet.en';
import { sheetEs } from './sheet.es';
import { shellEn } from './shell.en';
import { shellEs } from './shell.es';

export const promptWizardEn = {
  ...shellEn,
  ...analysisEn,
  ...reportEn,
  ...promptsEn,
  ...settingsEn,
  ...sheetEn,
} as const;

export const promptWizardEs = {
  ...shellEs,
  ...analysisEs,
  ...reportEs,
  ...promptsEs,
  ...settingsEs,
  ...sheetEs,
};
