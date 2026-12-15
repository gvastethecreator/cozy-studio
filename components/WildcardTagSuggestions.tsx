import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { useT } from '../lib/i18n';
import { toImageHashtag } from '../packages/shared/src/catalogTags';
import { hasWildcardSyntax } from '../packages/shared/src/wildcards/syntax';
import { getWildcardList, listWildcardIds } from '../services/studio-api/wildcards';

const PAGE = 16;

/** The user chooses a vocabulary. Suggestions only edit the draft in ImageTagsEditor. */
export default function WildcardTagSuggestions({
  disabled,
  input,
  hasTag,
  onChange,
}: {
  disabled: boolean;
  input: string;
  hasTag: (tag: string) => boolean;
  onChange: (input: string) => void;
}) {
  const { t } = useT();
  const [options, setOptions] = useState<ComboboxOption[] | null>(null);
  const [list, setList] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ tags: string[]; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    // The previous page stays up while the next loads, so Next and Previous keep focus.
    const load = async () => {
      if (!list) {
        const { lists } = await listWildcardIds();
        if (live)
          setOptions(
            lists
              .filter((item) => item.kind === 'list' && item.entryCount)
              .sort((a, b) => Number(!!b.tags) - Number(!!a.tags))
              .map((item) => ({ value: item.id, label: item.id, keywords: [item.title] })),
          );
        return;
      }
      const { entries, total } = await getWildcardList(list, { offset, limit: PAGE });
      if (!live) return;
      const tags = entries.flatMap(({ text }) =>
        hasWildcardSyntax(text) ? [] : (toImageHashtag(text) ?? []),
      );
      setPage({ tags: [...new Set(tags)], total });
    };
    void load().catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [list, offset, retry]);

  const staged = new Set(
    input
      .toLowerCase()
      .normalize('NFC')
      .split(/[\s,]+/u)
      .map((item) => item.replace(/^#/, '')),
  );
  return (
    <div className="space-y-2">
      {options?.length ? (
        <Combobox
          options={options}
          aria-label={t('library.picker.list')}
          placeholder={t('wildcards.browser.search')}
          emptyLabel={t('wildcards.browser.noMatch')}
          clearLabel={t('library.picker.clearList')}
          triggerLabel={t('library.picker.list')}
          value={list}
          onValueChange={(next) => {
            if (next !== list) {
              setPage(null);
              setList(next);
              setOffset(0);
            }
          }}
          disabled={disabled}
          size="sm"
        />
      ) : options ? (
        <p>{t('wildcards.browser.none')}</p>
      ) : null}
      {failed ? (
        <p role="alert">
          {t('library.picker.loadListError')}{' '}
          <Button type="button" size="sm" variant="ghost" onClick={() => setRetry(retry + 1)}>
            {t('library.picker.retry')}
          </Button>
        </p>
      ) : !options || (list && !page) ? (
        <p role="status">{t('library.picker.loading')}</p>
      ) : null}
      {page && (
        <>
          <p className="text-muted-foreground">
            {t(page.tags.length ? 'library.picker.stageTags' : 'library.picker.noTagValues')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {page.tags.map((tag) => {
              const next = input + (input && !/\s$/.test(input) ? ' ' : '') + '#' + tag;
              return (
                <Button
                  key={tag}
                  size="sm"
                  type="button"
                  variant="secondary"
                  className="max-w-full"
                  disabled={disabled || hasTag(tag) || staged.has(tag) || next.length > 2200}
                  onClick={() => onChange(next)}
                >
                  <span className="truncate">#{tag}</span>
                </Button>
              );
            })}
          </div>
          {page.total > PAGE && (
            <div className="flex items-center justify-between">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!offset}
                onClick={() => setOffset(offset - PAGE)}
              >
                {t('library.picker.previous')}
              </Button>
              <span>
                {offset / PAGE + 1} / {Math.ceil(page.total / PAGE)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={offset + PAGE >= page.total}
                onClick={() => setOffset(offset + PAGE)}
              >
                {t('library.picker.next')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
