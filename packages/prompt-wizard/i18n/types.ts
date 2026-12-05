import type { PluralForms } from '../../../lib/i18n/en';

/** The Spanish shape of one Prompt Wizard module: same keys, any text, same plural keys. */
export type ModuleDictionary<T> = {
  [K in keyof T]: T[K] extends string ? string : PluralForms;
};
