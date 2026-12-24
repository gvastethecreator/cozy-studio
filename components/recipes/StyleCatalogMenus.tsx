import { Button } from '@/components/ui/button';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/components/ui/menu';
import {
  IconArrowUpRight,
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconBriefcase,
  IconCopy,
  IconDots,
  IconPackage,
  IconPencil,
  IconPlus,
  IconSettings,
  IconShoppingBag,
  IconStack2,
} from '@tabler/icons-react';
import type { WorkspaceProjectStyles } from './workspaceStyleScope';
import { lookForNextGift } from '../../hooks/useGift';
import { openStore, useStoreLink } from '../../hooks/usePackStore';
import { useT } from '../../lib/i18n';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { getPackIcon } from './stylePackIcons';
import type { StylesBrowserViewModel } from './StylesBrowser';
import { STYLE_RUNTIME_PACK_SUMMARIES } from './stylesData';

type PacksModel = Pick<
  StylesBrowserViewModel,
  'navigateToStyleTab' | 'prefetchStyleTab' | 'projectStyles'
>;

function PackItems({ model }: { model: PacksModel }) {
  const { t } = useT();
  const storeUrl = useStoreLink();
  const { projectPacks } = model.projectStyles;
  const projectIds = new Set(projectPacks.map((pack) => pack.id));
  const items = (packs: WorkspaceProjectStyles['projectPacks']) =>
    packs.map((pack) => (
      <MenuItem
        key={pack.id}
        data-style-pack-item={pack.id}
        onClick={() => model.navigateToStyleTab(pack.id)}
        onPointerEnter={() => model.prefetchStyleTab(pack.id)}
      >
        {getPackIcon(pack.id, 16)}
        <span className="min-w-0 truncate">{pack.cardTitle ?? pack.name}</span>
        <MenuShortcut>{pack.presetCount}</MenuShortcut>
      </MenuItem>
    ));
  return (
    <>
      <div className="style-packs-list custom-scrollbar">
        {items(STYLE_RUNTIME_PACK_SUMMARIES.filter((pack) => !projectIds.has(pack.id)))}
        {projectPacks.length > 0 ? (
          <MenuGroup>
            <MenuLabel>{t('projectStyles.projectPacks')}</MenuLabel>
            {items(projectPacks)}
          </MenuGroup>
        ) : null}
      </div>
      {STYLE_RUNTIME_PACK_SUMMARIES.length > 0 ? <MenuSeparator /> : null}
      <MenuItem onClick={() => openStudioSettings('styles')}>
        <IconSettings />
        {t('styleBrowser.header.managePacks')}
      </MenuItem>
      {storeUrl ? (
        <MenuItem onClick={() => openStore(storeUrl)}>
          <IconShoppingBag />
          {t('store.link.packs')}
          <MenuShortcut>
            <IconArrowUpRight className="size-3.5" aria-hidden="true" />
          </MenuShortcut>
        </MenuItem>
      ) : null}
    </>
  );
}

/** Opens one installed pack, or the pack settings. */
export function StylePacksMenu({ model }: { model: PacksModel }) {
  const { t } = useT();
  return (
    <Menu modal={false} onOpenChange={(open) => void (open && lookForNextGift())}>
      <MenuTrigger
        render={<Button variant="ghost" />}
        type="button"
        className="styles-catalog-text-action"
        data-style-packs-menu
      >
        <IconPackage /> {t('styleBrowser.packs')}
      </MenuTrigger>
      <MenuContent align="end" className="style-packs-menu" aria-label={t('styleBrowser.packs')}>
        <PackItems model={model} />
      </MenuContent>
    </Menu>
  );
}

/** Everything else; the docked panel also keeps the packs and the full view here. */
export function StyleActionsMenu({
  model,
}: {
  model: PacksModel &
    Pick<
      StylesBrowserViewModel,
      | 'standaloneCatalog'
      | 'catalogExpanded'
      | 'openStyleCatalog'
      | 'handleCreateUserStyle'
      | 'handleSaveSelectedStyleBlend'
      | 'canSaveStyleBlend'
      | 'canEditActiveUserStyle'
      | 'handleEditActiveUserStyle'
      | 'handleCloneActiveStyle'
      | 'canCloneActiveStyle'
    >;
}) {
  const { t } = useT();
  const canEdit = model.canEditActiveUserStyle;
  return (
    <Menu modal={false}>
      <MenuTrigger
        render={<Button variant="ghost" size="icon" />}
        type="button"
        aria-label={t('styleBrowser.actions.title')}
        data-tooltip={t('styleBrowser.actions.title')}
        className="style-catalog-icon"
      >
        <IconDots aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" className="w-60" aria-label={t('styleBrowser.actions.title')}>
        <MenuItem onClick={model.handleCreateUserStyle} data-style-create-user-style>
          <IconPlus /> {t('settings.styles.newStyle')}
        </MenuItem>
        <MenuItem
          onClick={model.handleSaveSelectedStyleBlend}
          disabled={!model.canSaveStyleBlend}
          data-style-save-blend
        >
          <IconStack2 /> {t('styleBrowser.actions.saveBlend')}
        </MenuItem>
        <MenuItem
          onClick={canEdit ? model.handleEditActiveUserStyle : model.handleCloneActiveStyle}
          disabled={!canEdit && !model.canCloneActiveStyle}
          data-style-edit-or-clone
        >
          {canEdit ? <IconPencil /> : <IconCopy />}
          {t(canEdit ? 'styleBrowser.actions.edit' : 'styleBrowser.actions.clone')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem onClick={model.projectStyles.openEditor}>
          <IconBriefcase /> {t('projectStyles.edit')}
        </MenuItem>
        {model.standaloneCatalog ? null : (
          <>
            <MenuSub>
              <MenuSubTrigger label={t('styleBrowser.packs')}>
                <IconPackage /> {t('styleBrowser.packs')}
              </MenuSubTrigger>
              <MenuSubContent className="style-packs-menu" aria-label={t('styleBrowser.packs')}>
                <PackItems model={model} />
              </MenuSubContent>
            </MenuSub>
            <MenuItem onClick={() => model.openStyleCatalog(!model.catalogExpanded)}>
              {model.catalogExpanded ? <IconArrowsMinimize /> : <IconArrowsMaximize />}
              {t(
                model.catalogExpanded
                  ? 'styleBrowser.header.dock'
                  : 'styleBrowser.header.expandExplorer',
              )}
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}
