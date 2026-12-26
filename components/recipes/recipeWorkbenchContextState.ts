import type { UseCatalogResult } from '../../hooks/useCatalogPage';
import type { EditableStudioSettings } from '../../packages/shared/src/studioSettings';
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../../types';
export type CanvasCompareChrome = {
  showReference: boolean;
  toggle: () => void;
} | null;

export type WorkflowPrompt = {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
};

export type WorkflowAction = { execute: () => void; disabled: boolean };

/** The short form of a provider block, and the Settings step that fixes it. */
export type GenerateBlockFix = { short: string; action: 'signIn' | 'addKey' | 'setUp' | null };

/** The open workflow's prompt, kept outside React state so typing re-renders only its readers. */
export type WorkflowPromptStore = {
  get: () => WorkflowPrompt | null;
  subscribe: (listener: () => void) => () => void;
  publish: (prompt: WorkflowPrompt | null) => void;
  /** Show the typed value now, then hand it to the workflow, so a keystroke is one commit. */
  change: (value: string) => void;
};

export function createWorkflowPromptStore(): WorkflowPromptStore {
  let current: WorkflowPrompt | null = null;
  const listeners = new Set<() => void>();
  const set = (next: WorkflowPrompt | null) => {
    current = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    publish: (next) => {
      if (
        next &&
        current &&
        next.value === current.value &&
        next.label === current.label &&
        next.placeholder === current.placeholder
      )
        return;
      set(next);
    },
    change: (value) => {
      if (!current) return;
      const { onChange } = current;
      if (value !== current.value) set({ ...current, value });
      onChange(value);
    },
  };
}

export const RecipeWorkbenchResultsContext = createContext<{
  results?: ReactNode;
  latestResultId?: string;
} | null>(null);

export const RecipeWorkbenchContext = createContext<{
  controls: HTMLElement | null;
  action: HTMLElement | null;
  overlay: HTMLElement | null;
  sidePanel: HTMLElement | null;
  compare: CanvasCompareChrome;
  setCompare: (compare: CanvasCompareChrome) => void;
  history?: UseCatalogResult;
  /** Where the result stage puts its thumbnails, and how its toolbar toggle moves them. */
  thumbnails?: {
    position: EditableStudioSettings['createThumbnailPosition'];
    setPosition: (position: EditableStudioSettings['createThumbnailPosition']) => void;
  };
  results?: ReactNode;
  latestResultId?: string;
  imageActions?: {
    workspaceId: string;
    onLoadConfig: (config: ImageGenerationConfig, options?: { imageId?: string }) => void;
    onRegenerate: (config: ImageGenerationConfig) => void;
    onEdit?: (image: GeneratedImageWithConfig) => void;
    onDelete: (id: string) => void;
  };
  promptStore: WorkflowPromptStore;
  primaryAction?: WorkflowAction | null;
  setPrimaryAction?: (action: WorkflowAction | null) => void;
  workflowIssue?: string | null;
  setWorkflowIssue?: (issue: string | null) => void;
  /** Why the selected provider cannot run this workflow; set by the context-only composer. */
  generateBlock?: string | null;
  generateBlockFix?: GenerateBlockFix | null;
  setGenerateBlock?: (message: string | null, fix?: GenerateBlockFix | null) => void;
  stylesOpen?: boolean;
  catalogExpanded?: boolean;
  /** A workflow with its own editor in the stage claims room for it while it is mounted. */
  claimEditorRoom?: () => () => void;
  openStyles?: (expanded?: boolean) => void;
  closeStyles?: () => void;
  compactControls?: HTMLElement | null;
  /** The Workflow tab hosts the composer footer while it shares a column with Prompt. */
  workflowFooterHost?: HTMLElement | null;
  /** True when CreateWorkspace mounts a dedicated portal host so controls do not flash inline. */
  hasControlsHost?: boolean;
  hasCompactControlsHost?: boolean;
}>({
  controls: null,
  action: null,
  overlay: null,
  sidePanel: null,
  compare: null,
  setCompare: () => {},
  promptStore: createWorkflowPromptStore(),
});

export function useWorkflowPromptState(): WorkflowPrompt | null {
  const { promptStore } = useContext(RecipeWorkbenchContext);
  return useSyncExternalStore(promptStore.subscribe, promptStore.get);
}
