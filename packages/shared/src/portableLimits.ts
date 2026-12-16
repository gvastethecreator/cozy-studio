/**
 * What the portable updater accepts in a release ZIP. Published Studio versions keep the limits
 * they shipped with, so a ZIP over them cannot be installed from Settings: do not raise them.
 * The portable build fails on the same numbers.
 */
export const PORTABLE_ZIP_LIMITS = {
  /** The ZIP file, and also each file inside it. */
  downloadBytes: 512 * 1024 * 1024,
  /** All extracted files together. */
  extractedBytes: 1536 * 1024 * 1024,
  /** Files and folders listed in the ZIP. */
  entries: 30_000,
} as const;
