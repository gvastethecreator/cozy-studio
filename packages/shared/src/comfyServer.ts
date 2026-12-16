import type { ComfyLauncherSummary } from './extensionApi/comfyLauncher';

/** The ComfyUI server Studio shows in its status bar and can frame. */
export interface ComfyServerInfo {
  url: string;
  version: string | null;
  /** Set when Studio started it: the only servers Studio can stop. */
  handle: string | null;
  /** `held` after the user opened its interface; a number stops it after that many idle minutes. */
  idle: 'held' | number | null;
  /** False when ComfyUI sends a header that forbids framing. */
  frameable: boolean;
}

export interface ComfyServerState {
  /** An install or a running server was found on this computer. */
  detected: boolean;
  /** Only Comfy Desktop installs: the user opens that app to start ComfyUI. */
  desktop: boolean;
  launcher: ComfyLauncherSummary | null;
  server: ComfyServerInfo | null;
  /** Ids of the ComfyUI providers whose own server does not answer. See `withComfyServersOff`. */
  offProviders: string[];
}
