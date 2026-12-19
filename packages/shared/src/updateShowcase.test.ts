import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseUpdateShowcase, showcaseImageUrl, showcaseText } from './updateShowcase';

const goodArt = ['wildcards', 'local-workflows', 'similarity'].map((name) =>
  readFileSync(new URL(`./updateShowcase.fixtures/${name}.svg`, import.meta.url), 'utf8'),
);

const OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">';
const art = (body: string) => `${OPEN}${body}</svg>`;
const css = (text: string, body = '<g class="a"/>') => art(`<style>${text}</style>${body}`);
const spin = '@keyframes k{to{transform:rotate(9deg)}}';
const picture = '<rect width="640" height="400"/>';

function showcase(svg: string[], changes: Record<string, unknown> = {}) {
  return JSON.stringify({
    schema: 1,
    version: '1.2.0',
    scenes: svg.map((source, index) => ({
      id: `scene-${index}`,
      icon: 'sparkles',
      title: { en: 'A title', es: 'Un título' },
      text: { en: 'One sentence.' },
      alt: { en: 'What the picture shows.' },
      seconds: 6,
      svg: source,
    })),
    changes: { en: [{ kind: 'new', items: ['A <b>plain</b> change & more'] }] },
    ...changes,
  });
}

function nestedUse(levels: number) {
  let body = `<symbol id="s0">${picture}</symbol>`;
  for (let level = 1; level <= levels; level++) {
    body += `<symbol id="s${level}">${`<use href="#s${level - 1}"/>`.repeat(8)}</symbol>`;
  }
  return art(`${body}<use href="#s${levels}"/>`);
}

