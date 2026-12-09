import { Button } from '@/components/ui/button';
import { IconCompassFilled as Compass, IconBook2Filled as Library } from '@tabler/icons-react';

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
    <div className="cs-browse" role="group" aria-label="Style browsing">
      <Button
        variant="ghost"
        type="button"
        data-open-style-catalog={focusReturn ? '' : undefined}
        aria-label="Open style catalog"
        aria-pressed={catalogOpen && !expanded}
        onClick={onCatalog}
      >
        <Library width={14} height={14} />
        <span>Catalog</span>
      </Button>
      {showExplore ? (
        <Button
          variant="ghost"
          type="button"
          aria-label="Explore styles"
          aria-pressed={catalogOpen && expanded}
          onClick={onExplore}
        >
          <Compass width={14} height={14} />
          <span>Explore</span>
        </Button>
      ) : null}
    </div>
  );
}
