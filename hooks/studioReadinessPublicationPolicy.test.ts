import { describe, expect, it } from 'vitest';

import { createStudioReadinessPublicationPolicy } from './studioReadinessPublicationPolicy';

describe('studioReadinessPublicationPolicy', () => {
  it('uses one publication generation for refresh results and their snapshots', () => {
    const policy = createStudioReadinessPublicationPolicy();
    const passiveRequest = policy.beginRefresh();
    const manualRequest = policy.beginRefresh();

    expect(policy.shouldPublish(manualRequest)).toBe(true);
    expect(policy.shouldPublish(passiveRequest)).toBe(false);
  });

  it('keeps refreshing true until all overlapping refreshes finish', () => {
    const policy = createStudioReadinessPublicationPolicy();
    policy.beginRefresh();
    policy.beginRefresh();

    expect(policy.endRefresh()).toBe(true);
    expect(policy.endRefresh()).toBe(false);
  });
});
