// UI language. en.ts is the source dictionary; es.ts must have every key (typecheck fails if not).
// main.tsx sets the saved language before mount, and Settings sets it again after a save.
// Never route model prompts, style pack content, preset names or user data through t().
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { StudioLanguage } from '../../packages/shared/src/studioSettings';
import { en, type Dictionary, type MessageKey, type PluralForms } from './en';
import { es } from './es';

const DICTIONARIES: Record<StudioLanguage, Dictionary> = { en, es };

/**
 * Keys an optional module adds to `t()` when its code loads. The module augments
 * this interface with its keys and registers its dictionaries with `registerModuleMessages`.
 */
// oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
export interface ModuleMessages {}
export type TranslationKey = MessageKey | keyof ModuleMessages;

type ModuleDictionary = Readonly<Record<string, string | PluralForms>>;
type ModuleMessageLoader = (language: StudioLanguage) => Promise<ModuleDictionary>;

const moduleMessages: Record<StudioLanguage, Record<string, string | PluralForms>> = {
  en: {},
  es: {},
};
const moduleLoaders = new Map<string, ModuleMessageLoader>();
const moduleLoads = new Map<string, Promise<void>>();
const loadedModules = new Set<string>();

const LANGUAGE_STORAGE_KEY = 'cozy-studio-language';

let activeLanguage: StudioLanguage = 'en';
const listeners = new Set<() => void>();

export function getLanguage(): StudioLanguage {
  return activeLanguage;
}

export function browserLanguage(languages: readonly string[]): StudioLanguage {
  for (const tag of languages) {
    const base = tag.split('-')[0]?.toLowerCase();
    if (base === 'en' || base === 'es') return base;
  }
  return 'en';
}

/** The last language of this browser, for the texts that come before the settings, or without them. */
export function restoreLanguage() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private windows.
  }
  setLanguage(saved === 'en' || saved === 'es' ? saved : browserLanguage(navigator.languages));
}

/** Anything but a known language (an older backend sends none) falls back to English. */
export function setLanguage(language: StudioLanguage | undefined) {
  const next = language === 'es' ? 'es' : 'en';
  if (next === activeLanguage) return;
  activeLanguage = next;
  document.documentElement.lang = next;
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    // Private windows can refuse storage; the settings still hold the language.
  }
  notify();
  // Registered modules fetch the new language; until it arrives they show the one they have.
  for (const id of moduleLoaders.keys()) void loadModuleMessages(id, next).catch(() => undefined);
}

function notify() {
  for (const listener of listeners) listener();
}

/**
 * Adds an optional module's texts to `t()` and loads the active language. Later language changes
 * load that language too. Resolves when the texts are in; calling it again reuses the load.
 */
export function registerModuleMessages(id: string, loader: ModuleMessageLoader): Promise<void> {
  if (!moduleLoaders.has(id)) moduleLoaders.set(id, loader);
  return loadModuleMessages(id, activeLanguage);
}

function loadModuleMessages(id: string, language: StudioLanguage): Promise<void> {
  const loadKey = `${id}:${language}`;
  const pending = moduleLoads.get(loadKey);
  if (pending) return pending;
  const loader = moduleLoaders.get(id);
  if (!loader) return Promise.resolve();
  const load = loader(language).then(
    (messages) => {
      Object.assign(moduleMessages[language], messages);
      loadedModules.add(loadKey);
      if (language === activeLanguage) notify();
    },
    (error: unknown) => {
      moduleLoads.delete(loadKey); // a failed chunk load can be retried
      throw error;
    },
  );
  moduleLoads.set(loadKey, load);
  return load;
}

/**
 * True when a view can show its module texts. Texts that came with the view's code are ready in its
 * first frame, so it never opens empty; otherwise this loads them. `ids` and `register` must not
 * change between renders.
 */
