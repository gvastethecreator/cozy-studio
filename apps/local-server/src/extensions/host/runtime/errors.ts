import { serverText, type ServerText } from '../../../../../../packages/shared/src/serverMessages';
import type { ExtensionRuntimeErrorCode } from '../../../../../../packages/shared/src/extensionApi/runtime';

/** English text for logs and the API; the UI translates the code. */
const MESSAGES: Record<ExtensionRuntimeErrorCode, string> = {
  runtime_unavailable: 'This extension has no model runtime for this computer.',
  unknown_model: 'The model is not in the extension catalog.',
  not_installed: 'The model is not downloaded yet. The user downloads it in Settings → Extensions.',
  busy: 'A download is already running for this extension.',
  folder_invalid: 'The folder must be a local absolute path.',
  folder_in_library: 'The model folder cannot be inside a Studio Library.',
  folder_not_writable: 'Studio cannot write to that folder.',
  folder_has_files: 'Remove the downloaded models before you change the folder.',
  disk_full: 'There is not enough free space in the model folder.',
  host_not_allowed: 'The download went to a host outside the catalog.',
  http_error: 'The download source answered with an error.',
  network: 'The download was interrupted. Download again to resume it.',
  mismatch: 'A downloaded file does not match the catalog.',
  archive_unsafe: 'The engine archive has an unsafe path.',
  archive_failed: 'The engine archive could not be extracted.',
  engine_version: 'The engine does not report the catalog build.',
  cancelled: 'The download was cancelled.',
  gpu_busy: 'A ComfyUI job kept the GPU busy for too long.',
  start_failed: 'The model engine did not start.',
  crashed: 'The model engine stopped unexpectedly.',
  request_not_found: 'That request is gone. Ask again.',
};

const STATUS: Partial<Record<ExtensionRuntimeErrorCode, 400 | 404 | 409 | 503 | 507>> = {
  unknown_model: 404,
  request_not_found: 404,
  folder_invalid: 400,
  folder_in_library: 400,
  folder_not_writable: 400,
  disk_full: 507,
  runtime_unavailable: 409,
  not_installed: 409,
  busy: 409,
  folder_has_files: 409,
  gpu_busy: 503,
  start_failed: 503,
  crashed: 503,
};

export class RuntimeError extends Error {
  readonly text: ServerText;
  readonly status: 400 | 404 | 409 | 502 | 503 | 507;
  constructor(
    readonly code: ExtensionRuntimeErrorCode,
    detail?: string,
  ) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);
    this.name = 'RuntimeError';
    this.text = serverText(`runtime.${code}`);
    this.status = STATUS[code] ?? 502;
  }
}
