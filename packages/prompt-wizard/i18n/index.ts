// Prompt Wizard texts. They load with the module, not with Cozy's first chunk:
// `register.ts` adds `en.ts` or `es.ts` to Cozy's i18n before the page or its Settings section
// renders. Each `<area>.{en,es}.ts` holds one part of the Wizard. Keys the shell shows without the
// module stay in `lib/i18n/{en,es}.ts`. This file holds only types, so server code can import it.
import type { MessageKey } from '../../../lib/i18n/en';
import type { promptWizardEn } from './en';

export type PromptWizardMessages = typeof promptWizardEn;

/** Any key a Wizard component can pass to `t()`: Cozy's own and the Wizard's. */
export type WizardMessageKey = MessageKey | keyof PromptWizardMessages;
