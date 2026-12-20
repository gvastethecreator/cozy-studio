import { lazy, Suspense } from 'react';
import type {
  CodeExtensionListItem,
  ExtensionStyle,
  ExtensionUiHost,
} from '../../packages/shared/src/extensionApi/api';
import { addToastToStore } from '../../contexts/toastStore';
import { requestStudioOpen } from '../../hooks/useStudioOpenRequest';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { enabledView, extensionHash } from '../../lib/codeExtensionState';
import { offerStyleDraft } from '../../lib/styleDraftHandoff';
import { t, useT } from '../../lib/i18n';
import { CozyLoader } from '../CozyMascot';

const Search = lazy(() =>
  import('../recipes/StylePresetCatalogSearchSurface').then((module) => ({
    default: module.StylePresetCatalogSearchSurface,
  })),
);

function Picker({
  onPick,
  onClose,
}: {
  onPick: (style: ExtensionStyle) => void;
  onClose: () => void;
}) {
  const dialog = useDialogFocus(true, onClose, undefined, 'input[type="search"], input');
  const { t } = useT();
  const pick = (style: ExtensionStyle) => {
    onPick(style);
    onClose();
  };
  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-label={t('styleCatalog.title')}
      tabIndex={-1}
      className="studio-modal studio-scrim fixed inset-0 p-0 sm:p-6"
    >
      <div className="studio-dialog relative z-10 mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden">
        <Suspense
          fallback={<CozyLoader size={24} role="status" aria-label={t('styleCatalog.title')} />}
        >
          <Search onClose={onClose} onApplyPreset={pick} onSelectPreset={pick} />
        </Suspense>
      </div>
    </dialog>
  );
}

export function extensionNavigation(
  extension: CodeExtensionListItem,
): Pick<ExtensionUiHost, 'styles' | 'open'> {
  const { id } = extension;
  function current() {
    const item = enabledView(id);
    if (!item || item.version !== extension.version) throw new Error('Extension is not active');
    return item;
  }
  return {
    open(input) {
      const item = current();
      switch (input.kind) {
        case 'view': {
          const hash = extensionHash(id, input.link);
          if (input.newTab) window.open(hash, '_blank', 'noopener,noreferrer');
          else window.location.hash = hash;
          return true;
        }
        case 'jobs':
          window.location.hash = '#jobs';
          return true;
        case 'toast':
          addToastToStore(input.message, input.tone);
          return true;
        case 'batch':
        case 'style':
        case 'styles':
          return requestStudioOpen(input);
        case 'create':
          if (input.referenceIds.length && !item.permissions.includes('catalog.read')) return false;
          return requestStudioOpen({ ...input, referenceUrls: [] });
        case 'compare':
        case 'image':
        case 'variation':
          return item.permissions.includes('catalog.read') && requestStudioOpen(input);
        default:
          return false;
      }
    },
    styles: {
      Picker,
      async search(query) {
        current();
        const {
          loadStylePresetCatalogSearchIndex,
          STYLE_PRESET_CATALOG_SEARCH_PACK_SUMMARIES: packs,
        } = await import('../recipes/stylePresetCatalogSearchData');
        const { searchStylePresetCatalogIndex } = await import('../recipes/stylePresetManifests');
        const index = await loadStylePresetCatalogSearchIndex(packs.map((pack) => pack.id));
        return searchStylePresetCatalogIndex(index, { query });
      },
      async directions(packId, presetId) {
        current();
        const { loadStyleRuntimePack } = await import('../recipes/stylesData');
        const { serializeWorkflowStyle } = await import('../recipes/stylePromptText');
        const preset = (await loadStyleRuntimePack(packId))?.presets.find(
          (entry) => entry.id === presetId,
        );
        return preset ? serializeWorkflowStyle(preset) : '';
      },
      draft({ data, returnTo, ...draft }) {
        const item = current();
        const hash = extensionHash(id, returnTo);
        offerStyleDraft(
          {
            ...draft,
            source: { kind: 'extension', data: { ...data, extensionId: id } },
            returnTo: {
              label: t('styleDraft.returnTo', { name: item.title }),
              run: () => {
                if (enabledView(id)) window.location.hash = hash;
                else addToastToStore(t('extensions.view.off', { name: item.title }), 'warning');
              },
            },
          },
          {},
        );
        requestStudioOpen({ kind: 'styles' });
      },
    },
  };
}
