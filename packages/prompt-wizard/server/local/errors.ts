export type LibraryErrorCode =
  | 'invalid'
  | 'conflict'
  | 'not_found'
  | 'too_large'
  | 'read_only'
  | 'cancelled';

export class LibraryError extends Error {
  constructor(
    readonly code: LibraryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LibraryError';
  }
}

export const libraryHttpStatus = (error: LibraryError): number => {
  if (error.code === 'conflict') return 409;
  if (error.code === 'too_large') return 413;
  if (error.code === 'not_found') return 404;
  if (error.code === 'read_only') return 403;
  if (error.code === 'cancelled') return 408;
  return 400;
};
