import { EXTERNAL_IMPORT_TAG, IMPORTED_REFERENCE_TAG } from '../packages/shared/src/catalogOrigin';
import { getProviderManifest } from '../packages/shared/src/providers/registry';

const IMPORT_TAG = /^(external-output-source|unknown-provider|source-[a-f0-9]{8,})$/i;

/**
 * A tag older versions wrote on every External Output Source import. The details show the source
 * as a fact, so the interface hides these tags; the Library keeps them and search still finds them.
 * With the image's own tags, its provider id counts too. `catalogUntaggedClause` in the local server
 * applies the same rule in SQL, so that such an image counts as unorganized; keep both in step.
 */
export function isImportTag(tag: string, imageTags: readonly string[] = []) {
  return (
    IMPORT_TAG.test(tag.trim()) ||
    (imageTags.includes(EXTERNAL_IMPORT_TAG) && getProviderManifest(tag) !== null)
  );
}

/** Tags that say where an image came from, not how the user filed it. */
export function isSourceTag(tag: string, imageTags: readonly string[]) {
  return tag.toLowerCase() === IMPORTED_REFERENCE_TAG || isImportTag(tag, imageTags);
}
