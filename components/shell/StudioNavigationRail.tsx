import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconBook2Filled as BookStack,
  IconHelpCircleFilled as HelpCircle,
  IconWandFilled as MagicWand,
  IconMenu2 as Menu,
  IconPaletteFilled as Palette,
  IconSparklesFilled as Sparks,
  IconSettingsFilled as Settings,
  IconTrashFilled as Trash,
  IconLayoutSidebarFilled as LayoutLeft,
  IconListDetailsFilled as ListSelect,
  IconHeart as Heart,
  IconMessageCircleFilled as ChatBubble,
  IconPuzzleFilled as Puzzle,
  IconTagsFilled as Tags,
  IconPhotoFilled as Photo,
  IconFoldersFilled as Folders,
  IconFlaskFilled as Flask,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import type { HeaderToolbarProps } from '../HeaderToolbar';
import { wizardTabDropProps } from '../../lib/catalogImageDrag';
import * as promptWizardModule from '../prompt-wizard/module';
import { getLanguage, useT } from '../../lib/i18n';
import Logo from '../Logo';
import { useAnimationEngine } from '../../lib/animation';
import { extensionViewId, useCodeExtensions } from '../../lib/codeExtensionState';
import { openStudioSettings } from '../../lib/studioSettingsDomains';

const RAIL_KEY = 'cozy-studio-navigation-expanded';
// Generic rail icons an extension manifest may name; anything else shows the puzzle piece.
const EXTENSION_RAIL_ICONS: Record<string, typeof Puzzle> = {
  puzzle: Puzzle,
  tags: Tags,
  sparkles: Sparks,
  wand: MagicWand,
  photo: Photo,
  folders: Folders,
  flask: Flask,
  layout: LayoutLeft,
};