/** Name, art, and a part of the reason, so that each sample fails for its own fault. */
const hostileArt: Array<[string, string, string]> = [
  // Markup that a browser would run, load or read in another way
  ['script', art('<script>1</script>'), 'element "script"'],
  ['script in capitals', art('<SCRIPT/>'), 'element "SCRIPT"'],
  ['prefixed script', art('<s:script/>'), 'element'],
  ['other namespace', art('<g xmlns="http://www.w3.org/1999/xhtml"/>'), 'attribute "xmlns"'],
  ['other root namespace', art('').replace('2000/svg', '1999/xhtml'), 'value'],
  ['no namespace', '<svg viewBox="0 0 640 400"></svg>', 'namespace'],
  ['emoji in text', art('<text>\u{1F600}W</text>'), 'emoji'],
  ['flag in text', art('<text>\u{1F1E9}\u{1F1EA}</text>'), 'emoji'],
  ['keycap in text', art('<text>1\uFE0F\u20E3</text>'), 'emoji'],
  ['skin tone in text', art('<text>\u{1F44D}\u{1F3FD}</text>'), 'emoji'],
  ['joined emoji', art('<text>\u{1F468}\u200D\u{1F469}</text>'), 'hidden'],
  ['entity emoji', art('<text>&#x1F600;</text>'), '"&"'],
  ['space after the namespace', art('').replace('2000/svg', '2000/svg '), 'spaces around'],
  ['space after an id', art('<g id="a "/>'), 'spaces around'],
  ['self-closing root', `${OPEN.slice(0, -1)}/>`, 'no content'],
  ['event handler', art('<rect onload="x"/>'), 'attribute "onload"'],
  ['frame content', art('<foreignObject/>'), 'element "foreignObject"'],
  ['image', art('<image href="//x.test"/>'), 'element "image"'],
  ['link', art('<a href="#x"/>'), 'element'],
  ['SMIL', art('<set/>'), 'element'],
  ['nested svg', art('<svg/>'), '<svg> inside <svg>'],
  ['doctype entity', `<!DOCTYPE svg [<!ENTITY x "y">]>${art('')}`, 'must start with'],
  ['XML declaration', `<?xml version="1.0"?>${art('')}`, 'must start with'],
  ['byte order mark', `\uFEFF${art('')}`, 'hidden'],
  ['comment', art('<!-- x -->'), 'comments'],
  ['CDATA', art('<style><![CDATA[x]]></style>'), 'comments'],
  ['entity', art('<use href="&#x68;ttps://x.test"/>'), '"&"'],
  ['duplicate attribute', art('<g id="a" id="b"/>'), 'exists twice'],
  ['duplicate id', art('<g id="a"/><g id="a"/>'), 'exists twice'],
  ['single quotes', art("<g id='a'/>"), 'attribute near'],
  ['unclosed element', `${OPEN}<g>`, 'not closed'],
  ['crossed elements', art('<g><text></g></text>'), 'closing tag'],
  ['second root', `${art('')}<svg/>`, 'content after'],
  ['loose text', art('x'), 'outside a text element'],
  ['right-to-left override', art('<text>\u202Etxt</text>'), 'hidden'],
  ['lone surrogate', art('<text>\uD800</text>'), 'hidden'],
  // Links
  ['outside use', art('<use href="https://x.test/#a"/>'), 'must point to an id'],
  ['prefixed link', art('<use xlink:href="#a"/>'), 'attribute'],
  ['outside paint', art('<rect fill="url(https://x.test/#a)"/>'), 'color'],
  ['quoted paint', art('<rect fill="url(\'#a\')"/>'), 'color'],
  ['paint with fallback', art('<rect fill="url(#a) url(//x.test)"/>'), 'color'],
  ['missing target', art('<rect fill="url(#a)"/>'), 'does not point to'],
  ['wrong target', art('<g id="a"/><use href="#a"/>'), 'does not point to'],
  ['use in clip', art('<clipPath id="a"><use href="#b"/></clipPath>'), 'inside <clipPath>'],
  [
    'mask in mask',
    art(`<mask id="a"><rect mask="url(#b)"/></mask><mask id="b">${picture}</mask>`),
    'mask inside <mask>',
  ],
  // CSS
  ['import', css('@import "//x.test";{}'), 'CSS rule'],
  ['font file', css('@font-face{src:url(//x.test)}'), 'CSS rule'],
  ['media rule', css('@media all{.a{fill:none}}'), 'CSS rule'],
  ['CSS url', css('.a{fill:url(//x.test)}'), 'color'],
  ['CSS escape', css('.a{fill:\\75rl(//x.test)}'), '"\\"'],
  ['CSS comment', css('.a{fi/**/ll:none}'), 'CSS property'],
  ['CSS in capitals', css('.a{FILL:none}'), 'CSS property'],
  ['nested rule', css('.a{.b{fill:none}}'), 'not closed'],
  ['wide selector', css('*{fill:none}'), 'CSS selector'],
  ['attribute selector', css('[id]{fill:none}'), 'CSS selector'],
  ['string with a brace', css(".a{offset-path:path('}.b{x:')}"), 'offset-path'],
  ['new theme value', css('.a{--ink:1}'), 'cannot be set'],
  ['growing variable', css('.a{--b:var(--a) var(--a)}'), 'is not a number'],
  ['unknown variable', css('.a{fill:var(--zz)}'), 'has no value'],
  ['url in a style attribute', art('<g style="fill:url(//x.test)"/>'), 'color'],
  ['other property', css('.a{display:none}'), 'CSS property'],
  // Motion that does not end, or that the still version cannot stop
  ['endless animation', css(`${spin}.a{animation:k 1s infinite}`), 'animation value'],
  ['endless name', css('@keyframes INFINITE{}'), 'CSS rule'],
  ['many repeats', css(`${spin}.a{animation:k 1s 99}`), 'is not a number'],
  ['long with repeats', css(`${spin}.a{animation:k 3s 4}`), 'repeats included'],
  ['duration by itself', css('.a{animation-duration:99s}'), 'CSS property'],
  ['important animation', css(`${spin}.a{animation:k 1s!important}`), '!important'],
  [
    'many animations',
    css(`${spin}.a{animation:${Array(5).fill('k 1s').join()}}`),
    'animations in one rule',
  ],
  // Size and cost
  ['too many bytes', art(`<text>${'x'.repeat(62_000)}</text>`), 'larger than'],
  ['too many elements', art('<g/>'.repeat(600)), 'too many elements'],
  ['deep nesting', art('<g>'.repeat(16) + '</g>'.repeat(16)), 'nested elements'],
  ['nested use', nestedUse(8), '<use> inside <symbol>'],
  [
    'use of a full symbol',
    art(`<symbol id="a">${'<g/>'.repeat(40)}</symbol>${'<use href="#a"/>'.repeat(60)}`),
    'drawn elements',
  ],
  [
    'many uses',
    art(`<symbol id="a"><g/></symbol>${'<use href="#a"/>'.repeat(65)}`),
    '<use> elements',
  ],
  [
    'many filters',
    art([1, 2, 3, 4, 5].map((id) => `<filter id="a${id}"><feOffset/></filter>`).join('')),
    'too many filters',
  ],
  [
    'filter in user units',
    art('<filter id="a" width="9999"><feOffset/></filter>'),
    'needs the unit %',
  ],
  ['huge blur', art('<filter id="a"><feGaussianBlur stdDeviation="999"/></filter>'), 'number'],
  [
    'stacked filters',
    art(
      `<filter id="a"><feGaussianBlur stdDeviation="20"/></filter>${'<g filter="url(#a)">'.repeat(9)}${picture}${'</g>'.repeat(9)}`,
    ),
    'drawn area',
  ],
  [
    'filters on small shapes',
    art(
      `<filter id="a"><feOffset/></filter>${'<rect width="1" height="1" filter="url(#a)"/>'.repeat(25)}`,
    ),
    'drawn filter steps',
  ],
  ['many layers', art(picture.repeat(301)), 'drawn area'],
  ['stacked scales', art('<g transform="scale(4)">'.repeat(2) + '</g>'.repeat(2)), 'scales'],
  ['scales in CSS', css('.a{--s:4;transform:scale(var(--s)) scale(var(--s))}'), 'scales multiply'],
  [
    'hidden scale',
    art('<symbol id="a" viewBox="0 0 1 1"><g/></symbol><use href="#a" width="640" height="400"/>'),
    'scales multiply',
  ],
  ['tiny dashes', art('<path d="M0 0" stroke-dasharray="0.0001"/>'), 'dash pattern'],
  ['many dashes', art('<path d="M0 0H4000H0H4000" stroke-dasharray="1"/>'), 'drawn dashes'],
  ['huge number', art('<rect width="1e9"/>'), 'is not a number'],
  ['huge path', art(`<path d="M0 0${'h4000'.repeat(2)}"/>`), 'unit area'],
  ['flat arc', art('<path d="M0 0A4000 .001 0 0 1 9 9"/>'), 'arc is too large'],
  ['split number', art('<path d="M0 0L1234567 1"/>'), 'path data near'],
];

