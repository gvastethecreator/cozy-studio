#!/usr/bin/env bun
/**
 * The animated "what's new" scenes of a release. `release/showcase/` is the source: one
 * `manifest.json` and one `<scene id>.svg` per scene. `showcase.json` is built from it: the app
 * bundles that file and a release publishes it.
 *
 *   bun run release:showcase         builds showcase.json from the folder
 *   bun run release:showcase:check   fails, with one line per fault, when the showcase is not fit to
 *                                    ship; also writes a film strip to .scratch/showcase-film/
 *
 * Both read the files with the same validator that the app uses (`parseUpdateShowcase`).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { version as packageVersion } from '../package.json';
import {
  compareStudioVersions,
  isStableStudioVersion,
} from '../packages/shared/src/repositoryUpdates';
import {
  parseUpdateShowcase,
  showcaseImageUrl,
  showcaseText,
  type UpdateShowcase,
} from '../packages/shared/src/updateShowcase';
import type { ShowcaseThemeName } from '../packages/shared/src/updateShowcaseSvg';

const ROOT = process.cwd();
// `--dir` and `--package-version` let a sample folder be checked; the release gate uses the defaults.
const option = (name: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
export const SHOWCASE_DIR = path.resolve(option('dir') ?? path.join(ROOT, 'release', 'showcase'));
const PACKAGE_VERSION = option('package-version') ?? packageVersion;
const FILM_DIR = path.join(ROOT, '.scratch', 'showcase-film');
const REQUIRED_LANGUAGES = ['en', 'es'] as const;
const SCENE_ID = /^[a-z][a-z0-9-]{0,39}$/;

/** A still and a final pose may differ by this share of the pixels. */
const LAST_FRAME_LIMIT = 0.001;
/** A scene that paints fewer pixels than this share of the picture is blank. */
const BLANK_LIMIT = 0.005;
const MOMENTS = [0.06, 0.2, 0.36, 0.52, 0.72, 0.9];
const FRAME_WIDTH = 640;
const FRAME_HEIGHT = 400;
/** The slowest scene plus this long is enough for any animation to rest. */
const SETTLE_MS = 600;

type Theme = Record<ShowcaseThemeName, string> & { background: string };
// Close to Studio's light and dark surfaces. The check needs a fixed, plain palette, not the app's.
const THEMES: Record<'light' | 'dark', Theme> = {
  light: {
    ink: 'rgb(10 10 10)',
    muted: 'rgb(89 86 79)',
    accent: 'rgb(139 108 255)',
    on: 'rgb(0 0 0)',
    'accent-ink': 'rgb(55 47 96)',
    tint: 'rgb(221 217 247)',
    pop: 'rgb(251 249 244)',
    well: 'rgb(232 228 220)',
    line: 'rgb(219 214 205)',
    background: 'rgb(244 240 233)',
  },
  dark: {
    ink: 'rgb(250 250 250)',
    muted: 'rgb(171 171 171)',
    accent: 'rgb(139 108 255)',
    on: 'rgb(0 0 0)',
    'accent-ink': 'rgb(202 196 255)',
    tint: 'rgb(36 33 58)',
    pop: 'rgb(44 44 44)',
    well: 'rgb(62 62 62)',
    line: 'rgb(52 52 52)',
    background: 'rgb(30 30 30)',
  },
};

interface Assembled {
  /** The text of showcase.json that the folder builds. */
  json: string;
  /** The version in the manifest, which can be older than the package for a fix release. */
  version: string;
}

type Manifest = { version?: unknown; scenes?: unknown } & Record<string, unknown>;

function readJson(file: string): { ok: true; value: Manifest } | { ok: false; reason: string } {
  if (!existsSync(file)) return { ok: false, reason: `${path.relative(ROOT, file)} is missing` };
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return { ok: false, reason: 'manifest.json is not an object' };
    }
    return { ok: true, value: value as Manifest };
  } catch {
    return { ok: false, reason: 'manifest.json is not valid JSON' };
  }
}