export function StudioNavigationRail(props: HeaderToolbarProps & { workspaceOpen: boolean }) {
  const { t } = useT();
  const { reduceMotion, animationEngine } = useAnimationEngine();
  const [expanded, setExpanded] = useState(() => localStorage.getItem(RAIL_KEY) === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [railMoved, setRailMoved] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const codeExtensions = useCodeExtensions();
  const { activeCount, reviewCount } = props.commandCenter.queue;
  const toggle = useCallback(() => {
    setExpanded((previous) => !previous);
    setRailMoved(true);
  }, []);
  useEffect(() => {
    if (!railMoved) return;
    localStorage.setItem(RAIL_KEY, String(expanded));
  }, [expanded, railMoved]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      // "?" opens the getting started guide and its shortcut list, unless a dialog is open.
      if (event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.defaultPrevented || document.querySelector('[aria-modal="true"], dialog[open]'))
          return;
        event.preventDefault();
        openStudioSettings('help', 'gettingStarted');
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== 'b') return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggle]);
  const closeMobile = () => {
    setMobileOpen(false);
    triggerRef.current?.focus();
  };
  const run = (action: () => void) => {
    if (mobileOpen) closeMobile();
    action();
  };
  // Compose opens Create when another view is showing, then focuses its prompt once it mounts.
  const compose = () => {
    if (props.currentView !== 'recipes') props.onViewChange('recipes');
    let attempts = 0;
    const focusPrompt = () => {
      const prompt = document.querySelector<HTMLTextAreaElement>('[aria-label="Prompt input"]');
      if (prompt) {
        props.onOpenChat();
        return;
      }
      if (++attempts < 40) window.setTimeout(focusPrompt, 50);
    };
    focusPrompt();
  };
  const destinations = [
    { id: 'recipes', label: t('nav.create'), name: t('nav.createOpen'), Icon: Sparks },
    { id: 'studio', label: t('nav.library'), name: t('nav.libraryOpen'), Icon: BookStack },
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
  // Enabled code extensions with a rail contribution (ADR 0016), after the built-in destinations.
  const extensionDestinations = codeExtensions
    .filter((extension) => extension.state === 'enabled' && extension.rail && extension.ui)
    .map((extension) => {
      const label = extension.rail?.labels[getLanguage()] ?? extension.title;
      return {
        id: extensionViewId(extension.id),
        label,
        name: t('nav.extensionOpen', { name: label }),
        Icon: EXTENSION_RAIL_ICONS[extension.rail?.icon ?? ''] ?? Puzzle,
      };
    });
  function items(showLabels: boolean) {
    return (
      <>
        <div className="studio-rail-group">
          {[...destinations, ...extensionDestinations].map(({ id, name, label, Icon }) => (
            <Button
              key={id}
              variant="ghost"
              type="button"
              className="studio-rail-item"
              aria-label={name}
              data-tooltip={showLabels ? undefined : label}
              aria-current={
                props.currentView === id && !(id === 'studio' && props.isTrashOpen)
                  ? 'page'
                  : undefined
              }
              onClick={() => run(() => props.onViewChange(id as HeaderToolbarProps['currentView']))}
              {...(id === 'prompt-wizard' ? wizardTabDropProps() : {})}
            >
              <Icon width={21} height={21} aria-hidden="true" />
              <span className="studio-rail-label">{label}</span>
            </Button>
          ))}
        </div>
        <Separator />
        <div className="studio-rail-group">
          {/* One Jobs destination: the full #jobs history. The live Activity panel opens from the status bar. */}
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label={t('nav.jobsOpen', { active: activeCount, review: reviewCount })}
            data-tooltip={
              showLabels
                ? undefined
                : t('nav.jobsTooltip', { active: activeCount, review: reviewCount })
            }
            aria-current={props.currentView === 'jobs' ? 'page' : undefined}
            onClick={() => run(() => props.onViewChange('jobs'))}
          >
            <ListSelect width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">{t('nav.jobs')}</span>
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
            aria-label={t('nav.trashOpen')}
            data-tooltip={showLabels ? undefined : t('nav.trash')}
            aria-current={props.isTrashOpen ? 'page' : undefined}
            onClick={() => run(props.onOpenTrash)}
          >
            <Trash width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">{t('nav.trash')}</span>
            {props.trashCount > 0 && <span className="studio-rail-count">{props.trashCount}</span>}
          </Button>
          {showLabels === expanded && (
            <Button
              variant="ghost"
              className="studio-rail-item"
              type="button"
              aria-expanded={expanded}
              aria-label={expanded ? t('nav.collapseSidebar') : t('nav.expandSidebar')}
              data-tooltip={expanded ? t('nav.collapseSidebarHint') : t('nav.expandSidebarHint')}
              onClick={toggle}
            >
              <LayoutLeft width={21} height={21} aria-hidden="true" />
              <span className="studio-rail-label">{t('nav.collapse')}</span>
            </Button>
          )}
        </div>
        <div className="flex-1" />
        <Separator />
        <div className="studio-rail-group">
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label={t('nav.settingsOpen')}
            data-tooltip={showLabels ? undefined : t('nav.settings')}
            onClick={() => run(props.onOpenSettings)}
          >
            <Settings width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">{t('nav.settings')}</span>
          </Button>
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label={t('nav.helpOpen')}
            data-tooltip={showLabels ? undefined : t('nav.helpTooltip')}
            onClick={() => run(props.onOpenOnboarding)}
          >
            <HelpCircle width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">{t('nav.help')}</span>
          </Button>
          <Button
            variant="ghost"
            className="studio-rail-item"
            type="button"
            aria-label={t('nav.supportOpen')}
            data-tooltip={showLabels ? undefined : t('nav.supportOpen')}
            onClick={() => run(props.onOpenSupport)}
          >
            <Heart width={21} height={21} aria-hidden="true" />
            <span className="studio-rail-label">{t('nav.support')}</span>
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
        {items(expanded)}
      </nav>
      <div className="studio-mobile-navigation">
        <Button
          variant="ghost"
          ref={triggerRef}
          aria-label={t('nav.mobileOpen')}
          aria-expanded={mobileOpen}
          type="button"
          onClick={() => {
            setMobileOpen(true);
          }}
        >
          <Menu width={21} height={21} aria-hidden="true" /> {t('nav.mobileTrigger')}
        </Button>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen} side="left">
          <SheetContent
            className="studio-navigation-sheet"
            finalFocus={() => triggerRef.current}
            motion={{ duration: 220, fastDuration: 200, ease: [0.16, 1, 0.3, 1] }}
          >
            <SheetTitle className="sr-only">{t('nav.label')}</SheetTitle>
            <SheetDescription className="sr-only">{t('nav.mobileDescription')}</SheetDescription>
            <nav
              className="studio-navigation-rail"
              data-expanded="true"
              aria-label={t('nav.label')}
            >
              <div className="studio-rail-brand">
                <Logo isGenerating={props.isGenerating} />
              </div>
              <Button variant="ghost" onClick={closeMobile}>
                {t('nav.mobileClose')}
              </Button>
              {items(true)}
              <Button variant="ghost" onClick={() => run(compose)}>
                <ChatBubble width={21} height={21} aria-hidden="true" /> {t('nav.compose')}
              </Button>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
