import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { HelperSettings } from '../packages/shared/src/studioSettings';
import type { HelperMatchContext } from '../packages/shared/src/helpers/types';
import { promptTokens } from '../packages/shared/src/wildcards/syntax';
import type { WildcardRankContext } from '../packages/shared/src/wildcards/types';
import { listHelpers, type HelperSuggestion } from '../services/studio-api/helpers';
import {
  getEditableStudioSettings,
  updateEditableStudioSettings,
} from '../services/studio-api/settings';

// Helpers in Create (ADR 0021): the ones that apply to the applied styles, the open workflow and
// the prompt's lists are suggested; the user reads them and pins the ones to keep. Nothing here
// changes a prompt.

const DEFAULT_SETTINGS: HelperSettings = { disabled: [], pinned: [] };
let settingsState: HelperSettings = DEFAULT_SETTINGS;
let settingsRead: Promise<void> | null = null;
const settingsListeners = new Set<() => void>();

export function publishHelperSettings(next: HelperSettings) {
  settingsState = next;
  for (const listener of settingsListeners) listener();
}

/** Settings → Wildcards & helpers; the defaults until the first read. */
export function useHelperSettings(): HelperSettings {
  const value = useSyncExternalStore(
    (listener) => {
      settingsListeners.add(listener);
      return () => settingsListeners.delete(listener);
    },
    () => settingsState,
    () => DEFAULT_SETTINGS,
  );
  useEffect(() => {
    settingsRead ??= getEditableStudioSettings()
      .then((settings) => {
        if (settings.helpers) publishHelperSettings(settings.helpers);
      })
      .catch(() => {
        // A transient read failure (the server still booting) must not hold the defaults forever:
        // the next mount reads again.
        settingsRead = null;
      });
  }, []);
  return value;
}

/** Saves a helper settings change and shares it with every open view. */
export async function saveHelperSettings(patch: Partial<HelperSettings>) {
  const saved = await updateEditableStudioSettings({ helpers: patch });
  if (saved.helpers) publishHelperSettings(saved.helpers);
  return saved.helpers;
}

export function toggleHelperPin(id: string, pinned: boolean) {
  const current = settingsState.pinned.filter((item) => item !== id);
  return saveHelperSettings({ pinned: pinned ? [id, ...current].slice(0, 10) : current });
}

/** What Create's helper button shows, and what `page_state` reports. */
export interface ActiveHelpers {
  matches: HelperSuggestion[];
  /** Pinned and suggested ids, strongest first. */
  ids: string[];
  pinned: string[];
  /** Lists the active helpers recommend: they join "For your styles" in the `@` menu. */
  lists: string[];
}

export interface HelperSuggestions extends ActiveHelpers {
  status: 'loading' | 'ready' | 'failed';
  retry: () => void;
}

const EMPTY: ActiveHelpers = { matches: [], ids: [], pinned: [], lists: [] };
let active: ActiveHelpers = EMPTY;
const activeListeners = new Set<() => void>();

function publishActive(next: ActiveHelpers) {
  active = next;
  for (const listener of activeListeners) listener();
}

/** The helpers Create suggests right now, for `page_state.activeHelpers`. */
export function currentActiveHelpers(): ActiveHelpers {
  return active;
}

export function useActiveHelpers(): ActiveHelpers {
  return useSyncExternalStore(
    (listener) => {
      activeListeners.add(listener);
      return () => activeListeners.delete(listener);
    },
    () => active,
    () => EMPTY,
  );
}

/** Reasons that make a helper "active": a generic fallback or a list match does not. */
const ACTIVE_REASONS = new Set([
  'pinned',
  'workflow-default',
  'preset',
  'category',
  'pack',
  'workflow',
]);

/**
 * Keeps the suggestions for Create's prompt up to date: the applied styles, the open workflow and
 * the lists its tokens name. One read per change, after a short pause.
 */
export function useHelperSuggestions(
  styles: WildcardRankContext | undefined,
  recipeId: string | null | undefined,
  prompt: string,
): HelperSuggestions {
  const settings = useHelperSettings();
  const lists = useMemo(() => {
    if (!prompt.includes('@{')) return [];
    const paths = new Set<string>();
    for (const token of promptTokens(prompt))
      paths.add(token.source ? `${token.source}:${token.path}` : token.path);
    return [...paths].slice(0, 50).sort();
  }, [prompt]);
  const context = useMemo<HelperMatchContext>(
    () => ({
      ...(styles?.presetIds?.length && { presetIds: styles.presetIds }),
      ...(styles?.packIds?.length && { packIds: styles.packIds }),
      ...(styles?.categories?.length && { categories: styles.categories }),
      ...(recipeId && { recipeId }),
      ...(lists.length && { lists }),
    }),
    [lists, recipeId, styles],
  );
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ key: string; status: 'ready' | 'failed' } | null>(null);
  const key = JSON.stringify([context, settings, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      listHelpers(context, controller.signal)
        .then(({ matches }) => {
          if (controller.signal.aborted) return;
          const strong = matches.filter((match) => ACTIVE_REASONS.has(match.match.reason));
          publishActive({
            matches,
            ids: matches.map((match) => match.id),
            pinned: matches
              .filter((match) => match.match.reason === 'pinned')
              .map((match) => match.id),
            lists: [...new Set(strong.flatMap((match) => match.wildcards))].slice(0, 50),
          });
          setSettled({ key, status: 'ready' });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          publishActive(EMPTY);
          setSettled({ key, status: 'failed' });
        });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    // `key` covers the context and the settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return {
    ...useActiveHelpers(),
    status: settled?.key === key ? settled.status : 'loading',
    retry: () => setAttempt((value) => value + 1),
  };
}
