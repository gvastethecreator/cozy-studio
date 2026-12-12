// Create's helper button (ADR 0021): the helpers that apply to the applied styles, the open
// workflow and the prompt's lists. The user reads each Brief, inserts a recipe line with Use, and
// pins a helper to keep it. Nothing reaches the prompt unless the user presses Use.
import { lazy, Suspense, useState } from 'react';
import { IconBook2 as BookIcon, IconSettings as SettingsIcon } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import Tooltip from '../StudioTooltip';
import { useT } from '../../lib/i18n';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import type { ActiveHelpers } from '../../hooks/useHelpers';
import { insertIntoCreatePrompt } from './promptInsertBridge';

const HelperCard = lazy(() => import('./HelperCard'));

/** The helper button next to Create's prompt, with the number of helpers that apply. */
export function HelperButton({ active }: { active: ActiveHelpers }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const count = active.matches.filter((match) => match.match.reason !== 'generic').length;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={t('helpers.buttonTooltip')} hidden={open}>
        <PopoverTrigger
          type="button"
          aria-label={t('helpers.button', { count: String(count) })}
          className={`create-icon-button helper-button ${open || active.pinned.length ? 'is-active' : ''}`}
        >
          <BookIcon width={15} height={15} aria-hidden="true" />
          {count ? <span className="helper-button-count">{count}</span> : null}
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="bottom"
        align="start"
        aria-label={t('helpers.title')}
        className="helper-popover w-[min(92vw,24rem)] gap-2 p-2"
      >
        <header className="helper-popover-head">
          <span>{t('helpers.title')}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="ms-auto"
            aria-label={t('helpers.manage')}
            data-tooltip={t('helpers.manage')}
            onClick={() => {
              setOpen(false);
              openStudioSettings('helpers');
            }}
          >
            <SettingsIcon width={15} height={15} aria-hidden="true" />
          </Button>
        </header>
        {active.matches.length === 0 ? (
          <p className="helper-popover-empty">{t('helpers.empty')}</p>
        ) : (
          <Suspense fallback={<p role="status">…</p>}>
            <div className="helper-popover-list">
              {active.matches.map((helper) => (
                <HelperCard
                  key={helper.id}
                  helper={helper}
                  onUse={(line) => {
                    if (insertIntoCreatePrompt(line)) setOpen(false);
                  }}
                />
              ))}
            </div>
          </Suspense>
        )}
      </PopoverContent>
    </Popover>
  );
}
