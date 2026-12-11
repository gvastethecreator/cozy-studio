import { Button } from '@/components/ui/button';
import { IconChevronLeft as ChevronLeft } from '@tabler/icons-react';
import React from 'react';

import type { StyleTabId } from './styleTabRouting';
import { StyleNavigationTree } from './StyleNavigationTree';

export type StyleTheme = { color: string; bg: string; border: string; text: string };

export interface StyleRecipeNavigationItem {
  id: string;
  label: string;
  caption: string;
  countLabel: string;
  tabId: StyleTabId;
  theme: StyleTheme;
  icon: React.ReactNode;
}

export interface StyleRecipeNavigationSection {
  id: string;
  title: string;
  items: StyleRecipeNavigationItem[];
}

export interface StyleRecipeNavigationPanelProps {
  sections: StyleRecipeNavigationSection[];
  activeTabId: StyleTabId;
  categories: readonly { id: string; label: string; count: string }[];
  activeCategory: string | null;
  onOpen: (tabId: StyleTabId) => void;
  onChooseCategory: (category: string) => void;
  onClose: () => void;
}

export function StyleRecipeNavigationPanel({
  sections,
  activeTabId,
  categories,
  activeCategory,
  onOpen,
  onChooseCategory,
  onClose,
}: StyleRecipeNavigationPanelProps) {
  return (
    <aside data-style-detail-navigation className="hidden min-h-0 min-w-0 lg:block">
      <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--studio-panel-raised)] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[color:var(--wb-line)] px-3">
          <div className="min-w-0">
            <p className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              Style Map
            </p>
          </div>
          <Button
            variant="ghost"
            type="button"
            onClick={onClose}
            data-style-detail-navigation-toggle
            aria-label="Hide style map"
            data-tooltip="Hide style map"
            className="flex size-[30px] min-h-0 min-w-0 shrink-0 items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <ChevronLeft width={14} height={14} />
          </Button>
        </div>
        <StyleNavigationTree
          label="Style packs and categories"
          selectedId={activeCategory ? 'category:' + activeCategory : activeTabId}
          defaultExpandedDepth={1}
          nodes={sections
            .filter((section) => section.items.length > 0)
            .map((section) => ({
              id: section.id,
              label: section.title,
              count: String(section.items.length),
              children: section.items.map((item) => ({
                id: item.tabId,
                label: item.label,
                count: item.countLabel,
                icon: item.icon,
                onActivate: () => onOpen(item.tabId),
                children:
                  item.tabId === activeTabId
                    ? categories.map((category) => ({
                        id: 'category:' + category.id,
                        label: category.label,
                        count: category.count,
                        onActivate: () => onChooseCategory(category.id),
                      }))
                    : undefined,
              })),
            }))}
        />
      </div>
    </aside>
  );
}