const hostileFiles: Array<[string, string, string]> = [
  ['not JSON', '{', 'not valid JSON'],
  ['too many bytes', showcase([], { changes: 'x'.repeat(262_144) }), 'larger than'],
  ['unknown schema', showcase([], { schema: 2 }), '"schema"'],
  ['unknown key', showcase([], { html: '' }), 'html'],
  ['prototype key', showcase([]).replace('{', '{"__proto__":{},'), '__proto__'],
  ['other version', showcase([], { version: '1.2.1' }), 'not for 1.2.0'],
  ['prerelease mismatch', showcase([], { version: '1.2.0-rc.1' }), 'not for 1.2.0'],
  ['six scenes', showcase(Array(6).fill(art(''))), '"scenes"'],
  ['no English', showcase([], { changes: { es: [{ kind: 'new', items: ['x'] }] } }), 'English'],
  [
    'two-line text',
    showcase([], { changes: { en: [{ kind: 'new', items: ['a\nb'] }] } }),
    'plain text',
  ],
  ['one bad scene', showcase([art(''), art('<script/>')]), 'scene "scene-1": element'],
];

const theme = {
  ink: 'oklch(0.985 0 0)',
  muted: '#8a8a8a',
  accent: 'rgb(139 108 255 / 0.9)',
  on: 'white',
  'accent-ink': 'color-mix(in oklab, #8b6cff 40%, oklch(0.985 0 0))',
  tint: 'color(srgb 0.2 0.1 0.4)',
  pop: 'oklch(.215 0 0)',
  well: 'oklch(.28 0 0)',
  line: 'transparent',
};
const image = { theme, font: 'd09GMgABAAAA', language: 'es', still: true, run: 3 };

describe('update showcase', () => {
  it.each(hostileArt)('rejects art: %s', (_name, svg, reason) => {
    expect(parseUpdateShowcase(showcase([svg]), '1.2.0')).toEqual({
      ok: false,
      reason: expect.stringContaining(reason),
    });
  });

  it.each(hostileFiles)('rejects a file: %s', (_name, json, reason) => {
    expect(parseUpdateShowcase(json, '1.2.0')).toEqual({
      ok: false,
      reason: expect.stringContaining(reason),
    });
  });

  it('accepts the good scenes and builds an image that its inputs cannot leave', () => {
    const result = parseUpdateShowcase(showcase(goodArt), '1.2.0');
    if (!result.ok) throw new Error(result.reason);
    const [first] = result.showcase.scenes;
    expect(showcaseText(first!.title, 'es')).toBe('Un título');
    expect(showcaseText(first!.title, 'constructor')).toBe('A title');

    const bilingual = art('<g class="t-en"/><g class="t-es"/>');
    const url = showcaseImageUrl(bilingual, image);
    expect(url).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg[^'()<>" ]*$/);
    const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1));
    expect(svg.startsWith(`${OPEN}<style>svg{--ink:oklch(0.985 0 0);`)).toBe(true);
    expect(svg).toContain('.t-en{display:none!important}*{animation:none!important}/*3*/</style>');

    for (const ink of [
      'red}</style><script>',
      'var(--x)',
      'url(//x.test)',
      '#fff;x:y',
      '\\72 ed',
    ]) {
      expect(() => showcaseImageUrl(bilingual, { ...image, theme: { ...theme, ink } })).toThrow(
        'plain color',
      );
    }
    expect(() => showcaseImageUrl(bilingual, { ...image, font: 'd09GMg)}*{' })).toThrow('font');
    expect(() => showcaseImageUrl(bilingual, { ...image, run: Number.NaN })).toThrow('run');
    expect(() => showcaseImageUrl(art('<script/>'), image)).toThrow('rejected');
  });
});
