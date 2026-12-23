import { Button } from '@/components/ui/button';
import {
  IconBriefcase,
  IconClock,
  IconHeart,
  IconPlus,
  IconUser,
  IconX,
} from '@tabler/icons-react';
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useT } from '../../lib/i18n';
import { getStyleCollectionIcon } from './styleNavigationPresentation';
import { getPackIcon } from './stylePackIcons';
import { STYLE_RUNTIME_PACK_SUMMARIES } from './stylesData';
import {
  ALL_STYLE_CARDS_TAB_ID,
  ALL_STYLE_CATEGORIES_TAB_ID,
  FAVORITES_PACK_ID,
  getStyleCollectionTabId,
  getStyleFamilyTabId,
} from './styleTabRouting';
import type { StylesBrowserViewModel } from './StylesBrowser';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';
import { WORKSPACE_STYLE_COLLECTION_ID } from './workspaceStyleScope';

const RECENT_TAB_ID = getStyleCollectionTabId('recent');
const WORKSPACE_TAB_ID = getStyleCollectionTabId(WORKSPACE_STYLE_COLLECTION_ID);

/** Wraps in the full view. Docked or narrow, it is one line that scrolls and fades at the edges. */
function ChipRow({
  label,
  activeKey,
  quiet,
  children,
}: {
  label: string;
  activeKey: string;
  quiet?: boolean;
  children: React.ReactNode;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const update = () => {
      row.toggleAttribute('data-more-before', row.scrollLeft > 1);
      row.toggleAttribute(
        'data-more-after',
        row.scrollLeft + row.clientWidth < row.scrollWidth - 1,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    row.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      row.removeEventListener('scroll', update);
    };
  }, [children]);
  useEffect(() => {
    const row = rowRef.current;
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && chip) row.scrollLeft = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
  }, [activeKey]);
  return (
    <div
      ref={rowRef}
      role="group"
      aria-label={label}
      className="style-chips"
      data-quiet={quiet || undefined}
      onWheel={(event) => {
        // A mouse has no sideways wheel.
        if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
      }}
    >
      {children}
    </div>
  );
}

function Chip({
  label,
  count,
  icon,
  active,
  onClick,
  children,
  ...props
}: {
  label: string;
  count?: number | string | null;
  icon?: React.ReactNode;
  active: boolean;
  onClick: () => void;
  children?: React.ReactNode;
} & { [key: `data-${string}`]: string | undefined }) {
  return (
    <Button
      variant="ghost"
      type="button"
      className="style-chip"
      aria-pressed={active}
      onClick={onClick}
      {...props}
    >
      {icon}
      <span>{label}</span>
      {count == null ? null : <span className="style-chip-count">{count}</span>}
      {children}
    </Button>
  );
}