/** Reads the folder and returns the file that it builds, or the reason that it cannot. */
export function assembleShowcase(
  dir = SHOWCASE_DIR,
): { ok: true; built: Assembled } | { ok: false; reason: string } {
  const manifest = readJson(path.join(dir, 'manifest.json'));
  if (!manifest.ok) return manifest;
  const { version, scenes, changes, schema = 1, ...unknown } = manifest.value;
  const extra = Object.keys(unknown)[0];
  if (extra !== undefined) {
    return { ok: false, reason: `manifest.json: unknown key "${extra.slice(0, 40)}"` };
  }
  if (!Array.isArray(scenes)) return { ok: false, reason: 'manifest.json: "scenes" is not a list' };
  const used = new Set<string>();
  const withArt: unknown[] = [];
  for (const scene of scenes) {
    const id = (scene as { id?: unknown } | null)?.id;
    if (typeof id !== 'string' || !SCENE_ID.test(id)) {
      return { ok: false, reason: 'manifest.json: a scene has no valid "id"' };
    }
    const file = path.join(dir, `${id}.svg`);
    if (!existsSync(file)) return { ok: false, reason: `scene "${id}": ${id}.svg is missing` };
    used.add(`${id}.svg`);
    withArt.push({ ...(scene as object), svg: readFileSync(file, 'utf8') });
  }
  for (const name of readdirSync(dir)) {
    if (name.endsWith('.svg') && !used.has(name)) {
      return { ok: false, reason: `${name} belongs to no scene in manifest.json` };
    }
  }
  const body: Record<string, unknown> = { schema, version, scenes: withArt };
  if (changes !== undefined) body.changes = changes;
  return {
    ok: true,
    built: { json: `${JSON.stringify(body, null, 2)}\n`, version: String(version) },
  };
}

/**
 * The version rule: a fix release or a prerelease may keep an older manifest; a minor or major
 * release needs its own.
 */
export function versionProblem(manifestVersion: string, packageVer: string): string | null {
  if (!isStableStudioVersion(manifestVersion)) {
    return `manifest version "${String(manifestVersion).slice(0, 20)}" is not a stable x.y.z version`;
  }
  if (manifestVersion === packageVer) return null;
  // A prerelease attaches no scenes (release.yml), so its manifest may stay older or be for the
  // stable version it leads to.
  const [packageCore, prerelease] = packageVer.split('-');
  if (prerelease !== undefined) {
    return compareStudioVersions(manifestVersion, packageCore) > 0
      ? `manifest is for ${manifestVersion}, newer than ${packageCore}`
      : null;
  }
  if (compareStudioVersions(manifestVersion, packageVer) > 0) {
    return `manifest is for ${manifestVersion}, newer than package ${packageVer}`;
  }
  const [mMajor, mMinor] = manifestVersion.split('.');
  const [pMajor, pMinor, pPatch] = packageVer.split('.');
  if (pPatch === '0' || mMajor !== pMajor || mMinor !== pMinor) {
    return `package ${packageVer} is a minor or major release: the manifest is for ${manifestVersion} and must be for ${packageVer}, with scenes or an explicit "scenes": []`;
  }
  return null;
}

function languageProblem(showcase: UpdateShowcase): string | null {
  for (const scene of showcase.scenes) {
    for (const field of ['title', 'text', 'alt'] as const) {
      for (const language of REQUIRED_LANGUAGES) {
        if (!Object.hasOwn(scene[field], language)) {
          return `scene "${scene.id}": ${field} has no "${language}" text`;
        }
      }
    }
  }
  for (const language of REQUIRED_LANGUAGES) {
    if (showcase.changes && !Object.hasOwn(showcase.changes, language)) {
      return `changes have no "${language}" list`;
    }
  }
  return null;
}

/** Checks that need no browser. The first fault only, as one line; null means fit. */
export function findStaticProblem(
  dir = SHOWCASE_DIR,
  packageVer: string = PACKAGE_VERSION,
): { problem: string | null; showcase: UpdateShowcase | null } {
  const assembled = assembleShowcase(dir);
  if (!assembled.ok) return { problem: assembled.reason, showcase: null };
  const { json, version } = assembled.built;
  const wrongVersion = versionProblem(version, packageVer);
  if (wrongVersion) return { problem: wrongVersion, showcase: null };
  const parsed = parseUpdateShowcase(json, version);
  if (!parsed.ok) return { problem: parsed.reason, showcase: null };
  const missing = languageProblem(parsed.showcase);
  if (missing) return { problem: missing, showcase: null };
  const file = path.join(dir, 'showcase.json');
  if (!existsSync(file) || readFileSync(file, 'utf8') !== json) {
    return {
      problem: 'showcase.json is not built from this folder: run "bun run release:showcase"',
      showcase: null,
    };
  }
  return { problem: null, showcase: parsed.showcase };
}

// Rendering -------------------------------------------------------------------------------------

