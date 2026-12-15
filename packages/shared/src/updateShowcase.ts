import { z } from 'zod';
import { isStableStudioVersion } from './repositoryUpdates';
import {
  checkShowcaseSvg,
  hasHiddenCharacter,
  isPlainShowcaseColor,
  quoteShowcaseInput,
  SHOWCASE_LANGUAGE,
  SHOWCASE_THEME_NAMES,
  utf8Length,
  type ShowcaseThemeName,
} from './updateShowcaseSvg';

/**
 * The animated "what's new" scenes of one release, as one JSON file. The release check, the server
 * and the browser all read it with `parseUpdateShowcase`. A file with one bad part is rejected whole.
 */
export const UPDATE_SHOWCASE_SCHEMA = 1;

export const UPDATE_SHOWCASE_LIMITS = {
  bytes: 256 * 1024,
  scenes: 5,
  languages: 12,
  title: 60,
  text: 160,
  alt: 300,
  change: 240,
  changesPerGroup: 40,
  fontBytes: 400 * 1024,
} as const;

const LIMITS = UPDATE_SHOWCASE_LIMITS;

/** English is required. `showcaseText` falls back to it when another language is missing. */
export type LocalizedShowcase<T> = { en: T } & Record<string, T>;

const slug = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'must be a short lower-case name');

const plainText = (limit: number) =>
  z
    .string()
    .min(1)
    .max(limit)
    .refine((value) => value.trim() === value && !hasHiddenCharacter(value), {
      message: 'must be plain text on one line',
    });

function localized<T extends z.ZodType>(value: T) {
  return z
    .record(z.string().regex(SHOWCASE_LANGUAGE, 'must be a language code'), value)
    .refine((texts) => Object.hasOwn(texts, 'en'), { message: 'needs English ("en")' })
    .refine((texts) => Object.keys(texts).length <= LIMITS.languages, {
      message: `has more than ${LIMITS.languages} languages`,
    })
    .transform((texts) => texts as LocalizedShowcase<z.output<T>>);
}

const changeGroups = z
  .array(
    z.strictObject({
      kind: z.enum(['new', 'improved', 'fixed']),
      items: z.array(plainText(LIMITS.change)).min(1).max(LIMITS.changesPerGroup),
    }),
  )
  .min(1)
  .max(3)
  .refine((groups) => new Set(groups.map((group) => group.kind)).size === groups.length, {
    message: 'has the same kind twice',
  });

const sceneSchema = z.strictObject({
  id: slug,
  /** A name from Studio's own icons. A reader that does not know it shows a general icon. */
  icon: slug,
  title: localized(plainText(LIMITS.title)),
  text: localized(plainText(LIMITS.text)),
  alt: localized(plainText(LIMITS.alt)),
  /** How long the scene moves. The final pose stays after that. */
  seconds: z.number().min(5).max(8),
  /** The hands-on tour behind "Try it". A reader that does not know it shows no button. */
  tour: slug.optional(),
  svg: z.string(),
});

const showcaseSchema = z.strictObject({
  schema: z.literal(UPDATE_SHOWCASE_SCHEMA),
  version: z.string().refine(isStableStudioVersion, { message: 'must be a stable version' }),
  scenes: z
    .array(sceneSchema)
    .max(LIMITS.scenes)
    .refine((scenes) => new Set(scenes.map((scene) => scene.id)).size === scenes.length, {
      message: 'has the same id twice',
    }),
  /** The translated change list. Without it, the release notes stay the only list. */
  changes: localized(changeGroups).optional(),
});

export type UpdateShowcase = z.output<typeof showcaseSchema>;
export type UpdateShowcaseScene = UpdateShowcase['scenes'][number];
export type UpdateShowcaseChangeGroup = z.output<typeof changeGroups>[number];

export type UpdateShowcaseResult =
  | { ok: true; showcase: UpdateShowcase }
  | { ok: false; reason: string };

/**
 * Reads a showcase file from its JSON text. `version` is the release that the file must belong to.
 * It never throws. The reason is one short line for the release check and the log, not for users.
 */
