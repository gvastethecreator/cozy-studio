import { Button } from '@/components/ui/button';
import { IconCompassFilled as Compass, IconBook2Filled as Library } from '@tabler/icons-react';
import { t } from '../../lib/i18n';

export function StyleBrowseSwitch({
  catalogOpen,
  expanded,
  onCatalog,
  onExplore,
  focusReturn = false,
  showExplore = true,
}: {
  catalogOpen: boolean;
  expanded: boolean;
  onCatalog: () => void;
  onExplore: () => void;
  focusReturn?: boolean;
  showExplore?: boolean;
}) {
  return (
    <div className="cs-browse" role="group" aria-label={t('styleBrowser.switch.label')}>
      <Button
        variant="ghost"
        type="button"
        data-open-style-catalog={focusReturn ? '' : undefined}
        aria-label={t('styleBrowser.switch.open')}
        aria-pressed={catalogOpen && !expanded}
        onClick={onCatalog}
      >
        <Library width={14} height={14} />
        <span>{t('styleBrowser.switch.catalog')}</span>
      </Button>
      {showExplore ? (
        <Button
          variant="ghost"
          type="button"
          aria-label={t('styleExplorer.emptyTitle')}
          aria-pressed={catalogOpen && expanded}
          onClick={onExplore}
        >
          <Compass width={14} height={14} />
          <span>{t('styleBrowser.switch.explore')}</span>
        </Button>
      ) : null}
    </div>
  );
}
