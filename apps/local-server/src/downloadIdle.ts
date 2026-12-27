// Limit silence, not the time it takes to transfer a large model.
export async function withDownloadIdleLimit<T>(
  run: (signal: AbortSignal, progress: () => void) => Promise<T>,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    return await run(controller.signal, () => timer.refresh());
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