export function parseUpdateShowcase(json: string, version: string): UpdateShowcaseResult {
  if (json.length > LIMITS.bytes || utf8Length(json) > LIMITS.bytes) {
    return { ok: false, reason: `the file is larger than ${LIMITS.bytes} bytes` };
  }
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'the file is not valid JSON' };
  }
  const parsed = showcaseSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const place = quoteShowcaseInput(issue?.path.map(String).join('.') || 'file');
    // A message can repeat an unknown key from the file, so it is cleaned like any other input.
    const message = (issue?.message ?? 'is not valid').replace(/[^ -~]/g, '?').slice(0, 120);
    return { ok: false, reason: `${place}: ${message}` };
  }
  if (parsed.data.version !== version) {
    return { ok: false, reason: `the file is for ${parsed.data.version}, not for ${version}` };
  }
  for (const scene of parsed.data.scenes) {
    const check = checkShowcaseSvg(scene.svg);
    if (!check.ok) return { ok: false, reason: `scene "${scene.id}": ${check.reason}` };
  }
  return { ok: true, showcase: parsed.data };
}

/** The value for a language, or the English one. */
export function showcaseText<T>(value: LocalizedShowcase<T>, language: string): T {
  return Object.hasOwn(value, language) ? value[language]! : value.en;
}

export interface ShowcaseImageOptions {
  /** Resolved colors of the current theme. A value must be a color without variables. */
  theme: Record<ShowcaseThemeName, string>;
  /** Studio's own font as base64 WOFF2, or null for the system font. */
  font: string | null;
  language: string;
  /** Shows the final pose without motion. */
  still: boolean;
  /** Change this number to start the animation again: a new address restarts the image. */
  run: number;
}

/**
 * Builds the address for an `<img>`. This is the only supported way to show a scene.
 *
 * It is always a `data:` address. An SVG opened in its own tab from a `blob:` address, or from a
 * Studio address, has Studio's origin; from `data:` it has none. Each input is checked again here,
 * so that nothing can leave the style element, and a bad input throws instead of drawing.
 */
export function showcaseImageUrl(svg: string, options: ShowcaseImageOptions): string {
  const check = checkShowcaseSvg(svg);
  if (!check.ok) throw new Error(`Showcase art was rejected: ${check.reason}`);

  const colors = SHOWCASE_THEME_NAMES.map((name) => {
    const value = options.theme[name];
    if (typeof value !== 'string' || !isPlainShowcaseColor(value)) {
      throw new Error(`Showcase theme value "${name}" is not a plain color`);
    }
    return `--${name}:${value}`;
  });
  let css = `svg{${colors.join(';')}}`;

  if (options.font !== null) {
    // "d09GMg" is the start of each WOFF2 file in base64.
    if (
      options.font.length > LIMITS.fontBytes ||
      !/^d09GMg[A-Za-z0-9+/]+={0,2}$/.test(options.font)
    ) {
      throw new Error('Showcase font is not base64 WOFF2');
    }
    css += `@font-face{font-family:Studio;src:url(data:font/woff2;base64,${options.font}) format("woff2");font-weight:100 900}`;
  }

  // The codes come from the checked art, so each one is a plain language code.
  const shown = check.languages.includes(options.language) ? options.language : 'en';
  for (const language of check.languages) {
    if (language !== shown) css += `.t-${language}{display:none!important}`;
  }
  if (options.still) css += '*{animation:none!important}';
  if (!Number.isSafeInteger(options.run)) throw new Error('Showcase run must be a whole number');
  css += `/*${options.run}*/`;

  // The check accepts no ">" inside an attribute, so the first one ends the <svg> tag.
  const start = svg.indexOf('>') + 1;
  const image = `${svg.slice(0, start)}<style>${css}</style>${svg.slice(start)}`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image).replace(
    /['()]/g,
    (character) => `%${character.charCodeAt(0).toString(16)}`,
  )}`;
}
