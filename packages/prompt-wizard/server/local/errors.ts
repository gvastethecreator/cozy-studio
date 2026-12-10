export type LibraryErrorCode =
  | 'invalid'
  | 'conflict'
  | 'not_found'
  | 'too_large'
  | 'read_only'
  | 'cancelled';

/** English texts for the server's log and for agents. The browser translates by `reason`. */
export const LIBRARY_MESSAGES = {
  newerVersion: 'The library was saved by a newer version of Prompt Wizard. Nothing was changed.',
  revisionCorrupt: 'The saved revision is damaged and was not rewritten.',
  projectChangedRefresh:
    'The project changed in another session. Refresh the library before saving; nothing was overwritten.',
  projectChanged: 'The project changed in another session. Nothing was overwritten.',
  inboxExists: 'The No project tray already exists.',
  projectNotFound: 'The project was not found.',
  pickTwoProjects: 'Pick two different projects.',
  sessionNotFound: 'The session was not found.',
  sessionOtherProject: 'The session belongs to another project.',
  sessionTrashed: 'That session was moved to the trash. Restore it before saving it.',
  patchMalformed: 'The session patch is malformed.',
  patchIdVersion: 'The patch cannot change the id or the version.',
  trashItemNotFound: 'The trash item was not found.',
  projectIdExists: 'A project with that id already exists.',
  sessionExists: 'That session already exists.',
  notProjectOrSession: 'This item is neither a project nor a session.',
  preferencesCorrupt: 'The saved preferences are damaged and were not rewritten.',
  backupNoVersion: 'The backup has no known library version.',
  backupMalformed: 'The backup is malformed.',
  backupMissingImage: 'The backup is missing an image of a session.',
  libraryChangedRestore:
    'The library changed while the restore was prepared. Nothing was overwritten.',
  backupDuplicateIds: 'The backup contains duplicate ids.',
  libraryVersionCorrupt: 'The library version is damaged. Nothing was changed.',
  libraryBusy: 'The local library is busy. Retry the write.',
  copyVerifyFailed: 'The copy did not pass verification.',
  projectCorrupt: 'The saved project is damaged and was not rewritten.',
  sessionImageMissing: 'The session image is not in the library.',
  recordCorrupt: 'A saved record is damaged and was not rewritten.',
  receiptsInvalid: 'The patch receipts are not valid.',
  receiptMalformed: 'A patch receipt is malformed.',
  receiptNoRequestId: 'A patch receipt has no requestId.',
  receiptNeedsTarget: 'A receipt needs a resultId or an elementId.',
  imageTypeInvalid: 'The image type is not valid.',
  backupImageMalformed: 'An image in the backup is malformed.',
  backupImageIdMismatch: 'An image in the backup does not match its id.',
  sessionChangedElsewhere:
    'The session changed in another tab or by an agent. Refresh before saving; nothing was overwritten.',
  backupCopyFailed:
    'The backup copy {target} could not be created{detail}. The library did not change.',
  imageNotBase64: 'The image must be base64, without spaces or paths.',
  imageTooLarge: 'The image is over the allowed size.',
  imageEncodingInvalid: 'The image encoding is not valid.',
  imageContentMismatch: 'The image content does not match its type.',
  pngHeader: 'The PNG has no valid header.',
  imageDimensions: 'The image must be between 1 and {maxEdge} px per side.',
  jpegMalformed: 'The JPEG is malformed.',
  jpegNoSize: 'The JPEG does not declare its size.',
  webpMalformed: 'The WebP is malformed.',
  webpNoSize: 'The WebP does not declare its size.',
  cozyLibraryUnavailable: "Cozy's library is not available.",
  sessionImageGone: "The session has no attached image, or it is no longer in Cozy's library.",
  libraryDeleteFailed: 'The library could not be deleted{detail}. The backup copy is at {path}.',
  backupWriteFailed:
    'The backup copy {path} could not be written{detail}. The library was not deleted.',
  /** A payload the validators reject; `detail` names the field. Developer-facing, not translated. */
  payload: '{detail}',
  planNotConfirmed: 'Confirm the organizer plan in Studio before applying it.',
  organizerPlanStatus: 'The organizer plan cannot do that in its current status ({status}).',
  organizerTooManyImages:
    'An organizer plan can cover up to {max} images; this one has {count}. Narrow the scope.',
  organizerPlanStale:
    'The Library changed since the preview: {count} images were moved, trashed or reached the tag limit and left the plan. Review it and apply again.',
  organizerTooManyBatches:
    'This plan needs {count} changes in one workspace; Studio can undo up to {max} as one run. Narrow the scope or drop some tags.',
  organizerApplyFailed:
    'Applying stopped: {detail} The batches already written are kept; retry to finish the rest, or undo the run.',
  organizerNewerChange:
    'A newer change in this workspace ({operationId}) must be undone first. Nothing was reversed.',
  organizerBusy: 'Another analysis or organizer run is in progress.',
  organizerNoImages: 'No images matched this scope.',
} as const;

export type LibraryErrorReason = keyof typeof LIBRARY_MESSAGES;
export type LibraryErrorParams = Readonly<Record<string, string | number>>;

export class LibraryError extends Error {
  constructor(
    readonly code: LibraryErrorCode,
    readonly reason: LibraryErrorReason,
    readonly params: LibraryErrorParams = {},
  ) {
    super(
      LIBRARY_MESSAGES[reason].replace(/\{(\w+)\}/g, (match, name: string) =>
        name in params ? String(params[name]) : match,
      ),
    );
    this.name = 'LibraryError';
  }
}

export const libraryHttpStatus = (error: LibraryError): number => {
  if (error.code === 'conflict') return 409;
  if (error.code === 'too_large') return 413;
  if (error.code === 'not_found') return 404;
  if (error.code === 'read_only') return 403;
  // Never 408: Chromium resends a request that gets 408 on a reused connection.
  if (error.code === 'cancelled') return 409;
  return 400;
};