type Page = import('playwright').Page;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function showImage(page: Page, url: string, background: string) {
  await page.setContent(
    `<body style="margin:0;background:${background}"><img width="${FRAME_WIDTH}" height="${FRAME_HEIGHT}" style="display:block" src="${url}"></body>`,
  );
  await page.waitForFunction(() => document.images[0]?.complete === true);
}

/** Share of pixels that differ between two PNGs, and between one PNG and a flat color. */
async function compare(helper: Page, a: string, b: string | null, background: string) {
  return helper.evaluate(
    async ([first, second, flat]) => {
      const load = async (data: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width / shrink);
        canvas.height = Math.round(image.height / shrink);
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      // Two renders of the same pose differ in how the engine smooths text edges when an animation
      // has run. Comparing 8 x 8 averages ignores that and still sees a moved or missing shape.
      const shrink = second ? 8 : 1;
      const one = await load(first!);
      let other: Uint8ClampedArray;
      let tolerance = 20;
      if (second) other = await load(second);
      else {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.fillStyle = flat!;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
        other = new Uint8ClampedArray(one.length);
        for (let i = 0; i < one.length; i += 4) {
          other[i] = r!;
          other[i + 1] = g!;
          other[i + 2] = b!;
          other[i + 3] = 255;
        }
        tolerance = 6;
      }
      let different = 0;
      for (let i = 0; i < one.length; i += 4) {
        if (
          Math.abs(one[i]! - other[i]!) > tolerance ||
          Math.abs(one[i + 1]! - other[i + 1]!) > tolerance ||
          Math.abs(one[i + 2]! - other[i + 2]!) > tolerance
        ) {
          different += 1;
        }
      }
      return different / (one.length / 4);
    },
    [a, b, background] as [string, string | null, string],
  );
}

interface Rendered {
  problems: string[];
  moments: { seconds: number; png: string }[];
  still: string;
}

async function renderScene(
  browser: import('playwright').Browser,
  scene: UpdateShowcase['scenes'][number],
  themeName: 'light' | 'dark',
  language: string,
  font: string,
): Promise<Rendered> {
  const theme = THEMES[themeName];
  const where = `scene "${scene.id}" (${themeName}, ${language})`;
  const context = await browser.newContext({
    viewport: { width: FRAME_WIDTH, height: FRAME_HEIGHT },
    reducedMotion: 'no-preference',
  });
  const problems: string[] = [];
  const requests = new Set<string>();
  context.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith('data:') && !url.startsWith('about:')) requests.add(url.slice(0, 60));
  });
  const page = await context.newPage();
  const helper = await context.newPage();
  const options = { theme, font, language, run: 1 };
  const moments: Rendered['moments'] = [];
  try {
    const colors = { ...theme } as Record<string, string>;
    delete colors.background;
    const themeOnly = colors as Record<ShowcaseThemeName, string>;
    const moving = showcaseImageUrl(scene.svg, { ...options, theme: themeOnly, still: false });
    const started = Date.now();
    await showImage(page, moving, theme.background);
    for (const moment of MOMENTS) {
      const wait = moment * scene.seconds * 1000 - (Date.now() - started);
      if (wait > 0) await sleep(wait);
      const png = (await page.screenshot()).toString('base64');
      moments.push({ seconds: (Date.now() - started) / 1000, png });
    }
    const rest = scene.seconds * 1000 + SETTLE_MS - (Date.now() - started);
    if (rest > 0) await sleep(rest);
    const last = (await page.screenshot()).toString('base64');
    const stillUrl = showcaseImageUrl(scene.svg, { ...options, theme: themeOnly, still: true });
    await showImage(page, stillUrl, theme.background);
    const still = (await page.screenshot()).toString('base64');
    if (requests.size) problems.push(`${where}: makes a request (${[...requests][0]})`);
    const painted = await compare(helper, still, null, theme.background);
    if (painted < BLANK_LIMIT) {
      problems.push(`${where}: blank, only ${(painted * 100).toFixed(2)}% of the picture is drawn`);
    }
    const drift = await compare(helper, last, still, theme.background);
    if (drift > LAST_FRAME_LIMIT) {
      problems.push(
        `${where}: last frame differs from the still version by ${(drift * 100).toFixed(2)}% (limit ${LAST_FRAME_LIMIT * 100}%)`,
      );
    }
    return { problems, moments, still };
  } finally {
    await context.close();
  }
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function writeFilmStrips(
  browser: import('playwright').Browser,
  showcase: UpdateShowcase,
  rendered: Map<string, Rendered>,
) {
  mkdirSync(FILM_DIR, { recursive: true });
  const written: string[] = [];
  for (const themeName of ['light', 'dark'] as const) {
    for (const language of REQUIRED_LANGUAGES) {
      const dark = themeName === 'dark';
      const rows = showcase.scenes
        .map((scene) => {
          const film = rendered.get(`${scene.id}/${themeName}/${language}`)!;
          const cells = [
            ...film.moments.map((m) => [`${m.seconds.toFixed(1)} s`, m.png]),
            ['still', film.still],
          ]
            .map(
              ([label, png]) =>
                `<figure><img src="data:image/png;base64,${png}"><figcaption>${label}</figcaption></figure>`,
            )
            .join('');
          return `<section><div class="t"><h2>${escapeHtml(showcaseText(scene.title, language))}</h2><p>${escapeHtml(showcaseText(scene.text, language))}</p><small>${scene.id} · ${scene.seconds} s</small></div>${cells}</section>`;
        })
        .join('');
      const page = await browser.newPage({ viewport: { width: 2400, height: 400 } });
      await page.setContent(
        `<style>body{margin:0;padding:16px;background:${dark ? '#111' : '#f4f0e9'};color:${dark ? '#eee' : '#111'};font:14px system-ui}
section{display:flex;gap:8px;align-items:flex-start;margin-bottom:16px}.t{width:200px;flex:none}h2{font-size:16px;margin:0 0 6px}p{margin:0 0 6px;opacity:.75}small{opacity:.6}
figure{margin:0}img{width:288px;height:180px;display:block;border-radius:6px}figcaption{font-size:11px;opacity:.7;margin-top:2px}</style>${rows}`,
      );
      await page.waitForFunction(() => [...document.images].every((i) => i.complete));
      const file = path.join(FILM_DIR, `film-${themeName}-${language}.png`);
      await page.screenshot({ path: file, fullPage: true });
      await page.close();
      written.push(file);
    }
  }
  return written;
}

