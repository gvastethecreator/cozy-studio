// What a helper match and a context block need from the applied presets: their category and the
// optional `useWhen`, `avoidWhen` and `examples` a pack's runtime file may carry (ADR 0021).
import {
  resolveStylePackExtensions,
  type ExtensionManifest,
} from '../../../../packages/shared/src/extensions';
import { isRecord } from '../../../../packages/shared/src/types';
import type { ExtensionStore } from '../extensionStore';
import type { PresetNote } from './match';

export interface PresetFact extends PresetNote {
  category: string | null;
}

export interface PresetFactsReader {
  /** Facts of `<packId>/<presetId>` ids; an unknown id is left out. */
  read(presetIds: readonly string[]): Promise<PresetFact[]>;
}

const text = (value: unknown, max = 300) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

export function createPresetFactsReader(store: ExtensionStore): PresetFactsReader {
  // Runtime files are large; keep the parsed facts per pack version.
  const cache = new Map<string, Map<string, Omit<PresetFact, 'presetId'>>>();
  async function packFacts(manifest: ExtensionManifest) {
    const key = `${manifest.id}@${manifest.version}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const facts = new Map<string, Omit<PresetFact, 'presetId'>>();
    const buffer = await store.readFile(manifest.id, manifest.files.runtime).catch(() => null);
    let value: unknown = null;
    try {
      value = buffer ? JSON.parse(buffer.toString('utf8')) : null;
    } catch {
      value = null;
    }
    const presets = isRecord(value) && Array.isArray(value.presets) ? value.presets : [];
    for (const preset of presets) {
      if (!isRecord(preset) || typeof preset.id !== 'string') continue;
      facts.set(preset.id, {
        name: text(preset.name, 120),
        category: text(preset.category, 120),
        useWhen: text(preset.useWhen),
        avoidWhen: text(preset.avoidWhen),
        examples: Array.isArray(preset.examples)
          ? preset.examples
              .map((example) => text(example, 120))
              .filter((example): example is string => example !== null)
              .slice(0, 5)
          : [],
      });
    }
    cache.set(key, facts);
    return facts;
  }
  return {
    async read(presetIds) {
      if (!presetIds.length) return [];
      const { extensions } = await store.list();
      const { byPackId } = resolveStylePackExtensions(extensions.map(({ manifest }) => manifest));
      const result: PresetFact[] = [];
      for (const presetId of presetIds) {
        const slash = presetId.lastIndexOf('/');
        const manifest = slash > 0 ? byPackId.get(presetId.slice(0, slash)) : undefined;
        if (!manifest) continue;
        const fact = (await packFacts(manifest)).get(presetId.slice(slash + 1));
        if (fact) result.push({ presetId, ...fact });
      }
      return result;
    },
  };
}
