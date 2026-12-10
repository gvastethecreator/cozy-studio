import * as React from 'react';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import * as ReactDom from 'react-dom';
import * as ReactDomClient from 'react-dom/client';
import {
  IconAlertTriangleFilled,
  IconCheck,
  IconPuzzleFilled,
  IconRefresh,
  IconSparklesFilled,
  IconTagsFilled,
  IconTrashFilled,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CozyLoader } from '../CozyMascot';
import { getLanguage } from '../../lib/i18n';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import type {
  CodeExtensionListItem,
  ExtensionHostIcon,
  ExtensionUiDefinition,
  ExtensionUiHost,
  ExtensionUiParts,
} from '../../packages/shared/src/extensionApi/api';
import { STUDIO_EXTENSION_API_VERSION } from '../../packages/shared/src/extensionApi/manifest';
import { toStudioAssetUrl } from '../../services/studio-api/assetUrls';
import { notifyCatalogOrganizationChanged } from '../../services/studio-api/catalog';
import { codeExtensionUrl } from '../../services/studio-api/codeExtensions';
import { createStudioEventStream } from '../../services/studioEventSource';

// The UI side of the extension host (ADR 0016 → Extension API, UI side). Extension bundles import
// React as bare externals; Studio serves shim modules that read the page's own React copy from
// this registry, so hooks and context work in both `vp dev` and production chunks.

declare global {
  // oxlint-disable-next-line no-var
  var __COZY_EXTENSION_HOST__: { modules: Record<string, unknown> } | undefined;
}

function installModuleRegistry() {
  if (globalThis.__COZY_EXTENSION_HOST__) return;
  globalThis.__COZY_EXTENSION_HOST__ = {
    modules: {
      react: React,
      'react/jsx-runtime': ReactJsxRuntime,
      // Extensions ship production bundles; a dev bundle's jsxDEV calls map to jsx.
      'react/jsx-dev-runtime': {
        Fragment: ReactJsxRuntime.Fragment,
        jsxDEV: (type: React.ElementType, props: Record<string, unknown>, key?: React.Key) =>
          ReactJsxRuntime.jsx(type, props, key),
      },
      'react-dom': ReactDom,
      'react-dom/client': ReactDomClient,
    },
  };
}

const ICONS: Record<ExtensionHostIcon, React.ComponentType<{ size?: number }>> = {
  alert: ({ size = 16 }) => (
    <IconAlertTriangleFilled width={size} height={size} aria-hidden="true" />
  ),
  check: ({ size = 16 }) => <IconCheck width={size} height={size} aria-hidden="true" />,
  refresh: ({ size = 16 }) => <IconRefresh width={size} height={size} aria-hidden="true" />,
  puzzle: ({ size = 16 }) => <IconPuzzleFilled width={size} height={size} aria-hidden="true" />,
  tags: ({ size = 16 }) => <IconTagsFilled width={size} height={size} aria-hidden="true" />,
  trash: ({ size = 16 }) => <IconTrashFilled width={size} height={size} aria-hidden="true" />,
  sparkles: ({ size = 16 }) => <IconSparklesFilled width={size} height={size} aria-hidden="true" />,
};

function Loader({ label }: { label?: string }) {
  return <CozyLoader size={20} role="status" aria-label={label ?? 'Loading'} />;
}

function interpolate(template: string, params?: Record<string, string | number>) {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

function createUiHost(extension: CodeExtensionListItem): ExtensionUiHost {
  const messages: Record<'en' | 'es', Record<string, string>> = { en: {}, es: {} };
  const apiFetch = (relativePath: string, init?: RequestInit) =>
    fetch(codeExtensionUrl(extension.id, relativePath), init);
  return {
    apiVersion: STUDIO_EXTENSION_API_VERSION,
    extensionId: extension.id,
    language: getLanguage,
    t: (key, params) =>
      interpolate(messages[getLanguage()][key] ?? messages.en[key] ?? key, params),
    registerMessages(language, dictionary) {
      Object.assign(messages[language], dictionary);
    },
    api: {
      url: (relativePath) => codeExtensionUrl(extension.id, relativePath),
      fetch: apiFetch,
      async json<T>(relativePath: string, init?: RequestInit) {
        const response = await apiFetch(relativePath, init);
        const body = (await response.json().catch(() => null)) as T & { error?: string };
        if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`);
        return body;
      },
    },
    events: {
      subscribe(type, listener) {
        const stream = createStudioEventStream();
        const matches = (eventType: string) =>
          type.endsWith('*') ? eventType.startsWith(type.slice(0, -1)) : eventType === type;
        const off = stream.onEvent?.((event) => {
          if (matches(event.type))
            listener({
              type: event.type,
              payload: event.payload,
              createdAt: event.createdAt ?? new Date().toISOString(),
            });
        });
        return () => {
          off?.();
          stream.close();
        };
      },
    },
    library: {
      changed: () => notifyCatalogOrganizationChanged(),
      thumbnail: (thumbnailUrl, maxEdge = 160) =>
        toStudioAssetUrl(thumbnailUrl, { variant: 'thumb', maxEdge }),
    },
    ui: {
      Button: Button as never,
      Input: Input as never,
      Loader: Loader as never,
    },
    icons: ICONS as never,
    openSettings: () => openStudioSettings('extensions'),
  };
}

const loaded = new Map<string, Promise<ExtensionUiParts>>();

/** Loads an enabled extension's UI bundle once per version and calls its `defineUi`. */
export function loadExtensionUi(extension: CodeExtensionListItem) {
  const key = `${extension.id}@${extension.version}`;
  let pending = loaded.get(key);
  if (!pending) {
    installModuleRegistry();
    const entryFile = extension.ui?.entry.split('/').pop() ?? 'index.js';
    // `?v=` keeps one module per version; a dev rebuild reloads with Reload in the error card.
    const url = `${codeExtensionUrl(extension.id, `ui/${entryFile}`)}?v=${encodeURIComponent(extension.version)}&t=${Date.now()}`;
    pending = import(/* @vite-ignore */ url).then((module: { default?: unknown }) => {
      if (typeof module.default !== 'function')
        throw new Error('The UI entry must export default defineUi(...).');
      return (module.default as ExtensionUiDefinition)(createUiHost(extension));
    });
    pending.catch(() => loaded.delete(key));
    loaded.set(key, pending);
  }
  return pending;
}

/** Forgets a loaded bundle so the next view load fetches it again. */
export function forgetExtensionUi(id: string) {
  for (const key of loaded.keys()) if (key.startsWith(`${id}@`)) loaded.delete(key);
}
