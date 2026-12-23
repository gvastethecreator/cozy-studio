/** Step-specific references come first, including the correction base. */
export function runReferences<T>(
  specific: T[],
  shared: T[],
  max: number,
  same: (a: T, b: T) => boolean,
) {
  return [...specific, ...shared]
    .filter((item, index, all) => all.findIndex((other) => same(item, other)) === index)
    .slice(0, max);
}
export function usableRunImage(
  image: {
    workspaceId?: string | null;
    isDeleted?: boolean;
    sourceExists?: boolean;
    publicUrl: string;
    mimeType: string;
    providerId?: string | null;
  },
  workspaceId: string,
  provider: string,
) {
  return (
    image.workspaceId === workspaceId &&
    !image.isDeleted &&
    Boolean(image.sourceExists) &&
    image.publicUrl.startsWith('/library/') &&
    (['image/png', 'image/webp', 'image/jpeg'].includes(image.mimeType) ||
      (provider === 'dry_run' &&
        image.providerId === 'dry_run' &&
        image.mimeType === 'image/svg+xml'))
  );
}
