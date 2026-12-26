import { WorkflowInstructionEditor } from '../prompt/PromptEditor';
import type { PixelScope } from '../../lib/workflowEdit';
import type { Attachment } from '../../types';
import { enabledView } from '../../lib/codeExtensionState';
import type { ExtensionWorkflowClaim } from '../../lib/workflowExtensions';
import { restoredWorkflowGuide, workflowPixelScope } from '../../lib/workflowSources';
import { extensionNavigation } from './extensionNavigation';
import * as React from 'react';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import * as ReactDom from 'react-dom';
import * as ReactDomClient from 'react-dom/client';
import {
  IconAlertTriangleFilled,
  IconCheck,
  IconPhotoOff,
  IconPuzzleFilled,
  IconRefresh,
  IconScissors,
  IconSparklesFilled,
  IconTagsFilled,
  IconTrashFilled,
  IconX,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CozyLoader } from '../CozyMascot';
import { RecipeLayout } from '../recipes/RecipeLayout';
import { RecipeReferencePreview } from '../recipes/RecipeReferencePreview';
import { RecipeResults } from '../recipes/RecipeWorkbenchContext';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/select';
import { getLanguage } from '../../lib/i18n';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { listHelpers, readHelper, readHelperContext } from '../../services/studio-api/helpers';
import type {
  CodeExtensionListItem,
  ExtensionControlDropdownProps,
  ExtensionHostIcon,
  ExtensionWorkflowViewProps,
  ExtensionUiDefinition,
  ExtensionUiHost,
  ExtensionUiParts,
} from '../../packages/shared/src/extensionApi/api';
import {
  STUDIO_EXTENSION_API_VERSION,
  type ExtensionDockOwner,
} from '../../packages/shared/src/extensionApi/manifest';
import { toStudioAssetUrl } from '../../services/studio-api/assetUrls';
import {
  getCatalogImageDetail,
  notifyCatalogOrganizationChanged,
} from '../../services/studio-api/catalog';
import { authorizeAnalysis, codeExtensionUrl } from '../../services/studio-api/codeExtensions';
import { createExtensionGeneration } from '../../services/studio-api/extensionGeneration';
import { reviewGeneration } from './GenerationReview';
import { requestLibrarySave } from './LibrarySaveDialog';
import { createStudioEventStream } from '../../services/studioEventSource';
import { t } from '../../lib/i18n';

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
  scissors: ({ size = 16 }) => <IconScissors width={size} height={size} aria-hidden="true" />,
};

function Loader({ label }: { label?: string }) {
  return <CozyLoader size={20} role="status" aria-label={label ?? t('library.loading')} />;
}

/** Private to the host kit. Extension views receive only the public view props. */
export const WorkflowSlot = React.createContext<
  | (Omit<React.ComponentProps<typeof RecipeReferencePreview>, 'removeLabel'> & {
      isGenerating: boolean;
      dock?: ExtensionDockOwner;
      upload?: (files: File[]) => void;
      replaceSource?: (file: File) => void;
      sourceImage?: string;
      sourceSlots?: number;
      reviewedAction?: React.ReactNode;
      reviewStatus?: React.ReactNode;
      frameSource?: (frameId?: string, thumbnail?: boolean) => string | undefined;
    })
  | null
>(null);

// Mount inside the error boundary. Unmounting a crashed view must also revoke its readers.
export function WorkflowPixelEditor({
  View,
  viewProps,
  claim: { extension, workflow },
  source,
  reviewEdit,
  reviewSteps,
}: {
  View: React.FC<ExtensionWorkflowViewProps>;
  viewProps: ExtensionWorkflowViewProps;
  claim: ExtensionWorkflowClaim;
  source?: Attachment;
  reviewSteps: (
    scope: PixelScope,
    ...args: Parameters<NonNullable<ExtensionWorkflowViewProps['reviewSteps']>>
  ) => ReturnType<NonNullable<ExtensionWorkflowViewProps['reviewSteps']>>;
  reviewEdit: (
    scope: PixelScope,
    ...args: Parameters<NonNullable<ExtensionWorkflowViewProps['reviewEdit']>>
  ) => Promise<boolean>;
}) {
  const { workspaceId } = viewProps;
  // The localized extension object changes with the language. Only the owner, grants
  // and selected inputs determine the lifetime of the editor's pixel handles.
  const { id, version } = extension;
  const allowed =
    extension.permissions.includes('workflows.contribute') &&
    extension.permissions.includes('workflows.pixels');
  const guide = source && restoredWorkflowGuide(source, { extension, workflow });
  const scope = React.useMemo(() => {
    if (
      !workspaceId ||
      !source ||
      source.isProcessing ||
      source.id.startsWith('mask-') ||
      !workflow.sourcePixels ||
      !allowed
    )
      return undefined;
    const key = `${id}@${version}`;
    const bundle = loaded.get(key);
    return workflowPixelScope(source, guide, workspaceId, () => {
      const owner = enabledView(id);
      return (
        !!bundle &&
        loaded.get(key) === bundle &&
        owner?.version === version &&
        owner.workflows.includes(workflow) &&
        owner.permissions.includes('workflows.contribute') &&
        owner.permissions.includes('workflows.pixels')
      );
    });
  }, [id, version, allowed, workflow, source, guide, workspaceId]);
  React.useLayoutEffect(() => scope?.activate(), [scope]);
  return (
    <View
      {...viewProps}
      sourcePixels={scope?.pixels}
      {...(scope &&
        workflow.reviewedEdit && {
          reviewEdit: (...args) => reviewEdit(scope, ...args),
          ...(workflow.reviewedEdit.steps && {
            reviewSteps: (...args) => reviewSteps(scope, ...args),
          }),
        })}
    />
  );
}

