// The Wizard's Spanish dictionary, one chunk. Each `<area>.es.ts` must have every key of its
// `<area>.en.ts` (typecheck fails if not).
import { analysisEs } from './analysis.es';
import { compareEs } from './compare.es';
import { organizerEs } from './organizer.es';
import type { promptWizardEn } from './en';
import { promptsEs } from './prompts.es';
import { reportEs } from './report.es';
import { scopedEs } from './scoped.es';
import { settingsEs } from './settings.es';
import { sheetEs } from './sheet.es';
import { shellEs } from './shell.es';
import type { ModuleDictionary } from './types';

export const promptWizardEs: ModuleDictionary<typeof promptWizardEn> = {
  ...shellEs,
  ...analysisEs,
  ...reportEs,
  ...promptsEs,
  ...settingsEs,
  ...scopedEs,
  ...compareEs,
  ...sheetEs,
  ...organizerEs,
};
