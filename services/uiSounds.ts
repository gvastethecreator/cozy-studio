export const UI_SOUND_IDS = [
  'slider-tick',
  'button',
  'button-danger',
  'select',
  'toggle-on',
  'toggle-off',
  'toast-info',
  'toast-success',
  'toast-warning',
  'toast-error',
] as const;

export type UiSoundId = (typeof UI_SOUND_IDS)[number];

export interface UiSoundOptions {
  /** Normalized control position (0..1) for a tiny tactile pitch shift. */
  position?: number;
  /** Drop instead of queuing while AudioContext is still locked. */
  dropIfLocked?: boolean;
}

type ToneSpec = {
  frequency: number;
  endFrequency?: number;
  delay?: number;
  duration: number;
  peak: number;
  wave?: OscillatorType;
};

type UiAudioGraph = {
  context: AudioContext;
  master: GainNode;
};

const STORAGE_ENABLED_KEY = 'cozy-studio-ui-sounds';
const STORAGE_VOLUME_KEY = 'cozy-studio-ui-sounds-volume';
export const DEFAULT_UI_SOUNDS_VOLUME = 0.65;

const MAX_PENDING_SOUNDS = 6;
const SILENCE = 0.0001;
const SLIDER_TICK_MIN_INTERVAL_MS = 32;

const nativeRangeValues = new WeakMap<HTMLInputElement, string>();
const customSliderValues = new WeakMap<HTMLElement, string>();

let enabledPreference: boolean | null = null;
let volumePreference: number | null = null;
let graph: UiAudioGraph | null = null;
let installedCleanup: (() => void) | null = null;
let resumeInFlight: Promise<boolean> | null = null;
let pendingSounds: Array<{ sound: UiSoundId; options: UiSoundOptions }> = [];
let lastSliderTickAt = 0;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const audioWindow = window as typeof window & {
    webkitAudioContext?: typeof AudioContext;
  };
  return window.AudioContext ?? audioWindow.webkitAudioContext ?? null;
}

function readEnabledPreference(): boolean {
  if (enabledPreference !== null) return enabledPreference;
  enabledPreference = true;
  if (typeof window === 'undefined') return enabledPreference;
  try {
    const raw = window.localStorage.getItem(STORAGE_ENABLED_KEY);
    if (raw !== null) {
      const normalized = raw.trim().replace(/^"|"$/g, '');
      enabledPreference = normalized !== 'false' && normalized !== 'off' && normalized !== '0';
    }
  } catch {
    // Keep safe in-memory default when storage is unavailable.
  }
  return enabledPreference;
}

function readVolumePreference(): number {
  if (volumePreference !== null) return volumePreference;
  volumePreference = DEFAULT_UI_SOUNDS_VOLUME;
  if (typeof window === 'undefined') return volumePreference;
  try {
    const raw = window.localStorage.getItem(STORAGE_VOLUME_KEY);
    if (raw !== null) {
      const parsed = Number.parseFloat(raw.replace(/^"|"$/g, ''));
      if (Number.isFinite(parsed)) {
        volumePreference = Math.min(1, Math.max(0, parsed));
      }
    }
  } catch {
    // Keep safe in-memory default when storage is unavailable.
  }
  return volumePreference;
}

function createAudioGraph(): UiAudioGraph | null {
  if (graph) return graph;
  const AudioContextConstructor = getAudioContextConstructor();
  if (!AudioContextConstructor) return null;
  try {
    const context = new AudioContextConstructor({ latencyHint: 'interactive' });
    const master = context.createGain();
    master.gain.value = readVolumePreference();
    master.connect(context.destination);
    graph = { context, master };
    return graph;
  } catch {
    return null;
  }
}

function scheduleTone(audioGraph: UiAudioGraph, tone: ToneSpec) {
  const { context, master } = audioGraph;
  const start = context.currentTime + (tone.delay ?? 0);
  const attackEnd = start + Math.min(0.005, tone.duration * 0.22);
  const end = start + tone.duration;
  const oscillator = context.createOscillator();
  const envelope = context.createGain();

  oscillator.type = tone.wave ?? 'sine';
  oscillator.frequency.setValueAtTime(tone.frequency, start);
  if (tone.endFrequency && tone.endFrequency > 0) {
    oscillator.frequency.exponentialRampToValueAtTime(tone.endFrequency, end);
  }

  envelope.gain.setValueAtTime(SILENCE, start);
  envelope.gain.exponentialRampToValueAtTime(tone.peak, attackEnd);
  envelope.gain.exponentialRampToValueAtTime(SILENCE, end);
  oscillator.connect(envelope).connect(master);

  oscillator.onended = () => {
    oscillator.disconnect();
    envelope.disconnect();
  };
  oscillator.start(start);
  oscillator.stop(end + 0.004);
}

function clampPosition(position: number | undefined): number {
  return Math.min(1, Math.max(0, Number.isFinite(position) ? (position ?? 0.5) : 0.5));
}

