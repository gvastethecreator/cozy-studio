import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { IconX as Close } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { LibraryFilterChip } from './LibraryActiveFilters';
import { useT } from '../lib/i18n';
import { tagChipProps } from '../lib/tagColor';
import { formatCatalogSearchTag, parseCatalogSearch } from '../packages/shared/src';

const SEARCH_COMMIT_DELAY_MS = 250;

const joinQuery = (text: string, tags: string[]) =>
  [text, ...tags.map(formatCatalogSearchTag)].filter(Boolean).join(' ');

/**
 * The Library's search field. Typing stays local and commits after a pause or on Enter, so a key
 * is not a URL change and a catalog request. A tag becomes a chip on Space or Enter; Backspace in
 * an empty field takes the last chip away. A query that changes from outside (back/forward, the
 * Tags menu, Clear) replaces both.
 */
export function LibrarySearchField({
  query,
  tagColors,
  extraChips,
  onCommit,
  onRemoveChip,
}: {
  query: string;
  tagColors?: ReadonlyMap<string, string | null>;
  /** Active filters that no key of the toolbar names. */
  extraChips: LibraryFilterChip[];
  onCommit: (query: string) => void;
  onRemoveChip: (chip: LibraryFilterChip) => void;
}) {
  const { t } = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  // The last query this field committed or adopted, so its own commit is no outside change.
  const [seen, setSeen] = useState(query);
  const [tags, setTags] = useState(() => parseCatalogSearch(query).tags);
  const [text, setText] = useState(() => parseCatalogSearch(query).text);
  if (query !== seen) {
    const next = parseCatalogSearch(query);
    setSeen(query);
    setTags(next.tags);
    setText(next.text);
  }
  const commit = (nextText: string, nextTags: string[]) => {
    const next = joinQuery(nextText.trim(), nextTags);
    if (next === seen) return;
    setSeen(next);
    onCommit(next);
  };
  /** Turns the finished tags of the text into chips. */
  const accept = (nextText: string) => {
    const parsed = parseCatalogSearch(nextText);
    if (parsed.tags.length === 0) {
      commit(nextText, tags);
      return;
    }
    const merged = [...new Set([...tags, ...parsed.tags])];
    setTags(merged);
    setText(parsed.text);
    commit(parsed.text, merged);
  };
  const removeTag = (tag: string) => {
    const next = tags.filter((other) => other !== tag);
    setTags(next);
    commit(text, next);
    inputRef.current?.focus();
  };
  const commitPending = useEffectEvent(() => commit(text, tags));
  useEffect(() => {
    const timer = setTimeout(commitPending, SEARCH_COMMIT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const chips = tags.length + extraChips.length;
  return (
    <div
      className="library-search studio-well"
      data-chips={chips > 0 ? '' : undefined}
      onPointerDown={(event) => {
        // The whole field is the target, also around the chips.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        inputRef.current?.focus();
      }}
    >
      {tags.map((tag) => (
        <SearchChip
          key={tag}
          label={formatCatalogSearchTag(tag)}
          color={tagColors?.get(tag)}
          onRemove={() => removeTag(tag)}
        />
      ))}
      {extraChips.map((chip) => (
        <SearchChip key={chip.id} label={chip.label} onRemove={() => onRemoveChip(chip)} />
      ))}
      <Input
        ref={inputRef}
        type="search"
        aria-label={t('library.search')}
        placeholder={chips > 0 ? t('library.searchMore') : t('library.searchPlaceholder')}
        data-tooltip={t('library.searchHint')}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          if (/\s$/u.test(next) && parseCatalogSearch(next).tags.length > 0) {
            accept(next);
            return;
          }
          setText(next);
          // Clearing the field shows every match at once.
          if (!next) commit(next, tags);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') accept(text);
          else if (event.key === 'Backspace' && !text && tags.length > 0)
            removeTag(tags[tags.length - 1]!);
        }}
        onBlur={() => accept(text)}
      />
    </div>
  );
}

function SearchChip({
  label,
  color,
  onRemove,
}: {
  label: string;
  color?: string | null;
  onRemove: () => void;
}) {
  const { t } = useT();
  return (
    <Button
      variant="secondary"
      size="sm"
      type="button"
      aria-label={t('library.filters.remove', { filter: label })}
      data-tooltip={t('library.filters.remove', { filter: label })}
      onClick={onRemove}
      className="library-search-chip"
      {...tagChipProps(color)}
    >
      <span className="truncate">{label}</span>
      <Close aria-hidden="true" />
    </Button>
  );
}
