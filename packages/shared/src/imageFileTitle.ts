// Output files are named from a date, a time and a counter, and imported references from a hash.
const GENERATED_FILE_NAME =
  /^\d{4}-\d{2}-\d{2}[_T]|^[0-9a-f]{16,}$|^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-/i;

/** A file name a person chose, without its extension; null when Studio or a hash named the file. */
export function readableFileTitle(localPath: string | undefined) {
  const name = localPath?.split(/[\\/]/).pop() ?? '';
  const stem = name.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
  if (!stem || stem.length > 80 || !/\p{L}/u.test(stem) || GENERATED_FILE_NAME.test(stem))
    return null;
  return stem;
}
