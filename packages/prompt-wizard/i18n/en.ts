// The Wizard's English dictionary, one chunk. Each package edits only its own `<area>.en.ts`.
import { analysisEn } from './analysis.en';
import { promptsEn } from './prompts.en';
import { reportEn } from './report.en';
import { settingsEn } from './settings.en';
import { sheetEn } from './sheet.en';
import { shellEn } from './shell.en';

export const promptWizardEn = {
  ...shellEn,
  ...analysisEn,
  ...reportEn,
  ...promptsEn,
  ...settingsEn,
  ...sheetEn,
} as const;