/** What the grid shows: every style, the person's own lists, or one category of the packs. */
export function StyleCatalogChips({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'currentPackId'
    | 'activeStyleFamily'
    | 'activeStyleCollection'
    | 'styleFamilies'
    | 'globalStylePresetCount'
    | 'navigateToStyleTab'
    | 'prefetchStyleTab'
    | 'getStyleTabHash'
    | 'projectStyles'
    | 'workspaceStyleCount'
    | 'styleCategories'
    | 'activeCategory'
    | 'chooseStyleCategory'
  >;
}) {
  const { t } = useT();
  const {
    currentPackId,
    activeStyleFamily,
    activeStyleCollection,
    styleFamilies,
    navigateToStyleTab,
    projectStyles,
    styleCategories,
    activeCategory,
    chooseStyleCategory,
  } = model;
  const tabChip = (
    tabId: string,
    label: string,
    options: { icon?: React.ReactNode; count?: number | null; active?: boolean } = {},
  ) => (
    <Chip
      key={tabId}
      label={label}
      active={currentPackId === tabId}
      onClick={() => navigateToStyleTab(tabId, { keepSearch: true })}
      data-style-tab-url={`#${model.getStyleTabHash(tabId)}`}
      {...options}
    />
  );
  const pack = STYLE_RUNTIME_PACK_SUMMARIES.find(({ id }) => id === currentPackId);
  // A pack, or a collection outside the categories, gets a chip of its own that closes it.
  const opened = pack
    ? {
        label: pack.cardTitle ?? pack.name,
        count: pack.presetCount,
        icon: getPackIcon(pack.id, 15),
      }
    : activeStyleCollection &&
        !activeStyleFamily &&
        currentPackId !== RECENT_TAB_ID &&
        currentPackId !== WORKSPACE_TAB_ID
      ? {
          label: activeStyleCollection.title,
          icon: getStyleCollectionIcon(activeStyleCollection.icon, 15),
        }
      : null;
  const suggestion = projectStyles.collection ? null : projectStyles.suggestion;
  const inside =
    activeStyleFamily && activeStyleFamily.collections.length > 1
      ? activeStyleFamily.title
      : !activeStyleFamily && styleCategories.length > 1 && currentPackId !== RECENT_TAB_ID
        ? (opened?.label ?? t('settings.group.userStyles'))
        : null;

  return (
    <>
      <ChipRow label={t('styleBrowser.chips.label')} activeKey={currentPackId}>
        {tabChip(ALL_STYLE_CARDS_TAB_ID, t('styleBrowser.chips.all'), {
          count: model.globalStylePresetCount,
          active: [ALL_STYLE_CARDS_TAB_ID, ALL_STYLE_CATEGORIES_TAB_ID].includes(currentPackId),
        })}
        {tabChip(RECENT_TAB_ID, t('recentStyles.title'), { icon: <IconClock /> })}
        {tabChip(FAVORITES_PACK_ID, t('styleBrowser.chips.favorites'), { icon: <IconHeart /> })}
        {tabChip(USER_STYLE_PACK_ID, t('settings.group.userStyles'), { icon: <IconUser /> })}
        {projectStyles.collection
          ? tabChip(WORKSPACE_TAB_ID, projectStyles.collection.title, {
              icon: <IconBriefcase />,
              count: model.workspaceStyleCount,
            })
          : null}
        {suggestion ? (
          <Button
            variant="ghost"
            type="button"
            className="style-chip"
            data-tooltip={t('projectStyles.suggestionHint', { pack: suggestion.packName })}
            onClick={projectStyles.openEditor}
          >
            <IconPlus />
            <span>{t('projectStyles.suggest', { pack: suggestion.packName })}</span>
          </Button>
        ) : null}
        {styleFamilies.length > 0 || opened ? (
          <span className="style-chips-divider" aria-hidden="true" />
        ) : null}
        {opened ? (
          <Chip
            {...opened}
            active
            data-style-opened={currentPackId}
            data-tooltip={t('styleBrowser.chips.close', { name: opened.label })}
            onClick={() => navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID, { keepSearch: true })}
          >
            <IconX className="style-chip-close" />
          </Chip>
        ) : null}
        {styleFamilies.map((family) =>
          tabChip(getStyleFamilyTabId(family.id), family.title, {
            count: family.presetIds?.size,
            active: family.id === activeStyleFamily?.id,
          }),
        )}
      </ChipRow>
      {inside ? (
        <ChipRow
          quiet
          label={t('styleBrowser.chips.inside', { name: inside })}
          activeKey={`${currentPackId}:${activeCategory ?? ''}`}
        >
          {activeStyleFamily
            ? activeStyleFamily.collections.map(({ id, title, count }) => {
                const tabId = getStyleCollectionTabId(id);
                const active = currentPackId === tabId;
                return (
                  <Chip
                    key={id}
                    label={title}
                    count={count}
                    active={active}
                    data-style-collection-chip={id}
                    // A second click shows the whole category again.
                    onClick={() =>
                      navigateToStyleTab(
                        active ? getStyleFamilyTabId(activeStyleFamily.id) : tabId,
                        { keepSearch: true },
                      )
                    }
                  />
                );
              })
            : styleCategories.map(({ id, label, count }) => (
                <Chip
                  key={id}
                  label={label}
                  count={count}
                  active={id === activeCategory}
                  data-style-category-chip={id}
                  onClick={() => chooseStyleCategory(id === activeCategory ? null : id)}
                />
              ))}
        </ChipRow>
      ) : null}
    </>
  );
}
