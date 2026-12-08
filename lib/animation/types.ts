export const animationEngines = ['css', 'waapi', 'motion', 'gsap', 'animejs'] as const;

export type AnimationEngine = (typeof animationEngines)[number];

/** Each engine's name as the catalog prints it. */
export const ANIMATION_ENGINE_LABELS: Record<AnimationEngine, string> = {
  css: 'CSS',
  waapi: 'WAAPI',
  motion: 'Motion',
  gsap: 'GSAP',
  animejs: 'Anime.js',
};

/** Engines that need their package installed and registered (see `AnimationEngineModule`). */
export type OptionalAnimationEngine = Extract<AnimationEngine, 'motion' | 'gsap' | 'animejs'>;

export interface AnimationEngineCapabilities {
  name: AnimationEngine;
  supportsDeclarativeTransitions: boolean;
  supportsImperativeAnimations: boolean;
  supportsViewportTriggers: boolean;
  supportsSpringPhysics: boolean;
  requiresOptionalDependency: boolean;
}

export const DEFAULT_ANIMATION_ENGINE: AnimationEngine = 'css';
export const FALLBACK_ANIMATION_ENGINE: AnimationEngine = 'css';

const capabilityMap: Record<AnimationEngine, AnimationEngineCapabilities> = {
  css: {
    name: 'css',
    supportsDeclarativeTransitions: true,
    supportsImperativeAnimations: false,
    supportsViewportTriggers: true,
    supportsSpringPhysics: false,
    requiresOptionalDependency: false,
  },
  waapi: {
    name: 'waapi',
    supportsDeclarativeTransitions: false,
    supportsImperativeAnimations: true,
    supportsViewportTriggers: true,
    supportsSpringPhysics: false,
    requiresOptionalDependency: false,
  },
  motion: {
    name: 'motion',
    supportsDeclarativeTransitions: true,
    supportsImperativeAnimations: true,
    supportsViewportTriggers: true,
    supportsSpringPhysics: true,
    requiresOptionalDependency: true,
  },
  gsap: {
    name: 'gsap',
    supportsDeclarativeTransitions: false,
    supportsImperativeAnimations: true,
    supportsViewportTriggers: true,
    supportsSpringPhysics: true,
    requiresOptionalDependency: true,
  },
  animejs: {
    name: 'animejs',
    supportsDeclarativeTransitions: false,
    supportsImperativeAnimations: true,
    supportsViewportTriggers: true,
    supportsSpringPhysics: true,
    requiresOptionalDependency: true,
  },
};

/**
 * Returns the capability matrix for the requested animation engine.
 */
export function getAnimationEngineCapabilities(
  engine: AnimationEngine,
): AnimationEngineCapabilities {
  return capabilityMap[engine];
}

/**
 * Narrows unknown values read from persisted or DOM input to a known engine.
 */
export function isAnimationEngine(value: unknown): value is AnimationEngine {
  return typeof value === 'string' && (animationEngines as readonly string[]).includes(value);
}

/**
 * Narrows engines that require optional runtime dependencies.
 */
export function isOptionalAnimationEngine(
  engine: AnimationEngine,
): engine is OptionalAnimationEngine {
  return engine === 'motion' || engine === 'gsap' || engine === 'animejs';
}