export function useModuleMessagesReady(ids: readonly string[], register: () => Promise<unknown>) {
  const [ready, setReady] = useState(() =>
    ids.every((id) => loadedModules.has(`${id}:${activeLanguage}`)),
  );
  useEffect(() => {
    if (ready) return;
    let cancelled = false;
    // Without its texts the view still opens, with the ones it has.
    void register().finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, register]);
  return ready;
}

function lookup(key: TranslationKey): string | PluralForms | undefined {
  return (
    (DICTIONARIES[activeLanguage] as Partial<Record<string, string | PluralForms>>)[key] ??
    moduleMessages[activeLanguage][key] ??
    moduleMessages.en[key] ??
    moduleMessages.es[key]
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

type Params = Record<string, string | number>;

function interpolate(template: string, params: Params | undefined) {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? formatParam(name, params[name]) : match,
  );
}

/** Texts write `{percent}` without the sign: the language decides its place and space. */
function formatParam(name: string, value: string | number) {
  if (typeof value !== 'number') return value;
  return name === 'percent' ? formatPercent(value) : formatNumber(value);
}

const pluralRulesCache = new Map<string, Intl.PluralRules>();
const numberFormatCache = new Map<string, Intl.NumberFormat>();

function getPluralRules(language: string) {
  let rules = pluralRulesCache.get(language);
  if (!rules) {
    rules = new Intl.PluralRules(language);
    pluralRulesCache.set(language, rules);
  }
  return rules;
}

function getNumberFormat(language: string, options?: Intl.NumberFormatOptions) {
  const key = options ? `${language}:${JSON.stringify(options)}` : language;
  let formatter = numberFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(language, options);
    numberFormatCache.set(key, formatter);
  }
  return formatter;
}

/** Plural entries pick a form from `params.count` with the language's plural rules. */
export function t(key: TranslationKey, params?: Params): string {
  const entry = lookup(key);
  if (entry === undefined) return key; // a module text before its module loaded
  if (typeof entry === 'string') return interpolate(entry, params);
  const count = Number(params?.count ?? 0);
  const form = getPluralRules(activeLanguage).select(count) as keyof typeof entry;
  return interpolate(entry[form] ?? entry.other, params);
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions) {
  return getNumberFormat(activeLanguage, options).format(value);
}

/** A percentage from 0 to 100 with its sign: `62%` in English, `62 %` in Spanish. */
export function formatPercent(value: number, options?: Intl.NumberFormatOptions) {
  return formatNumber(value / 100, { style: 'percent', ...options });
}

/** Date and time, or only the parts named in `options`. */
export function formatDateTime(
  value: string | number | Date,
  options?: Intl.DateTimeFormatOptions,
) {
  return new Date(value).toLocaleString(activeLanguage, options);
}

export function formatDate(value: string | number | Date, options?: Intl.DateTimeFormatOptions) {
  return new Date(value).toLocaleDateString(activeLanguage, options);
}

export function formatTime(value: string | number | Date, options?: Intl.DateTimeFormatOptions) {
  return new Date(value).toLocaleTimeString(activeLanguage, options);
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

function bytesText(bytes: number, step: number) {
  let value = bytes;
  let unit = 0;
  while (value >= step && unit < BYTE_UNITS.length - 1) {
    value /= step;
    unit += 1;
  }
  return `${formatNumber(value, { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${BYTE_UNITS[unit]}`;
}

/** Binary multiples with the common KB/MB labels. Whole bytes below 1 KB, one decimal above. */
export function formatBytes(bytes: number) {
  return bytesText(bytes, 1024);
}

/** Decimal multiples, as model hosts state the size of a download (1.6 GB). */
export function formatDecimalBytes(bytes: number) {
  return bytesText(bytes, 1000);
}

const I18N = {
  t,
  formatNumber,
  formatPercent,
  formatDateTime,
  formatDate,
  formatTime,
  formatBytes,
};

/** Re-renders the caller when the language changes. */
export function useT() {
  const language = useSyncExternalStore(subscribe, getLanguage, getLanguage);
  return { ...I18N, language };
}
