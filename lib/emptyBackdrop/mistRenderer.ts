/**
 * Mist backdrop for empty states. This module loads on demand (`components/EmptyState.tsx`), so
 * the startup chunks never carry it.
 *
 * One WebGL context draws every visible empty state: each host gets a small 2D canvas, and one
 * animation loop renders the shader at the host's low resolution and copies the pixels into it.
 * The browser scales the canvas up with CSS, which keeps the cost far below one full-size frame.
 *
 * - The loop runs only while a host is on screen and the page is visible, at 12 fps for page
 *   states and 8 fps for compact ones.
 * - Reduced motion draws one still frame and no loop.
 * - Without WebGL, or after a lost context, the CSS glow in `styles/empty-state.css` stays on.
 */

const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
/**
 * Lengths are in units of the box's smaller side, so every shape gets the same mist. A long box
 * shows it only around its centre (`u` is half of that area) and with less noise inside (`l`), so
 * it stays one soft shape instead of a row of separate dashes. `edge` is the distance to the sides
 * of that area, with round corners and longer ends. The mist ends at least `g` from the sides, and
 * the slow noise `o` only moves that line inward, so no shape and no moment lets it touch a side.
 * The last line adds less than one color level of noise, which hides the steps of a faint gradient.
 */
const FRAGMENT = `precision mediump float;
uniform vec2 r;uniform vec2 b;uniform float t;uniform vec3 c;uniform float k;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*n(p);p=p*2.03+17.1;a*=.5;}return v;}
void main(){float m=min(b.x,b.y);vec2 q=gl_FragCoord.xy/r*b/m;vec2 p=q*2.;float s=t*.018;
float l=smoothstep(2.2,4.,max(b.x,b.y)/m);
vec2 u=min(b/m*.5,vec2(1.9));vec2 d=max((u-abs(q-b/m*.5))*pow(.5/u,vec2(.5+.4*l)),.0001);float edge=d.x*d.y/length(d);
float f=clamp(m*.24,16.,260.)/m;float g=max(.03,2.5*max(b.x/r.x,b.y/r.y)/m);
float o=.65*n(q*1.9+vec2(s*1.4,9.-s))+.35*n(q*4.7+vec2(3.-s*2.,s));
o=mix(o,.3,.75*l);
float e=smoothstep(g,g+f,edge-o*f);
vec2 w=vec2(fbm(p+vec2(s,-s)),fbm(p+vec2(5.2-s,1.3+s)));
float v=fbm(p*1.1+1.8*w+vec2(-s*.7,s*.4));
v=mix(v,.54+.16*(v-.5),l);
float a=smoothstep(.28,.8,v+.1*e-.08)*e*k;
a=max(0.,a+(h(gl_FragCoord.xy)-.5)/255.)*step(.0001,e);gl_FragColor=vec4(c*a,a);}`;

/** The shader clock starts here, so the first frame already shows a formed mist. */
const TIME_OFFSET = 40;
const STRENGTH = { light: 0.16, dark: 0.2 };

interface Profile {
  /** Shader pixels per CSS pixel. */
  scale: number;
  maxPixels: number;
  frameMs: number;
  strength: number;
}

const PROFILES: Record<'page' | 'compact', Profile> = {
  page: { scale: 0.25, maxPixels: 220_000, frameMs: 1000 / 12, strength: 1 },
  compact: { scale: 0.2, maxPixels: 40_000, frameMs: 1000 / 8, strength: 0.75 },
};

/** The smaller side gets at least this many shader pixels, so a flat strip still fades smoothly. */
const MIN_SIDE = 40;

interface Host {
  element: HTMLElement;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D | null;
  profile: Profile;
  color: [number, number, number];
  /** Shader pixels. */
  width: number;
  height: number;
  /** CSS pixels. */
  box: [number, number];
  visible: boolean;
  lastDraw: number;
}

