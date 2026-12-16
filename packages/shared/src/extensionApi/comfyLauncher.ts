import type { ServerText } from '../serverMessages';

// `ctx.comfy` behind the permission `comfy.launch` (Extension API 1.6.0, ADR 0016 → Amendment:
// ComfyUI launcher). The extension never gets a path, an executable or a command line: Studio's
// host starts a ComfyUI install that core detection found, with a command line the host builds, on
// loopback only, and stops only the processes it started.

/** The only choice an extension makes about the command line: one allowlisted profile. */
export const COMFY_LAUNCH_PROFILES = {
  default: [],
  lowvram: ['--lowvram'],
  cpu: ['--cpu'],
} as const satisfies Record<string, readonly string[]>;
export type ComfyLaunchProfile = keyof typeof COMFY_LAUNCH_PROFILES;

/** Idle minutes before the host stops a server it started, when no Studio job runs. */
export const COMFY_LAUNCH_IDLE_MINUTES = { default: 15, min: 1, max: 240 } as const;

/** A cold start waits for the first health check, including on CPU. */
export const COMFY_START_TIMEOUT_SECONDS = 180;

/** Install ids are opaque: a hash of core detection's id, so no path reaches the extension. */
export const COMFY_INSTALL_ID_PATTERN = /^ci_[a-f0-9]{16}$/;

export type ExtensionComfyInstallFlavor = 'portable' | 'git' | 'desktop';

export interface ExtensionComfyInstall {
  installId: string;
  label: string;
  flavor: ExtensionComfyInstallFlavor;
  version: string | null;
  /** The user allowed this extension to start this install. */
  granted: boolean;
  /** `start` can run it: a portable or git install whose Python Studio found inside it. */
  startable: boolean;
  /** A ComfyUI that answers for this install; `extension` when the host started it for you. */
  running: { url: string; owner: 'extension' | 'other' } | null;
}

/** A server the host started for the extension. */
export interface ExtensionComfyServer {
  handle: string;
  installId: string;
  url: string;
  profile: ComfyLaunchProfile;
  startedAt: string;
  idleMinutes: number;
}

export type ExtensionComfyStartResult =
  | {
      state: 'running';
      /** Null when Studio attached to a ComfyUI it did not start; `stop` cannot stop that one. */
      handle: string | null;
      url: string;
      attached: boolean;
    }
  | {
      state: 'user_action_required';
      /** `grant`: Settings shows the user a card to allow this install. `desktop`: use `openDesktop`. */
      reason: 'grant' | 'desktop';
      requestId: string | null;
      message: string;
    }
  /** The user stopped this start before ComfyUI answered. Nothing failed; do not retry. */
  | { state: 'stopped' };

export type ExtensionComfyOpenResult =
  | { state: 'opened' }
  | { state: 'user_action_required'; reason: 'grant'; requestId: string; message: string };

export interface ExtensionComfyApi {
  installs(): Promise<ExtensionComfyInstall[]>;
  /** Portable and git installs; waits until `/system_stats` answers. */
  start(
    installId: string,
    options?: { profile?: ComfyLaunchProfile; idleMinutes?: number },
  ): Promise<ExtensionComfyStartResult>;
  /** Comfy Desktop: runs the detected app with no arguments; Desktop owns the server it starts. */
  openDesktop(installId: string): Promise<ExtensionComfyOpenResult>;
  /** Null when the server stopped. */
  status(handle: string): Promise<ExtensionComfyServer | null>;
  /** Stops a server the host started for this extension, with its process tree. */
  stop(handle: string): Promise<void>;
}

export type ComfyLaunchErrorCode =
  | 'unknown_install'
  | 'argument_refused'
  | 'path_refused'
  | 'python_not_found'
  | 'not_owned'
  | 'busy'
  | 'start_failed'
  | 'desktop_not_found'
  | 'request_not_found'
  | 'launcher_unavailable';

/** A card in Settings (and in Create): may this extension start ComfyUI at this install? */
export interface ComfyLaunchGrantRequest {
  id: string;
  extensionId: string;
  extensionTitle: string;
  installId: string;
  label: string;
  flavor: ExtensionComfyInstallFlavor;
  /** The install folder, for the user's card. Agents never get it. */
  root: string;
  requestedAt: string;
}

export interface ComfyLaunchGrant {
  installId: string;
  label: string;
  root: string | null;
  grantedAt: string;
}

/** `GET /api/ext-host/comfy`: pending cards, allowed installs and running servers. */
export interface ComfyLaunchStateResponse {
  requests: ComfyLaunchGrantRequest[];
  extensions: {
    extensionId: string;
    title: string;
    grants: ComfyLaunchGrant[];
    servers: ExtensionComfyServer[];
    /** A start of this extension is still waiting for ComfyUI to answer. */
    starting: boolean;
  }[];
}

/** Why the last start did not work, until the next one. It holds no path or log text. */
export interface ComfyStartFailure {
  message: string;
  text: ServerText;
  /** That start left a log the user can open. The path never leaves the server. */
  log?: boolean;
}

/** The enabled extension that answers Create's Start ComfyUI (`contributes.comfyLauncher`). */
export interface ComfyLauncherSummary {
  extensionId: string;
  title: string;
  /** `held`: the user opened its interface, so Studio does not stop it when idle. */
  servers: (ExtensionComfyServer & { held?: boolean })[];
  failure?: ComfyStartFailure | null;
  /** A start is still waiting for ComfyUI to answer; the user can stop it. */
  starting: boolean;
  /** When that start began, for the elapsed time. */
  startingSince?: string | null;
  /** A pending grant card for this extension, without the folder path. */
  grantRequest: Omit<ComfyLaunchGrantRequest, 'root'> | null;
}

/** Studio event when a grant, a request or a started server changes. */
export const COMFY_LAUNCHER_EVENT = 'comfy.launcher' as const;