function getSoundTones(sound: UiSoundId, options: UiSoundOptions): ToneSpec[] {
  switch (sound) {
    case 'slider-tick': {
      const position = clampPosition(options.position);
      return [
        {
          frequency: 940 + position * 150,
          endFrequency: 700 + position * 100,
          duration: 0.016,
          peak: 0.045,
          wave: 'triangle',
        },
      ];
    }
    case 'button':
      return [
        {
          frequency: 300,
          endFrequency: 200,
          duration: 0.026,
          peak: 0.055,
          wave: 'triangle',
        },
      ];
    case 'button-danger':
      return [
        {
          frequency: 240,
          endFrequency: 170,
          duration: 0.04,
          peak: 0.058,
          wave: 'triangle',
        },
      ];
    case 'select':
      return [
        {
          frequency: 460,
          endFrequency: 550,
          duration: 0.03,
          peak: 0.048,
          wave: 'sine',
        },
      ];
    case 'toggle-on':
      return [
        { frequency: 360, duration: 0.032, peak: 0.045, wave: 'sine' },
        { frequency: 530, delay: 0.024, duration: 0.038, peak: 0.05, wave: 'sine' },
      ];
    case 'toggle-off':
      return [
        { frequency: 500, duration: 0.03, peak: 0.042, wave: 'sine' },
        { frequency: 320, delay: 0.022, duration: 0.038, peak: 0.045, wave: 'sine' },
      ];
    case 'toast-info':
      return [
        { frequency: 510, duration: 0.042, peak: 0.042, wave: 'sine' },
        { frequency: 680, delay: 0.036, duration: 0.048, peak: 0.046, wave: 'sine' },
      ];
    case 'toast-success':
      return [
        { frequency: 470, duration: 0.042, peak: 0.042, wave: 'sine' },
        { frequency: 740, delay: 0.038, duration: 0.054, peak: 0.05, wave: 'sine' },
      ];
    case 'toast-warning':
      return [
        { frequency: 400, duration: 0.046, peak: 0.046, wave: 'triangle' },
        { frequency: 320, delay: 0.042, duration: 0.054, peak: 0.042, wave: 'triangle' },
      ];
    case 'toast-error':
      return [
        { frequency: 280, duration: 0.048, peak: 0.05, wave: 'triangle' },
        { frequency: 215, delay: 0.044, duration: 0.058, peak: 0.046, wave: 'triangle' },
      ];
  }
}

export function getUiSoundsEnabled(): boolean {
  return readEnabledPreference();
}

export function getUiSoundsVolume(): number {
  return readVolumePreference();
}

export function syncUiSoundsPreference(enabled: boolean, volume: number): void {
  const nextVolume = Math.min(
    1,
    Math.max(0, Number.isFinite(volume) ? volume : DEFAULT_UI_SOUNDS_VOLUME),
  );
  enabledPreference = enabled;
  volumePreference = nextVolume;
  if (graph) {
    graph.master.gain.setValueAtTime(nextVolume, graph.context.currentTime);
    if (!enabled && graph.context.state === 'running') {
      void graph.context.suspend().catch(() => undefined);
    }
  }
}

function flushPendingSounds(audioGraph: UiAudioGraph) {
  if (pendingSounds.length === 0) return;
  const drained = pendingSounds;
  pendingSounds = [];
  for (const { sound, options } of drained) {
    if (audioGraph.context.state === 'running') {
      for (const tone of getSoundTones(sound, options)) scheduleTone(audioGraph, tone);
    }
  }
}

export async function unlockUiSounds(): Promise<boolean> {
  if (!readEnabledPreference()) return false;
  const audioGraph = createAudioGraph();
  if (!audioGraph) return false;

  audioGraph.master.gain.setValueAtTime(readVolumePreference(), audioGraph.context.currentTime);
  if (audioGraph.context.state === 'running') {
    flushPendingSounds(audioGraph);
    return true;
  }

  if (!resumeInFlight) {
    resumeInFlight = audioGraph.context
      .resume()
      .then(() => {
        resumeInFlight = null;
        if (audioGraph.context.state === 'running') {
          flushPendingSounds(audioGraph);
          return true;
        }
        return false;
      })
      .catch(() => {
        resumeInFlight = null;
        return false;
      });
  }
  return resumeInFlight;
}

export function playUiSound(sound: UiSoundId, options: UiSoundOptions = {}): boolean {
  if (!readEnabledPreference() || typeof document === 'undefined') return false;
  if (document.visibilityState === 'hidden') return false;

  if (sound === 'slider-tick') {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastSliderTickAt < SLIDER_TICK_MIN_INTERVAL_MS) return false;
    lastSliderTickAt = now;
  }

  let audioGraph = graph;
  if (!audioGraph) {
    if (options.dropIfLocked) return false;
    audioGraph = createAudioGraph();
    if (!audioGraph) return false;
  }

  if (audioGraph.context.state !== 'running') {
    if (options.dropIfLocked) return false;
    if (pendingSounds.length >= MAX_PENDING_SOUNDS) pendingSounds.shift();
    pendingSounds.push({ sound, options });
    if (!resumeInFlight) void unlockUiSounds();
    return false;
  }

  for (const tone of getSoundTones(sound, options)) scheduleTone(audioGraph, tone);
  return true;
}