interface Gl {
  gl: WebGLRenderingContext;
  canvas: HTMLCanvasElement;
  resolution: WebGLUniformLocation | null;
  box: WebGLUniformLocation | null;
  time: WebGLUniformLocation | null;
  color: WebGLUniformLocation | null;
  strength: WebGLUniformLocation | null;
}

const hosts = new Map<HTMLElement, Host>();
let shared: Gl | null = null;
let unavailable = false;
let frame = 0;
let dark = false;
const start = performance.now();

let intersection: IntersectionObserver | null = null;
let resize: ResizeObserver | null = null;
let theme: MutationObserver | null = null;
let motionQuery: MediaQueryList | null = null;
let colorProbe: CanvasRenderingContext2D | null = null;

const reducedMotion = () => motionQuery?.matches ?? false;
const now = () => performance.now();
const seconds = (time: number) =>
  reducedMotion() ? TIME_OFFSET : (time - start) / 1000 + TIME_OFFSET;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

function createGl(): Gl | null {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    powerPreference: 'low-power',
  });
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  // One triangle covers the viewport.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.clearColor(0, 0, 0, 0);
  canvas.addEventListener('webglcontextlost', handleContextLost);
  return {
    gl,
    canvas,
    resolution: gl.getUniformLocation(program, 'r'),
    box: gl.getUniformLocation(program, 'b'),
    time: gl.getUniformLocation(program, 't'),
    color: gl.getUniformLocation(program, 'c'),
    strength: gl.getUniformLocation(program, 'k'),
  };
}

/** The accent comes from `--esb-accent` on the host, resolved to sRGB through a 2D canvas. */
function readColor(element: HTMLElement): [number, number, number] {
  colorProbe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const value = getComputedStyle(element).getPropertyValue('--esb-accent').trim() || '#8b6cff';
  if (!colorProbe) return [0.55, 0.42, 1];
  colorProbe.clearRect(0, 0, 1, 1);
  colorProbe.fillStyle = '#8b6cff';
  colorProbe.fillStyle = value;
  colorProbe.fillRect(0, 0, 1, 1);
  const [red, green, blue] = colorProbe.getImageData(0, 0, 1, 1).data;
  return [red / 255, green / 255, blue / 255];
}

function measure(host: Host) {
  const { offsetWidth: width, offsetHeight: height } = host.element;
  if (width < 1 || height < 1) return false;
  const { scale, maxPixels } = host.profile;
  const fit = Math.min(
    1,
    Math.max(scale, MIN_SIDE / Math.min(width, height)),
    Math.sqrt(maxPixels / (width * height)),
  );
  const nextWidth = Math.max(1, Math.round(width * fit));
  const nextHeight = Math.max(1, Math.round(height * fit));
  host.box = [width, height];
  if (nextWidth === host.width && nextHeight === host.height) return false;
  host.width = host.canvas.width = nextWidth;
  host.height = host.canvas.height = nextHeight;
  return true;
}

function draw(host: Host, time: number) {
  if (!shared || !host.context || !host.width || !host.height) return;
  const { gl, canvas } = shared;
  if (canvas.width < host.width || canvas.height < host.height) {
    canvas.width = Math.max(canvas.width, host.width);
    canvas.height = Math.max(canvas.height, host.height);
  }
  gl.viewport(0, 0, host.width, host.height);
  gl.uniform2f(shared.resolution, host.width, host.height);
  gl.uniform2f(shared.box, ...host.box);
  gl.uniform1f(shared.time, seconds(time));
  gl.uniform3f(shared.color, ...host.color);
  gl.uniform1f(shared.strength, (dark ? STRENGTH.dark : STRENGTH.light) * host.profile.strength);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // The viewport sits at the bottom left of the shared canvas, which is the bottom of its image.
  host.context.clearRect(0, 0, host.width, host.height);
  host.context.drawImage(
    canvas,
    0,
    canvas.height - host.height,
    host.width,
    host.height,
    0,
    0,
    host.width,
    host.height,
  );
  host.lastDraw = time;
}