async function renderAll(showcase: UpdateShowcase) {
  const { chromium } = await import('playwright');
  const font = readFileSync(
    path.join(ROOT, 'third-party', 'manrope', 'manrope-latin-wght-normal.woff2'),
  ).toString('base64');
  const browser = await chromium.launch({ headless: true });
  try {
    const jobs = showcase.scenes.flatMap((scene) =>
      (['light', 'dark'] as const).flatMap((theme) =>
        REQUIRED_LANGUAGES.map((language) => ({ scene, theme, language })),
      ),
    );
    const rendered = new Map<string, Rendered>();
    const problems: string[] = [];
    const queue = [...jobs];
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const film = await renderScene(browser, job.scene, job.theme, job.language, font);
        rendered.set(`${job.scene.id}/${job.theme}/${job.language}`, film);
        problems.push(...film.problems);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
    const strips = problems.length === 0 ? await writeFilmStrips(browser, showcase, rendered) : [];
    return { problems: problems.sort(), strips };
  } finally {
    await browser.close();
  }
}

// Command line ----------------------------------------------------------------------------------

async function main() {
  const command = process.argv[2] ?? 'check';
  if (command === 'build') {
    const assembled = assembleShowcase();
    if (!assembled.ok) throw new Error(assembled.reason);
    writeFileSync(path.join(SHOWCASE_DIR, 'showcase.json'), assembled.built.json);
    console.log(`[showcase] built release/showcase/showcase.json for ${assembled.built.version}`);
    return;
  }
  if (command !== 'check') throw new Error('Use "build" or "check".');
  const { problem, showcase } = findStaticProblem();
  if (problem || !showcase) return fail([problem ?? 'the showcase cannot be read']);
  if (showcase.scenes.length === 0) {
    console.log(`[showcase] ok: no scenes for ${showcase.version}`);
    return;
  }
  const { problems, strips } = await renderAll(showcase);
  if (problems.length) return fail(problems);
  console.log(
    `[showcase] ok: ${showcase.scenes.length} scenes for ${showcase.version}, film strips in ${path.relative(ROOT, FILM_DIR)}`,
  );
  for (const strip of strips) console.log(`[showcase]   ${path.relative(ROOT, strip)}`);
}

function fail(problems: string[]) {
  for (const problem of problems) console.error(`[showcase] ${problem}`);
  process.exitCode = 1;
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(`[showcase] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
