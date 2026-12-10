import type { useT } from '../../../lib/i18n';
import type { BatchBlocker } from '../store/cozyStore';

type Translate = ReturnType<typeof useT>['t'];

/** The cause in words. Shared by the bar and every prompt card. */
export function batchBlockerMessage(t: Translate, blocker: BatchBlocker): string {
  switch (blocker.code) {
    case 'studio_checking':
      return t('promptWizard.generate.checking');
    case 'studio_unavailable':
      return t('promptWizard.generate.error.unavailable');
    case 'nothing_selected':
      return t('promptWizard.batch.blocked.nothing');
    case 'no_prompt':
      return blocker.names.length
        ? t('promptWizard.batch.blocked.noPrompt', {
            count: blocker.names.length,
            names: blocker.names.join(', '),
          })
        : t('promptWizard.generate.blocked.noPrompt');
    case 'too_many':
      return t('promptWizard.batch.blocked.tooMany', { max: blocker.max });
    case 'busy':
      return t('promptWizard.generate.blocked.busy');
    case 'provider_missing':
      return t('promptWizard.provider.missing');
    case 'provider_sign_in':
      return t('promptWizard.provider.signIn', { name: blocker.provider });
    case 'provider_setup':
      return t('promptWizard.provider.setup', { name: blocker.provider });
  }
}
