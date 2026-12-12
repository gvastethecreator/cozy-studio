import {
  parseExtensionProviderDescriptor,
  parseProviderContributions,
} from '../../../../../packages/shared/src/extensionApi/providers';
import type { InstalledCodeExtension } from '../../extensionStore';
import { sha256Hex } from './files';
import { readImageFile as readBoundedFile } from './imageFiles';

/** Parse only verified declarations. Never start the server or load its code for review. */
export async function readProviderPolicy({ root, manifest }: InstalledCodeExtension) {
  const contributions = parseProviderContributions(
    manifest.id,
    manifest.code.contributes?.providers,
  );
  if (!contributions) return null;
  try {
    const providers = await Promise.all(
      contributions.map(async (provider) => {
        const bytes = await readBoundedFile(root, provider.manifest, 32 * 1024);
        const descriptor = parseExtensionProviderDescriptor(
          provider.id,
          JSON.parse(bytes.toString('utf8')),
        );
        if (!descriptor) throw new Error('Invalid provider descriptor');
        // Both schemas parse strict objects in declaration order. Normalize sets so reordering
        // entries in a release does not change the permission the user reviewed.
        const credentials = provider.credentials
          .map((credential) => ({
            ...credential,
            hosts: credential.hosts.sort(),
            methods: credential.methods.sort(),
            pathPrefixes: credential.pathPrefixes.sort(),
          }))
          .sort((a, b) => (a.slot < b.slot ? -1 : 1));
        return { manifest: provider.manifest, descriptor, credentials };
      }),
    );
    providers.sort((a, b) => (a.descriptor.id < b.descriptor.id ? -1 : 1));
    return {
      sha256: sha256Hex(JSON.stringify(providers)),
      providers: providers.map(({ descriptor, credentials }) => ({ descriptor, credentials })),
    };
  } catch {
    // Missing, oversized or linked descriptors invalidate the entire policy. Do not echo paths.
    return null;
  }
}
