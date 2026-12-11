import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { CORE_HELPER_ID } from '../../../../packages/shared/src/helpers';
import type { HelperSettings } from '../../../../packages/shared/src/studioSettings';
import { createExtensionStore } from '../extensionStore';
import { createHelperIndex } from './index';
import { createPresetFactsReader } from './presetFacts';
import { createExtensionHelperReader } from './sources';

const fixtures = fileURLToPath(new URL('../../test-fixtures/extensions', import.meta.url));
const PACK_HELPER = 'example.pack-a:harbor-ink-briefs';
const applied = { presetIds: ['fixture_pack_a/FPA-001'] };

let dataFolder = '';
afterEach(() => {
  if (dataFolder) rmSync(dataFolder, { recursive: true, force: true });
  dataFolder = '';
});

function writeSkill(name: string, text: string) {
  const dir = path.join(dataFolder, 'Helpers', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'SKILL.md'), text);
}

function setup() {
  dataFolder = mkdtempSync(path.join(os.tmpdir(), 'helpers-'));
  // A plain skill with no Brief is fine for the user; a name that is not its folder, or a body
  // over the token limit, is skipped with a reason and never cut.
  writeSkill(
    'night-markets',
    '---\nname: night-markets\ndescription: Use for night market scenes.\nmetadata:\n  cozy-wildcards: subjects/animals\n---\nLanterns first, then the crowd.\n',
  );
  writeSkill('wrong-folder', '---\nname: other-name\ndescription: x\n---\nBody\n');
  writeSkill('too-long', `---\nname: too-long\ndescription: x\n---\n${'word '.repeat(4_100)}\n`);
  const settings: HelperSettings = { disabled: [], pinned: [] };
  const store = createExtensionStore([fixtures]);
  const index = createHelperIndex({
    readDataFolder: () => dataFolder,
    extensions: createExtensionHelperReader({ store }),
    presets: createPresetFactsReader(store),
    readSettings: () => settings,
  });
  return { index, settings };
}

describe('helper index', () => {
  it('reads user, pack and core helpers and skips what breaks the format', async () => {
    const { index } = setup();
    await index.refresh();
    expect(index.sources().map(({ id, kind, helperCount }) => [id, kind, helperCount])).toEqual([
      ['user', 'user', 1],
      ['example.pack-a', 'pack', 1],
      ['core', 'core', 1],
    ]);
    expect(index.skipped().map((skip) => skip.path)).toEqual([
      'user/too-long',
      'user/wrong-folder',
    ]);
    // The user helper has no Brief: its description stands in.
    const user = await index.read('user:night-markets');
    expect(user).toMatchObject({
      helper: { hasBrief: false },
      text: 'Use for night market scenes.',
    });
  });

  it('matches by preset, then lists, with the generic helper only when nothing else matched', async () => {
    const { index, settings } = setup();
    const styled = await index.match(applied);
    expect(styled.map(({ id, match }) => [id, match.reason])).toEqual([[PACK_HELPER, 'preset']]);
    expect((await index.match({ lists: ['subjects/animals'] })).map(({ id }) => id)).toEqual([
      'user:night-markets',
    ]);
    expect((await index.match({})).map(({ id, match }) => [id, match.reason])).toEqual([
      [CORE_HELPER_ID, 'generic'],
    ]);
    // Pins come first for every caller; a disabled helper never matches and refuses a read.
    settings.pinned = ['user:night-markets'];
    expect((await index.match(applied)).map(({ id, match }) => [id, match.reason])).toEqual([
      ['user:night-markets', 'pinned'],
      [PACK_HELPER, 'preset'],
    ]);
    settings.disabled = [PACK_HELPER];
    expect((await index.match(applied)).map(({ id }) => id)).toEqual(['user:night-markets']);
    await expect(index.read(PACK_HELPER)).rejects.toMatchObject({ code: 'helper_disabled' });
    await expect(index.read('user:missing')).rejects.toMatchObject({ code: 'helper_not_found' });
  });

  it('builds one context block inside the budget: preset notes, Briefs, then bodies', async () => {
    const { index } = setup();
    const small = await index.context({ context: applied, budget: 400 });
    expect(small.tokens).toBeLessThanOrEqual(400);
    expect(small.text).toMatch(/^Style notes:\n- Ink Wash Harbor .*use when quiet coastal scenes/);
    expect(small.included).toEqual([
      expect.objectContaining({ id: PACK_HELPER, depth: 'full', reason: 'preset' }),
    ]);
    expect(small.lists).toEqual(['subjects/harbor-scenes', 'palettes/ink-tones']);
    const tiny = await index.context({ ids: [CORE_HELPER_ID], context: applied, budget: 60 });
    expect(tiny.tokens).toBeLessThanOrEqual(60);
    expect(tiny.left.length).toBeGreaterThan(0);
  });
});
