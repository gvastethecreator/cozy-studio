import type { UserStylePreset } from '../../packages/shared/src';
import { toStudioAssetUrl } from '../../services/studio-api/assetUrls';
import type { StyleRuntimePack, StyleRuntimePreset } from './styles/runtimeTypes';

export const USER_STYLE_PACK_ID = 'user_styles';
export const USER_STYLE_PACK_NAME = 'My Styles';
export const USER_STYLE_PACK_DESCRIPTION =
  'Local user-authored styles, saved blends, clones, and assisted drafts.';

export function userStylePresetToRuntimePreset(style: UserStylePreset): StyleRuntimePreset {
  return {
    id: style.id,
    name: style.name,
    category: style.category || 'Custom Styles',
    domain: style.domain ?? 'custom',
    createdAt: style.createdAt,
    updatedAt: style.updatedAt,
    negativePrompt: style.avoidRules.join(', '),
    style: {
      ...style.visualDna,
      creative_brief:
        typeof style.visualDna.creative_brief === 'string'
          ? style.visualDna.creative_brief
          : `${style.name} custom user style.`,
    },
    ui: {
      origin: 'user',
      tags: style.tags,
      supportedTasks: style.supportedTasks,
      source: style.source,
      ...(isLibraryImage(style.assets?.previewImage)
        ? { previewImage: style.assets.previewImage }
        : {}),
      createdAt: style.createdAt,
      updatedAt: style.updatedAt,
    },
  };
}

/** A style's assets are free-form text; only Cozy Library paths are shown as images. */
function isLibraryImage(value: unknown): value is string {
  return typeof value === 'string' && /^\/library\/[^?#]+$/.test(value) && !value.includes('..');
}

/**
 * The card image a user style carries (Prompt Wizard saves the analyzed image), if any. The style
 * keeps the Library path; the URL goes through the Studio server, which the UI may not share.
 */
export function userStylePreviewImage(preset: StyleRuntimePreset): string | undefined {
  const ui = preset.ui as { origin?: unknown; previewImage?: unknown } | undefined;
  return ui?.origin === 'user' && isLibraryImage(ui.previewImage)
    ? toStudioAssetUrl(ui.previewImage, { variant: 'thumb', maxEdge: 480 })
    : undefined;
}

export function createUserStyleRuntimePack(styles: UserStylePreset[]): StyleRuntimePack {
  return {
    id: USER_STYLE_PACK_ID,
    name: USER_STYLE_PACK_NAME,
    description: USER_STYLE_PACK_DESCRIPTION,
    presets: styles.map(userStylePresetToRuntimePreset),
  };
}