function SourceImage({
  alt,
  className,
  index = 0,
  onError,
  removeLabel,
}: {
  alt: string;
  className?: string;
  index?: number;
  onError?: () => void;
  removeLabel?: string;
}) {
  const slot = React.useContext(WorkflowSlot);
  const [failed, setFailed] = React.useState<string>();
  if (!slot || !Number.isInteger(index) || index < 0 || index >= (slot.sourceSlots ?? 1))
    return null;
  const item = slot.attachments[index];
  const src = index === 0 ? slot.sourceImage : item?.dataUrl || item?.sourceUrl;
  if (!src) return null;
  return (
    <>
      {removeLabel && failed === src ? (
        <span
          role="img"
          aria-label={alt + ' · ' + t('library.card.unavailable')}
          data-tooltip={t('library.card.unavailable')}
          className="grid size-full place-items-center text-muted-foreground"
        >
          <IconPhotoOff aria-hidden size={20} />
        </span>
      ) : (
        <img
          src={src}
          alt={alt}
          className={className}
          draggable={false}
          onLoad={() => setFailed(undefined)}
          onError={() => {
            if (removeLabel) setFailed(src);
            onError?.();
          }}
        />
      )}
      {!!slot.sourceSlots && removeLabel && (
        <Button
          type="button"
          size="icon-sm"
          variant="secondary"
          disabled={slot.isGenerating}
          className="absolute top-1 right-1"
          aria-label={removeLabel}
          onClick={(event) => {
            if (event.isTrusted)
              slot.updateConfig(
                'attachments',
                index === 0 ? [] : slot.attachments.filter((_, i) => i !== index),
              );
          }}
        >
          <IconX aria-hidden="true" size={14} />
        </Button>
      )}
    </>
  );
}

function FrameImage({
  frameId,
  thumbnail,
  alt,
  className,
}: {
  frameId?: string;
  thumbnail?: boolean;
  alt: string;
  className?: string;
}) {
  const src = React.useContext(WorkflowSlot)?.frameSource?.(frameId, thumbnail);
  return src ? <img src={src} alt={alt} className={className} draggable={false} /> : null;
}

function ReferencePreview({ removeLabel }: { removeLabel: string }) {
  const slot = React.useContext(WorkflowSlot);
  if (!slot) return null;
  return (
    <RecipeReferencePreview
      attachments={slot.attachments}
      updateConfig={slot.updateConfig}
      removeLabel={removeLabel}
    />
  );
}

function CreateLayout({
  controls,
  children,
  editorLabel,
}: {
  controls?: React.ReactNode;
  children?: React.ReactNode;
  editorLabel?: string;
}) {
  const slot = React.useContext(WorkflowSlot);
  return (
    <RecipeLayout
      isGenerating={!!slot?.isGenerating}
      bottomDock={controls}
      editorLabel={editorLabel}
    >
      {children}
    </RecipeLayout>
  );
}

