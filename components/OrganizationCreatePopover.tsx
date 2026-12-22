import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MenuItem } from '@/components/ui/menu';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { IconPlus } from '@tabler/icons-react';
import React, { useState } from 'react';
import { useT } from '../lib/i18n';
import { organizeWithUndo } from '../hooks/useCatalogOrganization';
import {
  createCatalogCollection,
  createCatalogTag,
  notifyCatalogOrganizationChanged,
} from '../services/studio-api/catalog';
import { CollectionEmojiPicker, TagColorPicker } from './OrganizationAppearancePicker';

const EMPTY_IMAGE_IDS: string[] = [];

export function OrganizationCreatePopover({
  kind,
  workspaceId,
  imageIds = EMPTY_IMAGE_IDS,
  onCreated,
  inMenu = false,
  iconOnly = false,
  side = 'right',
  align = 'start',
}: {
  kind: 'tag' | 'collection';
  workspaceId: string;
  imageIds?: string[];
  inMenu?: boolean;
  /** A plus with a tooltip, for a header that already names the kind. */
  iconOnly?: boolean;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  onCreated?: (value: { name: string; id?: string }) => void | Promise<void>;
}) {
  const { t } = useT();
  const title = t(kind === 'tag' ? 'library.organize.newTag' : 'library.organize.newCollection');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [appearance, setAppearance] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="organization-create">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            iconOnly ? (
              <Button type="button" variant="ghost" size="icon-sm" data-tooltip={title} />
            ) : inMenu ? (
              <MenuItem closeOnSelect={false} />
            ) : (
              <button type="button" role="menuitem" />
            )
          }
          aria-label={title}
          className={iconOnly ? undefined : 'w-full text-left'}
        >
          {iconOnly ? <IconPlus aria-hidden="true" /> : `＋ ${title}`}
        </PopoverTrigger>
        <PopoverContent
          initialFocus="input"
          aria-label={title}
          side={side}
          align={align}
          className="organization-create-popover w-[min(276px,calc(100vw-2rem))]"
          onKeyDown={(event) => event.stopPropagation()}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (busy || !name.trim()) return;
              setBusy(true);
              setError('');
              void (async () => {
                try {
                  const value =
                    kind === 'tag'
                      ? await createCatalogTag({ workspaceId, name, color: appearance })
                      : await createCatalogCollection({
                          workspaceId,
                          name,
                          emoji: appearance,
                          imageIds: [],
                        });
                  if (kind === 'collection' && imageIds.length)
                    await organizeWithUndo({ workspaceId, imageIds, addToCollection: value.name });
                  setOpen(false);
                  setName('');
                  setAppearance(null);
                  notifyCatalogOrganizationChanged();
                  await onCreated?.(value);
                } catch (cause) {
                  setError(
                    cause instanceof Error ? cause.message : t('library.organize.createError'),
                  );
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            <Input
              aria-label={t(
                kind === 'tag'
                  ? 'library.organize.newTagName'
                  : 'library.organize.newCollectionName',
              )}
              autoFocus
              className="studio-well w-full"
              value={name}
              maxLength={kind === 'tag' ? 64 : 80}
              placeholder={
                kind === 'tag'
                  ? t('library.organize.tagName')
                  : t('library.organize.collectionName')
              }
              onChange={(event) => setName(event.target.value)}
            />
            {kind === 'tag' ? (
              <TagColorPicker value={appearance} onChange={setAppearance} />
            ) : (
              <CollectionEmojiPicker value={appearance} onChange={setAppearance} />
            )}
            <Button variant="default" type="submit" disabled={busy || !name.trim()} className="">
              {busy ? t('library.organize.creating') : t('library.organize.create')}
            </Button>
            {error && <p role="alert">{error}</p>}
          </form>
        </PopoverContent>
      </Popover>
    </div>
  );
}
