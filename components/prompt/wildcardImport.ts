import {
  WILDCARD_IMPORT_EXTENSIONS,
  WILDCARD_MAX_FILE_BYTES,
  WILDCARD_MAX_IMPORT_BYTES,
  WILDCARD_MAX_ZIP_BYTES,
} from '../../packages/shared/src/wildcards/limits';
import type { WildcardUploadFile } from '../../services/studio-api/wildcards';

/** One file or one folder that the person picked or dropped, reduced to what an import reads. */
export interface WildcardSelection {
  name: string;
  folder: boolean;
  files: WildcardUploadFile[];
  bytes: number;
}

const isZip = (name: string) => /\.zip$/i.test(name);

/** The same files the server skips: hidden ones, archiver leftovers and other formats. */
function isList(path: string) {
  const parts = path.split('/');
  return (
    !parts.some((part) => part.startsWith('.') || part === '__MACOSX') &&
    WILDCARD_IMPORT_EXTENSIONS.some((extension) => path.toLowerCase().endsWith(extension))
  );
}

function selection(name: string, folder: boolean, found: WildcardUploadFile[]): WildcardSelection {
  const files = found.filter(({ path }) => isList(path) || (!folder && isZip(path)));
  return { name, folder, files, bytes: files.reduce((sum, { file }) => sum + file.size, 0) };
}

export function selectionFromInput(list: FileList): WildcardSelection | null {
  const files = [...list];
  const [first] = files;
  if (!first) return null;
  const top = first.webkitRelativePath.split('/')[0];
  return top
    ? selection(
        top,
        true,
        files.map((file) => ({ path: file.webkitRelativePath.slice(top.length + 1), file })),
      )
    : selection(first.name, false, [{ path: first.name, file: first }]);
}

async function readFolder(folder: FileSystemDirectoryEntry, prefix: string) {
  const found: WildcardUploadFile[] = [];
  const reader = folder.createReader();
  for (;;) {
    // A reader answers in batches; an empty one is the end.
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (!batch.length) return found;
    for (const entry of batch) {
      const path = prefix + entry.name;
      if (entry.isDirectory)
        found.push(...(await readFolder(entry as FileSystemDirectoryEntry, path + '/')));
      else if (isList(path))
        found.push({
          path,
          file: await new Promise<File>((resolve, reject) =>
            (entry as FileSystemFileEntry).file(resolve, reject),
          ),
        });
    }
  }
}

/** Null when the drop is not exactly one file or one folder. */
export async function selectionFromDrop(data: DataTransfer): Promise<WildcardSelection | null> {
  const items = [...data.items].filter((item) => item.kind === 'file');
  const entry = items.length === 1 ? items[0]!.webkitGetAsEntry() : null;
  const file = items.length === 1 ? items[0]!.getAsFile() : null;
  if (entry?.isDirectory)
    return selection(entry.name, true, await readFolder(entry as FileSystemDirectoryEntry, ''));
  return file ? selection(file.name, false, [{ path: file.name, file }]) : null;
}

/** Checked before sending: the server refuses these too, after the browser sent them. */
export function isTooLarge({ files, bytes }: WildcardSelection) {
  return (
    bytes > (isZip(files[0]?.path ?? '') ? WILDCARD_MAX_ZIP_BYTES : WILDCARD_MAX_IMPORT_BYTES) ||
    files.some(({ path, file }) => !isZip(path) && file.size > WILDCARD_MAX_FILE_BYTES)
  );
}
