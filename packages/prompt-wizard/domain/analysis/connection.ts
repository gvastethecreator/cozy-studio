/** Browser-safe, credential-free connection and capability metadata. */
export const DEFAULT_VISUAL_BASE_URL = 'http://127.0.0.1:43121';

export function normalizeVisualBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Usa una dirección local válida del servicio de análisis.');
  }
  if (
    url.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    !url.port ||
    Number(url.port) < 1024
  ) {
    throw new Error(
      'El servicio de análisis debe usar http://127.0.0.1:puerto, sin rutas ni credenciales.',
    );
  }
  // The HTTP server checks this exact Host, including the numeric loopback address.
  url.hostname = '127.0.0.1';
  return url.origin;
}