function ControlDropdown({
  title,
  value,
  options,
  onSelect,
  tooltip,
  icon,
}: ExtensionControlDropdownProps) {
  const labelId = React.useId();
  const shown = options.find((option) => option.value === value)?.label ?? value;
  const Icon = icon ? ICONS[icon] : null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span
        id={labelId}
        className="pl-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]"
      >
        {title}
      </span>
      <Select<string>
        value={value}
        onValueChange={(next: string | null) => {
          if (next !== null) onSelect(next);
        }}
        items={options}
        modal={false}
      >
        <SelectTrigger
          aria-labelledby={labelId}
          data-tooltip={tooltip ?? shown}
          className="w-full min-w-0 gap-2"
        >
          {Icon ? (
            <span className="shrink-0 text-muted-foreground">
              <Icon size={14} />
            </span>
          ) : null}
          <span className="min-w-0 flex-1 truncate text-left">{shown}</span>
        </SelectTrigger>
        <SelectContent align="start" className="min-w-[190px] max-h-60">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function interpolate(template: string, params?: Record<string, string | number>) {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/**
 * `host.helpers` (API 1.5.0): the same reads as `ctx.helpers`, over Studio's API, for an enabled
 * extension that holds `helpers.read`; any other call rejects with `permission_denied`.
 */
function uiHelpers(extension: CodeExtensionListItem): ExtensionUiHost['helpers'] {
  const granted = extension.state === 'enabled' && extension.permissions.includes('helpers.read');
  const denied = () =>
    Promise.reject(
      Object.assign(new Error('host.helpers needs the helpers.read permission.'), {
        code: 'permission_denied',
      }),
    );
  return {
    match: (context) =>
      granted
        ? listHelpers(context).then(({ matches }) =>
            matches.map(({ brief: _brief, recipes: _recipes, ...match }) => match),
          )
        : denied(),
    get: (id, options) => (granted ? readHelper(id, options?.depth ?? 'brief') : denied()),
    context: (request) => (granted ? readHelperContext(request) : denied()),
  };
}

const usedActions = new WeakSet<Event>();
async function createUiHost(extension: CodeExtensionListItem): Promise<ExtensionUiHost> {
  const dock = extension.workflows.some((workflow) => workflow.composer?.dock)
    ? (await import('./workflowDockKit')).workflowDockKit
    : undefined;
  const messages: Record<'en' | 'es', Record<string, string>> = { en: {}, es: {} };
  const apiFetch = (relativePath: string, init?: RequestInit) =>
    fetch(codeExtensionUrl(extension.id, relativePath), init);
  return {
    apiVersion: STUDIO_EXTENSION_API_VERSION,
    extensionId: extension.id,
    ...extensionNavigation(extension),
    generation: await createExtensionGeneration(extension, reviewGeneration, (event) => {
      if (
        !(event instanceof Event) ||
        !event.isTrusted ||
        !event.currentTarget ||
        usedActions.has(event) ||
        !['click', 'keydown', 'change', 'drop', 'paste'].includes(event.type) ||
        (['click', 'keydown'].includes(event.type) && !navigator.userActivation.isActive)
      )
        throw new Error('A new user action is required.');
      usedActions.add(event);
    }),
    analysis: {
      async authorize(event, input) {
        if (
          !extension.permissions.includes('analysis.run') ||
          !(event instanceof Event) ||
          !event.isTrusted ||
          !['click', 'keydown'].includes(event.type) ||
          !event.currentTarget ||
          usedActions.has(event) ||
          !navigator.userActivation.isActive
        )
          throw new Error('Analysis needs a new user action.');
        usedActions.add(event);
        return authorizeAnalysis(extension.id, input);
      },
    },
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
    catalog: {
      async detail(id) {
        if (!extension.permissions.includes('catalog.read'))
          throw new Error('Needs the catalog.read permission.');
        const image = await getCatalogImageDetail(id);
        const { model } = image;
        return {
          id: image.id,
          model: model
            ? { format: model.format, sizeBytes: model.sizeBytes, stats: model.stats }
            : null,
        };
      },
    },
    library: {
      changed: () => notifyCatalogOrganizationChanged(),
      thumbnail: (thumbnailUrl, maxEdge = 160) =>
        toStudioAssetUrl(thumbnailUrl, { variant: 'thumb', maxEdge }),
      saveResult: (input) => {
        if (!extension.permissions.includes('library.save'))
          return Promise.reject(new Error('Needs the library.save permission.'));
        return requestLibrarySave(extension.id, input as Parameters<typeof requestLibrarySave>[1]);
      },
    },
    ui: {
      Button: Button as never,
      Input: Input as never,
      Loader: Loader as never,
      ControlDropdown: ControlDropdown as never,
      InstructionEditor: WorkflowInstructionEditor as never,
    },
    create: {
      dock,
      Layout: CreateLayout as never,
      ReferencePreview,
      SourceImage,
      FrameImage,
      Results: RecipeResults as never,
    },
    icons: ICONS as never,
    helpers: uiHelpers(extension),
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
    pending = import(/* @vite-ignore */ url).then(async (module: { default?: unknown }) => {
      if (typeof module.default !== 'function')
        throw new Error('The UI entry must export default defineUi(...).');
      return (module.default as ExtensionUiDefinition)(await createUiHost(extension));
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