const isUiSoundId = (value: string): value is UiSoundId =>
  (UI_SOUND_IDS as readonly string[]).includes(value);

function findSoundTarget(event: Event): HTMLElement | null {
  if (!(event.target instanceof Element)) return null;
  return event.target.closest<HTMLElement>(
    'button, a[href], summary, [role="button"], [role="switch"], [role="tab"], [role="option"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="combobox"], input[type="checkbox"], input[type="radio"]',
  );
}

function handleActivationSound(event: Event) {
  const target = findSoundTarget(event);
  if (!target || target.matches(':disabled') || target.getAttribute('aria-disabled') === 'true') {
    return;
  }

  const override = target.closest<HTMLElement>('[data-ui-sound]')?.dataset.uiSound;
  if (override === 'none') return;
  if (override && isUiSoundId(override)) {
    playUiSound(override);
    return;
  }

  if (target.matches('input[type="checkbox"], input[type="radio"]')) {
    playUiSound((target as HTMLInputElement).checked ? 'toggle-on' : 'toggle-off');
    return;
  }

  const role = target.getAttribute('role');
  if (role === 'switch' || role === 'menuitemcheckbox') {
    const checked = target.getAttribute('aria-checked');
    playUiSound(checked === 'true' ? 'toggle-off' : 'toggle-on');
    return;
  }

  const pressed = target.getAttribute('aria-pressed');
  if (pressed === 'true' || pressed === 'false') {
    playUiSound(pressed === 'false' ? 'toggle-on' : 'toggle-off');
    return;
  }

  if (
    role === 'tab' ||
    role === 'option' ||
    role === 'menuitem' ||
    role === 'menuitemradio' ||
    role === 'combobox' ||
    target.matches('a[href], summary')
  ) {
    playUiSound('select');
    return;
  }

  if (target.dataset.variant === 'destructive' || target.classList.contains('text-destructive')) {
    playUiSound('button-danger');
    return;
  }

  playUiSound('button');
}

function handleNativeRangeSound(event: Event) {
  if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'range') return;
  if (event.target.disabled) return;

  const nextValue = event.target.value;
  if (nativeRangeValues.get(event.target) === nextValue) return;
  nativeRangeValues.set(event.target, nextValue);
  const min = Number(event.target.min || 0);
  const max = Number(event.target.max || 100);
  const value = Number(nextValue);
  const position = max > min && Number.isFinite(value) ? (value - min) / (max - min) : 0.5;
  playUiSound('slider-tick', { position, dropIfLocked: true });
}

function handleCustomSliderSound(event: Event) {
  if (!(event.target instanceof Element)) return;
  const slider = event.target.closest<HTMLElement>('[role="slider"]');
  if (!slider || slider.getAttribute('aria-disabled') === 'true') return;
  const valueNow = slider.getAttribute('aria-valuenow');
  if (!valueNow || customSliderValues.get(slider) === valueNow) return;
  customSliderValues.set(slider, valueNow);
  const min = Number(slider.getAttribute('aria-valuemin') ?? 0);
  const max = Number(slider.getAttribute('aria-valuemax') ?? 100);
  const value = Number(valueNow);
  const position = max > min && Number.isFinite(value) ? (value - min) / (max - min) : 0.5;
  playUiSound('slider-tick', { position, dropIfLocked: true });
}

function handleNativeSelectSound(event: Event) {
  if (event.target instanceof HTMLSelectElement && !event.target.disabled) {
    playUiSound('select');
  }
}

function handleVisibilityChange() {
  if (document.visibilityState === 'hidden' && graph?.context.state === 'running') {
    void graph.context.suspend().catch(() => undefined);
  }
}

export function installUiSounds(): () => void {
  if (installedCleanup) return installedCleanup;
  if (typeof document === 'undefined') return () => undefined;

  const unlock = () => {
    void unlockUiSounds();
  };
  document.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  document.addEventListener('touchstart', unlock, { capture: true, passive: true });
  document.addEventListener('keydown', unlock, true);
  document.addEventListener('click', handleActivationSound, true);
  document.addEventListener('input', handleNativeRangeSound, true);
  document.addEventListener('pointermove', handleCustomSliderSound, {
    capture: true,
    passive: true,
  });
  document.addEventListener('keydown', handleCustomSliderSound, true);
  document.addEventListener('change', handleNativeSelectSound, true);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  installedCleanup = () => {
    document.removeEventListener('pointerdown', unlock, true);
    document.removeEventListener('touchstart', unlock, true);
    document.removeEventListener('keydown', unlock, true);
    document.removeEventListener('click', handleActivationSound, true);
    document.removeEventListener('input', handleNativeRangeSound, true);
    document.removeEventListener('pointermove', handleCustomSliderSound, true);
    document.removeEventListener('keydown', handleCustomSliderSound, true);
    document.removeEventListener('change', handleNativeSelectSound, true);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    installedCleanup = null;
  };
  return installedCleanup;
}