function tick(time: number) {
  frame = 0;
  if (document.hidden || reducedMotion() || !shared) return;
  let running = false;
  for (const host of hosts.values()) {
    if (!host.visible || !host.context) continue;
    running = true;
    if (time - host.lastDraw >= host.profile.frameMs) draw(host, time);
  }
  if (running) frame = requestAnimationFrame(tick);
}

function wake() {
  if (frame || !shared || document.hidden || reducedMotion()) return;
  for (const host of hosts.values()) {
    if (host.visible && host.context) {
      frame = requestAnimationFrame(tick);
      return;
    }
  }
}

function sleep() {
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}

function redrawAll() {
  const time = now();
  for (const host of hosts.values()) if (host.visible) draw(host, time);
}

function handleVisibility() {
  if (document.hidden) sleep();
  else wake();
}

function handleMotion() {
  if (reducedMotion()) {
    sleep();
    redrawAll();
  } else wake();
}

function readTheme() {
  dark = document.documentElement.classList.contains('dark');
  for (const host of hosts.values()) host.color = readColor(host.element);
  redrawAll();
}

function handleContextLost(event: Event) {
  event.preventDefault();
  unavailable = true;
  sleep();
  shared = null;
  // The CSS glow comes back on every host.
  for (const host of hosts.values()) {
    host.canvas.remove();
    delete host.element.dataset.esbGl;
  }
}

function startShared() {
  if (intersection) return;
  if ('IntersectionObserver' in window) {
    intersection = new IntersectionObserver((entries) => {
      const time = now();
      for (const entry of entries) {
        const host = hosts.get(entry.target as HTMLElement);
        if (!host) continue;
        host.visible = entry.isIntersecting;
        host.element.dataset.paused = String(!entry.isIntersecting);
        if (host.visible) draw(host, time);
      }
      wake();
    });
  }
  if ('ResizeObserver' in window) {
    resize = new ResizeObserver((entries) => {
      const time = now();
      for (const entry of entries) {
        const host = hosts.get(entry.target as HTMLElement);
        if (host && measure(host) && host.visible) draw(host, time);
      }
    });
  }
  theme = new MutationObserver(readTheme);
  theme.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style'],
  });
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  motionQuery.addEventListener('change', handleMotion);
  document.addEventListener('visibilitychange', handleVisibility);
  dark = document.documentElement.classList.contains('dark');
}

function stopShared() {
  sleep();
  intersection?.disconnect();
  resize?.disconnect();
  theme?.disconnect();
  motionQuery?.removeEventListener('change', handleMotion);
  document.removeEventListener('visibilitychange', handleVisibility);
  intersection = resize = theme = motionQuery = null;
}

/**
 * Draws the mist inside `element` (the empty state's backdrop layer) until the returned function
 * runs. Hosts share one WebGL context and one loop. Without WebGL it only pauses the CSS glow
 * while the host is off screen.
 */
export function attachEmptyBackdrop(
  element: HTMLElement,
  { compact = false }: { compact?: boolean } = {},
): () => void {
  if (!shared && !unavailable) {
    shared = createGl();
    unavailable = !shared;
  }
  startShared();
  const canvas = document.createElement('canvas');
  const context = shared ? canvas.getContext('2d') : null;
  const host: Host = {
    element,
    canvas,
    context,
    profile: PROFILES[compact ? 'compact' : 'page'],
    color: [0, 0, 0],
    width: 0,
    height: 0,
    box: [1, 1],
    visible: !intersection,
    lastDraw: 0,
  };
  hosts.set(element, host);
  if (context) {
    canvas.className = 'es-canvas';
    element.append(canvas);
    element.dataset.esbGl = 'true';
    host.color = readColor(element);
    measure(host);
    if (host.visible) draw(host, now());
  }
  intersection?.observe(element);
  resize?.observe(element);
  wake();
  return () => {
    hosts.delete(element);
    intersection?.unobserve(element);
    resize?.unobserve(element);
    canvas.remove();
    delete element.dataset.esbGl;
    delete element.dataset.paused;
    if (!hosts.size) stopShared();
  };
}
