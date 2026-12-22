import React, { useState } from 'react';
import {
  IconChevronDown as ChevronDown,
  IconColumns3 as LayoutCollage,
  IconLayoutGridFilled as LayoutGrid,
  IconList as LayoutList,
  IconPolaroid as LayoutCards,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/Slider';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import Tooltip from './StudioTooltip';
import { useT } from '../lib/i18n';
import type { MessageKey } from '../lib/i18n/en';
import {
  MAX_THUMBNAIL_SIZE,
  MIN_THUMBNAIL_SIZE,
  THUMBNAIL_SIZE_STEP,
  type ImageGridSortOption,
  type ImageGridViewMode,
} from '../lib/imageGridPresentation';
import type { ImageGridModel } from './ImageGrid';

const SORT_OPTIONS = [
  {
    value: 'deleted_desc',
    labelKey: 'library.sort.deletedDesc',
  },
  {
    value: 'desc',
    labelKey: 'library.sort.newest',
  },
  {
    value: 'asc',
    labelKey: 'library.sort.oldest',
  },
  {
    value: 'prompt',
    labelKey: 'library.sort.prompt',
  },
  {
    value: 'prompt_desc',
    labelKey: 'library.sort.promptDesc',
  },
  {
    value: 'ratio',
    labelKey: 'library.sort.ratio',
  },
  {
    value: 'color',
    labelKey: 'library.sort.color',
  },
  {
    value: 'id',
    labelKey: 'library.sort.id',
  },
] satisfies Array<{
  value: ImageGridSortOption;
  labelKey: MessageKey;
}>;

const VIEW_OPTIONS = [
  {
    value: 'grid',
    labelKey: 'library.view.grid',
    descriptionKey: 'library.view.gridDescription',
    Icon: LayoutGrid,
  },
  {
    value: 'mosaic',
    labelKey: 'library.view.mosaic',
    descriptionKey: 'library.view.mosaicDescription',
    Icon: LayoutCollage,
  },
  {
    value: 'list',
    labelKey: 'library.view.list',
    descriptionKey: 'library.view.listDescription',
    Icon: LayoutList,
  },
  {
    value: 'cards',
    labelKey: 'library.view.cards',
    descriptionKey: 'library.view.cardsDescription',
    Icon: LayoutCards,
  },
] satisfies Array<{
  value: ImageGridViewMode;
  labelKey: MessageKey;
  descriptionKey: MessageKey;
  Icon: React.ElementType<{ size?: number; className?: string }>;
}>;

/** How the images look: the view, their size, their order and what goes with them. */
export function LibraryViewMenu({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const { viewMode, sortOrder, detailsPanel, onDetailsPanelChange } = model;
  const view = VIEW_OPTIONS.find((option) => option.value === viewMode) ?? VIEW_OPTIONS[0];
  const sorts = SORT_OPTIONS.filter((option) => model.isTrash || option.value !== 'deleted_desc');
  const sort = SORT_OPTIONS.find((option) => option.value === sortOrder);
  const title = t('library.tools.view');
  const sortLabel = model.ranked
    ? t('library.similar.relevance')
    : t(sort?.labelKey ?? 'library.sort.newest');
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={`${t(view.labelKey)} · ${sortLabel}`} position="bottom">
        <PopoverTrigger
          render={<Button variant="ghost" size="sm" />}
          type="button"
          aria-label={`${title}: ${t(view.labelKey)}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="library-tool library-filter-key library-view-key"
        >
          <view.Icon size={16} />
          <span className="library-filter-value">{title}</span>
          <ChevronDown aria-hidden="true" className="library-filter-chevron" />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="bottom"
        align="end"
        initialFocus="content"
        aria-label={title}
        className="organization-toolbar-menu library-filter-menu library-view-menu"
      >
        <div role="group" aria-label={title} className="library-view-modes">
          {VIEW_OPTIONS.map(({ value, labelKey, descriptionKey, Icon }) => (
            <Tooltip key={value} content={t(descriptionKey)} position="bottom">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={value === viewMode}
                onClick={() => model.handleViewModeChange(value)}
              >
                <Icon size={18} />
                <span>{t(labelKey)}</span>
              </button>
            </Tooltip>
          ))}
        </div>
        <div className="library-view-rows">
          <ViewRow label={t('library.view.size')}>
            <Slider
              aria-label={t('library.thumbnailSize')}
              min={MIN_THUMBNAIL_SIZE}
              max={MAX_THUMBNAIL_SIZE}
              step={THUMBNAIL_SIZE_STEP}
              value={model.thumbnailSize}
              onValueChange={(next) => model.setThumbnailSize(next)}
            />
          </ViewRow>
          <ViewRow label={t('library.view.sort')}>
            {model.ranked ? (
              <span>{sortLabel}</span>
            ) : (
              <Select<string>
                modal={false}
                value={sortOrder}
                onValueChange={(next: string | null) =>
                  next && model.onLibraryFiltersChange({ sort: next as ImageGridSortOption })
                }
                items={sorts.map((option) => ({
                  value: option.value,
                  label: t(option.labelKey),
                }))}
              >
                <SelectTrigger
                  aria-label={t('library.sortActive', { label: sortLabel })}
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sorts.map((option) => (
                    <SelectItem key={option.value} value={option.value} label={t(option.labelKey)}>
                      {t(option.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </ViewRow>
          {(viewMode === 'grid' || viewMode === 'mosaic') && (
            <ViewRow label={t('library.view.titles')} tip={t('library.view.titlesTip')}>
              <Switch
                size="sm"
                aria-label={t('library.titleMode.label')}
                checked={model.titleMode === 'always'}
                onCheckedChange={(next) => model.setTitleMode(next ? 'always' : 'hover')}
              />
            </ViewRow>
          )}
          {onDetailsPanelChange && (
            <ViewRow label={t('library.panel.toggle')} tip={t('library.panel.toggleTip')}>
              <Switch
                size="sm"
                aria-label={t('library.panel.toggle')}
                checked={detailsPanel}
                onCheckedChange={onDetailsPanelChange}
              />
            </ViewRow>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ViewRow({
  label,
  tip,
  children,
}: {
  label: string;
  tip?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="library-view-row">
      <span data-tooltip={tip}>{label}</span>
      <div>{children}</div>
    </div>
  );
}
