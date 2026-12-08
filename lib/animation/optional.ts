import { isOptionalAnimationEngine, type OptionalAnimationEngine } from './types';

export type AnimationHandle = {
  cancel?: () => void;
  kill?: () => void;
  pause?: () => void;
  stop?: () => void;
  /** Anime.js: renders the animation at a time in ms, after its delay. */
  seek?: (ms: number) => unknown;
  /** GSAP: renders the tween at a time in seconds, after its delay. */
  time?: (seconds: number) => unknown;
};

export type AnimeRuntime =
  | ((target: Element, options: Record<string, unknown>) => AnimationHandle | null)
  | {
      animate?: (target: Element, options: Record<string, unknown>) => AnimationHandle | null;
      stagger?: unknown;
    };

export type GsapRuntime = {
  fromTo?: (
    target: Element,
    from: Record<string, unknown>,
    to: Record<string, unknown>,
  ) => AnimationHandle | null;
  killTweensOf?: (target: Element) => void;
  set?: (target: Element, vars: Record<string, unknown>) => void;
  to?: (target: Element, vars: Record<string, unknown>) => AnimationHandle | null;
};

export type MotionRuntime = {
  animate?: (
    target: Element,
    keyframes: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) => AnimationHandle | null;
};

/**
 * An engine package the app opted into. The runtime ships CSS and WAAPI only; GSAP, Motion and
 * Anime.js load when the app passes their module to `AnimationProvider` (`engines`), so a CSS-only
 * app never installs or bundles them. Each has a registry item (`animation-engine-gsap`,
 * `animation-engine-motion`, `animation-engine-animejs`) that adds the module and its package.
 */
export interface AnimationEngineModule {
  engine: OptionalAnimationEngine;
  load: () => Promise<unknown>;
}

const engineLoaders = new Map<OptionalAnimationEngine, () => Promise<unknown>>();
const moduleCache = new Map<OptionalAnimationEngine, Promise<unknown>>();
const warnedEngines = new Set<string>();

/** Makes the given engines loadable. Registering an engine again keeps its first loader. */
export function registerAnimationEngines(modules: readonly AnimationEngineModule[]) {
  for (const { engine, load } of modules) {
    if (!engineLoaders.has(engine)) engineLoaders.set(engine, load);
  }
}

/** Whether the app registered the engine's module. */
export function isAnimationEngineRegistered(engine: OptionalAnimationEngine) {
  return engineLoaders.has(engine);
}

export async function loadAnimationEnginePackage(
  engine: OptionalAnimationEngine,
): Promise<unknown> {
  const cached = moduleCache.get(engine);
  if (cached) return cached;
  const loader = engineLoaders.get(engine);
  // An engine that is not registered stays uncached, so a later registration can still load it.
  if (!loader) return null;
  const pending = loader().catch(() => null);
  moduleCache.set(engine, pending);
  return pending;
}

export async function loadGsapRuntime(): Promise<GsapRuntime | null> {
  const module = await loadAnimationEnginePackage('gsap');
  if (!module || typeof module !== 'object') {
    return null;
  }

  const candidate =
    (module as { gsap?: unknown }).gsap ??
    (module as { default?: { gsap?: unknown } }).default?.gsap ??
    (module as { default?: unknown }).default ??
    module;

  return candidate && typeof candidate === 'object' && 'to' in candidate
    ? (candidate as GsapRuntime)
    : null;
}

export async function loadMotionRuntime(): Promise<MotionRuntime | null> {
  const module = await loadAnimationEnginePackage('motion');
  if (!module || typeof module !== 'object') {
    return null;
  }

  const candidate =
    (module as { animate?: unknown }).animate ??
    (module as { default?: { animate?: unknown } }).default?.animate;

  return typeof candidate === 'function'
    ? { animate: candidate as NonNullable<MotionRuntime['animate']> }
    : null;
}

export async function loadAnimeRuntime(): Promise<AnimeRuntime | null> {
  const module = await loadAnimationEnginePackage('animejs');
  if (!module) {
    return null;
  }

  if (typeof module === 'function') {
    return module as AnimeRuntime;
  }

  if (typeof module === 'object') {
    const objectModule = module as {
      animate?: unknown;
      stagger?: unknown;
      default?: unknown;
    };

    if (objectModule.animate || objectModule.stagger) {
      return objectModule as AnimeRuntime;
    }

    if (typeof objectModule.default === 'function') {
      return objectModule.default as AnimeRuntime;
    }

    if (objectModule.default && typeof objectModule.default === 'object') {
      return objectModule.default as AnimeRuntime;
    }
  }

  return null;
}

export function warnMissingAnimationEngineDependency(engine: string, fallbackEngine = 'css') {
  if (!isOptionalAnimationEngine(engine as OptionalAnimationEngine) || warnedEngines.has(engine)) {
    return;
  }

  warnedEngines.add(engine);

  if (typeof console === 'undefined') {
    return;
  }

  // eslint-disable-next-line no-console -- Missing optional engines are a developer-facing diagnostic.
  console.warn(
    `[customUI] The animation engine "${engine}" is not installed. Add the animation-engine-${engine} registry item and pass its module to AnimationProvider \`engines\`. Falling back to "${fallbackEngine}".`,
  );
}
