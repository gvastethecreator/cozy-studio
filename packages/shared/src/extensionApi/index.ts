// Extension API v1 contract (ADR 0016). The SDK in cozy-extensions re-exports these types; it never
// defines its own copy. Changes follow semver and need an entry in CHANGELOG.md next to this file.
export * from './api';
export type { RankedStatus, RankedQuery, RankedAction } from '../catalogRanked';
export * from './manifest';
export * from './protocol';
export * from './runtime';
export * from './providerPresets';
export * from './comfyLauncher';
export type * from './images';
export type * from './providers';
