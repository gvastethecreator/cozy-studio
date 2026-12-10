// Display labels for workflow option values. The value itself stays the prompt text and the
// stored parameter; only what the person reads goes through t().
import { t, type TranslationKey } from './i18n';
import { en } from './i18n/en';

export function recipeOptionKey(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `recipe.option.${slug}`;
}

/** The translated label of a workflow option value, or the value when it has no label. */
export function recipeOptionLabel(value: string): string {
  const key = recipeOptionKey(value);
  return Object.hasOwn(en, key) ? t(key as TranslationKey) : value;
}
