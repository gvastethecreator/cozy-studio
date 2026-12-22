import { describe, expect, it } from 'vitest';

import { BUILT_IN_GENERATION_PROVIDERS } from '../packages/shared/src/generationContracts';

import {
  providerBadgeInfo,
  providerBrandChipLabel,
  providerBrandWellClass,
  providerReadyPillClass,
  subscriptionAuthPillClass,
} from './providerBrand';

describe('provider brand chrome', () => {
  it('gives each built-in provider a distinct well and chip label', () => {
    const wells = BUILT_IN_GENERATION_PROVIDERS.map(providerBrandWellClass);
    expect(new Set(wells).size).toBe(BUILT_IN_GENERATION_PROVIDERS.length);
    expect(wells.some((well) => well.endsWith('-unknown'))).toBe(false);
    expect(providerBrandChipLabel('codex')).toBe('Codex');
    expect(providerBrandChipLabel('antigravity')).toBe('Antigravity');
    expect(providerBrandChipLabel('fal')).toBe('fal.ai');
    expect(providerBrandChipLabel('dry_run')).toBe('Dry run');
    expect(providerBadgeInfo('neon', 'gemini-nano-banana-3').label).toBe('Neon · Nano Banana');
    expect(providerBadgeInfo('neon', 'gpt-image-2').label).toBe('Neon · OpenAI');
    expect(providerBadgeInfo('neon', 'unknown').label).toBe('Neon');
    expect(providerBadgeInfo('openai', 'gpt-image-2').makerId).toBeUndefined();
  });

  it('tints ready and sign-in pills by state, not by wrapping the whole card', () => {
    expect(providerReadyPillClass({ canExecute: true, status: 'not_configured' })).toContain(
      'var(--wb-success)',
    );
    expect(providerReadyPillClass({ canExecute: false, status: 'planned' })).toContain(
      'var(--wb-warning)',
    );
    expect(subscriptionAuthPillClass('logged_in')).toContain('var(--wb-success)');
    expect(subscriptionAuthPillClass('pending')).toContain('var(--wb-info)');
    expect(subscriptionAuthPillClass('refresh_failed')).toContain('var(--wb-danger)');
  });
});
