import React, { useRef, useState } from 'react';
import {
  Activity,
  BookStack,
  HelpCircle,
  MagicWand,
  Menu,
  Palette,
  Sparks,
  Settings,
  Trash,
  LayoutLeft,
  ListSelect,
  Heart,
  ChatBubble,
  Suitcase,
} from 'iconoir-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import type { HeaderToolbarProps } from '../HeaderToolbar';
import { wizardTabDropProps } from '../../lib/catalogImageDrag';
import * as promptWizardModule from '../prompt-wizard/module';
import { useT } from '../../lib/i18n';
import Logo from '../Logo';
import { OPEN_WORKSPACE_SWITCHER } from '../../lib/workspaceLifecycle';
import { useAnimationEngine } from '../../lib/animation';

const RAIL_KEY = 'cozy-studio-navigation-expanded';

export function StudioNavigationRail(props: HeaderToolbarProps & { workspaceOpen: boolean }) {
  const { t } = useT();
  const { reduceMotion, animationEngine } = useAnimationEngine();
  const [expanded, setExpanded] = useState(() => localStorage.getItem(RAIL_KEY) === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [railMoved, setRailMoved] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { activeCount, reviewCount } = props.commandCenter.queue;
  const toggle = () => {
    setExpanded(!expanded);
    setRailMoved(true);
    localStorage.setItem(RAIL_KEY, String(!expanded));
  };
  const closeMobile = () => {
    setMobileOpen(false);
    triggerRef.current?.focus();
  };
  const run = (action: () => void) => {
    if (mobileOpen) closeMobile();
    action();
  };
  const destinations = [
    { id: 'studio', label: t('nav.library'), name: t('nav.libraryOpen'), Icon: BookStack },
    { id: 'recipes', label: t('nav.create'), name: t('nav.createOpen'), Icon: Sparks },
    { id: 'styles', label: t('nav.styles'), name: t('nav.styles'), Icon: Palette },
    ...(promptWizardModule.enabled()
      ? [
          {
            id: 'prompt-wizard',
            label: t('nav.promptWizard'),
            name: t('nav.promptWizard'),
            Icon: MagicWand,
          },
        ]
      : []),
  ] as const;
  function items(showLabels: boolean) {
    return (
      <>
        <div className="studio-rail-group">
          {destinations.map(({ id, name, label, Icon }) => (
            <Button
              key={id}
              variant="ghost"
              type="button"
              className="studio-rail-item"
              aria-label={name}
              data-tooltip={showLabels ? undefined : label}
              aria-current={props.currentView === id ? 'page' : undefined}
              onClick={() => run(() => props.onViewChange(id as HeaderToolbarProps['currentView']))}
              {...(id === 'prompt-wizard' ? wizardTabDropProps() : {})}
            >
              <Icon width={21} height={21} aria-hidden="true" />
              <span className="studio-rail-label">{label}</span>
            </Button>
          ))}
          <Button
            variant="ghost"
            type="button"
            className="studio-rail-item"
            aria-label="Open Workspaces"
            aria-expanded={props.workspaceOpen}
            aria-controls="studio-workspace-sheet"
            data-tooltip="Workspaces"
            aria-haspopup="dialog"
            onClick={() => run(() => window.dispatchEvent(new Event(OPEN_WORKSPACE_SWITCHER)))}
          >
            <Suitcase width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">Workspaces</span>
          </Button>
        </div>
        <Separator />
        <div className="studio-rail-group">
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label={`${props.isQueueOpen ? 'Close' : 'Open'} jobs (${activeCount} active, ${reviewCount} need review)`}
            data-tooltip={`Jobs · ${activeCount} active · ${reviewCount} need review`}
            data-jobs-trigger
            aria-expanded={props.isQueueOpen}
            onClick={() => run(props.onToggleQueue)}
          >
            <ListSelect width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">Jobs</span>
            {activeCount > 0 && <span className="studio-rail-count">{activeCount}</span>}
            {reviewCount > 0 && (
              <span className="studio-rail-review" aria-hidden="true">
                {showLabels ? reviewCount : '•'}
              </span>
            )}
          </Button>
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label="Open archived images"
            data-tooltip="Archive"
            onClick={() => run(props.onOpenTrash)}
          >
            <Trash width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">Archive</span>
            {props.trashCount > 0 && <span className="studio-rail-count">{props.trashCount}</span>}
          </Button>
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label="Open studio activity"
            data-tooltip="Activity"
            onClick={() => run(props.onToggleDebug)}
          >
            <Activity width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">Activity</span>
          </Button>
        </div>
        <div className="flex-1" />
        <Separator />
        <div className="studio-rail-group">
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label="Open Studio Settings"
            data-tooltip="Settings"
            onClick={() => run(props.onOpenSettings)}
          >
            <Settings width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">Settings</span>
          </Button>
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label="Open help and setup"
            data-tooltip="Help & setup"
            onClick={() => run(props.onOpenOnboarding)}
          >
            <HelpCircle width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">Help</span>
          </Button>
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label="Support this project"
            data-tooltip="Support this project"
            onClick={() => run(props.onOpenSupport)}
          >
            <Heart width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">Support</span>
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <nav
        className="studio-navigation-rail"
        data-expanded={expanded}
        data-motion={reduceMotion ? 'still' : animationEngine}
        data-moved={railMoved}
        aria-label={t('nav.label')}
      >
        <div className="studio-rail-brand">
          <Logo isGenerating={props.isGenerating} />
        </div>
        <Button
          variant="ghost"
          className="studio-rail-item"
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse navigation labels' : 'Expand navigation labels'}
          data-tooltip={expanded ? 'Collapse navigation labels' : 'Expand navigation labels'}
          onClick={toggle}
        >
          <LayoutLeft width={21} height={21} aria-hidden="true" />
          <span className="studio-rail-label">Collapse</span>
        </Button>
        {items(expanded)}
      </nav>
      <div className="studio-mobile-navigation">
        <Button
          variant="ghost"
          ref={triggerRef}
          aria-label="Open mobile commands"
          aria-expanded={mobileOpen}
          type="button"
          onClick={() => {
            setMobileOpen(true);
          }}
        >
          <Menu width={21} height={21} /> Navigation
        </Button>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen} side="left">
          <SheetContent
            className="studio-navigation-sheet"
            finalFocus={() => triggerRef.current}
            motion={{ duration: 220, fastDuration: 200, ease: [0.16, 1, 0.3, 1] }}
          >
            <SheetTitle className="sr-only">Studio navigation</SheetTitle>
            <SheetDescription className="sr-only">
              Open a Studio section or action.
            </SheetDescription>
            <nav
              className="studio-navigation-rail"
              data-expanded="true"
              aria-label={t('nav.label')}
            >
              <div className="studio-rail-brand">
                <Logo isGenerating={props.isGenerating} />
              </div>
              <Button variant="ghost" onClick={closeMobile}>
                Close navigation
              </Button>
              {items(true)}
              <Button
                variant="ghost"
                onClick={() =>
                  run(() =>
                    document
                      .querySelector<HTMLTextAreaElement>('[aria-label="Prompt input"]')
                      ?.focus(),
                  )
                }
              >
                <ChatBubble width={21} height={21} /> Compose
              </Button>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
