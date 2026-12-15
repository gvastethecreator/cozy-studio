import bundled from '../release/showcase/showcase.json?raw';
import { version } from '../package.json';
import { parseUpdateShowcase, type UpdateShowcase } from '../packages/shared/src/updateShowcase';

let cached: UpdateShowcase | null | undefined;

/**
 * The scenes that this build ships for its own version, read from `release/showcase/`. It returns
 * null when the file does not belong to this version, is not valid, or has no scenes.
 */
export function bundledUpdateShowcase(): UpdateShowcase | null {
  if (cached === undefined) {
    const result = parseUpdateShowcase(bundled, version);
    cached = result.ok && result.showcase.scenes.length > 0 ? result.showcase : null;
  }
  return cached;
}
