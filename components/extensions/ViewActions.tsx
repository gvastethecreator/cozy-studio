import { useEffect, useState } from 'react';
import {
  extensionActions,
  runExtensionAction,
  useCodeExtensions,
  useExtensionDock,
  closeExtensionDock,
} from '../../lib/codeExtensionState';
import { extensionIcon } from '../../lib/extensionIcons';
import type {
  CodeExtensionListItem,
  ExtensionViewHandoff,
} from '../../packages/shared/src/extensionApi/api';
import type { ExtensionViewAction } from '../../packages/shared/src/extensionApi/manifest';
import { CATALOG_ORGANIZATION_CHANGED } from '../../services/studio-api/catalog';
import { readExtensionBadge } from '../../services/studio-api/codeExtensions';
import { getLanguage } from '../../lib/i18n';
import { Button } from '../ui/button';

export function ExtensionActionButtons({
  placement,
  context,
  disabled,
  className,
}: {
  placement: ExtensionViewAction['placements'][number];
  context?: Omit<ExtensionViewHandoff, 'id' | 'action'>;
  disabled?: boolean;
  className: string;
}) {
  const extensions = useCodeExtensions();
  const dock = useExtensionDock();
  return extensionActions(extensions, placement).map(({ extension, action, label }) => {
    const Icon = extensionIcon(extension);
    const toggle = placement === 'header' && action.target === 'dock';
    const pressed = toggle && dock?.extensionId === extension.id;
    return (
      <Button
        key={extension.id + ':' + action.id}
        variant={placement === 'header' ? 'secondary' : 'ghost'}
        size="icon"
        type="button"
        disabled={disabled}
        className={className}
        aria-label={label}
        data-tooltip={label}
        aria-pressed={toggle ? pressed : undefined}
        onClick={() =>
          pressed ? closeExtensionDock() : runExtensionAction(extension.id, action.id, context)
        }
      >
        <Icon size={16} aria-hidden="true" />
      </Button>
    );
  });
}

export function useExtensionBadges(extensions: readonly CodeExtensionListItem[]) {
  const [badges, setBadges] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const sources = extensions.filter(
      (item) =>
        item.state === 'enabled' &&
        item.ui &&
        item.imageBadge &&
        item.permissions.includes('catalog.read'),
    );
    if (!sources.length) {
      setBadges((current) => (current.size ? new Map() : current));
      return;
    }
    let controller: AbortController | undefined;
    const refresh = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      void Promise.all(
        sources.map(async (item) => {
          const badge = item.imageBadge!;
          const ids = await readExtensionBadge(item.id, badge.path, signal).catch(() => []);
          return { ids, label: badge.labels[getLanguage()] };
        }),
      ).then((results) => {
        if (signal.aborted) return;
        const next = new Map<string, string>();
        for (const { ids, label } of results)
          for (const id of ids) next.set(id, next.has(id) ? next.get(id) + ' · ' + label : label);
        setBadges(next);
      });
    };
    refresh();
    window.addEventListener(CATALOG_ORGANIZATION_CHANGED, refresh);
    return () => {
      controller?.abort();
      window.removeEventListener(CATALOG_ORGANIZATION_CHANGED, refresh);
    };
  }, [extensions]);
  return badges;
}
