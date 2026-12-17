import { useT } from '../../lib/i18n';
import { Badge } from './badge';

/**
 * The "still being polished" marker for the features that ship in the beta: a small accent badge
 * with the reason in its tooltip. Shown at a feature's entry point and its header, not on mentions.
 */
export function BetaBadge() {
  const { t } = useT();
  return (
    <Badge tone="accent" className="beta-badge" data-tooltip={t('betaBadge.hint')}>
      {t('betaBadge.label')}
      <span className="sr-only">{t('betaBadge.hint')}</span>
    </Badge>
  );
}
