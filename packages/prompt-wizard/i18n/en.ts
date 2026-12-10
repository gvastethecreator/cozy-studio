// The Wizard's English dictionary, one chunk. Each package edits only its own `<area>.en.ts`.
import { analysisEn } from './analysis.en';
import { compareEn } from './compare.en';
import { organizerEn } from './organizer.en';
import { promptsEn } from './prompts.en';
import { reportEn } from './report.en';
import { scopedEn } from './scoped.en';
import { settingsEn } from './settings.en';
import { sheetEn } from './sheet.en';
import { shellEn } from './shell.en';

export const promptWizardEn = {
  ...shellEn,
  ...analysisEn,
  ...reportEn,
  ...promptsEn,
  ...settingsEn,
  ...scopedEn,
  ...compareEn,
  ...sheetEn,
  ...organizerEn,
} as const;
