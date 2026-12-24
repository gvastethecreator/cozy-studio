import React from 'react';
import {
  IconBook as Book,
  IconHelpCircleFilled as HelpCircle,
  IconInfoCircle as Info,
  IconKeyboard as Keyboard,
  IconRefresh as Update,
  IconRocket as Rocket,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { useT } from '../../lib/i18n';
import { openStudioSettings } from '../../lib/studioSettingsDomains';

// Settings scrolls to the guide row first; the shortcut list sits below it.
function showShortcuts() {
  openStudioSettings('help', 'gettingStarted');
  let attempts = 0;
  const scroll = () => {
    const heading = document.getElementById('studio-help-shortcuts-title');
    if (heading) {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          heading.focus({ preventScroll: true });
          heading.scrollIntoView({ block: 'start' });
        }),
      );
      return;
    }
    if (++attempts < 40) window.setTimeout(scroll, 50);
  };
  scroll();
}

/** The rail's Help entry: a menu of the guide, the shortcut list, setup, updates and about. */
export function StudioHelpMenu({
  showLabels,
  onOpenSetup,
  run,
}: {
  showLabels: boolean;
  onOpenSetup: () => void;
  /** Runs a menu action; the rail closes its mobile sheet first. */
  run: (action: () => void) => void;
}) {
  const { t } = useT();
  return (
    <Menu modal={false}>
      <MenuTrigger
        render={<Button variant="ghost" className="studio-rail-item" />}
        type="button"
        aria-label={t('nav.helpOpen')}
        data-tooltip={showLabels ? undefined : t('nav.helpTooltip')}
      >
        <HelpCircle width={21} height={21} aria-hidden="true" />
        <span className="studio-rail-label">{t('nav.help')}</span>
      </MenuTrigger>
      <MenuContent side="right" align="end" className="w-60 p-1.5">
        <MenuItem onClick={() => run(() => openStudioSettings('help', 'gettingStarted'))}>
          <Book width={15} height={15} aria-hidden="true" />
          <span>{t('settings.row.gettingStarted')}</span>
        </MenuItem>
        <MenuItem shortcut="?" onClick={() => run(showShortcuts)}>
          <Keyboard width={15} height={15} aria-hidden="true" />
          <span>{t('settings.guide.shortcutsTitle')}</span>
        </MenuItem>
        <MenuItem onClick={() => run(onOpenSetup)}>
          <Rocket width={15} height={15} aria-hidden="true" />
          <span>{t('onboarding.title')}</span>
        </MenuItem>
        <MenuSeparator />
        <MenuItem onClick={() => run(() => openStudioSettings('help', 'studioUpdates'))}>
          <Update width={15} height={15} aria-hidden="true" />
          <span>{t('settings.group.updates')}</span>
        </MenuItem>
        <MenuItem onClick={() => run(() => openStudioSettings('help', 'aboutStudio'))}>
          <Info width={15} height={15} aria-hidden="true" />
          <span>{t('settings.group.about')}</span>
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
