/**
 * Where the Studio data folder is, compared with where its database says it is. A folder that was
 * moved is repaired; a copy waits for the user's choice before Studio writes to either folder.
 * While a repair or a database update runs, Studio serves only this state.
 */

import type { ServerText } from './serverMessages';
import type { StudioLanguage } from './studioSettings';

export interface LibraryFolderFacts {
  path: string;
  /** Images listed in this folder's database, without the Trash, or null when it cannot be read. */
  images: number | null;
  /** When an image or a job last changed, or null when the database holds neither. */
  lastChangedAt: string | null;
}

export type LibraryChoice = 'use-this' | 'use-original' | 'check-again';

/** What the child process is doing, and then the start of the full Studio. */
export type LibraryWorkStep = 'checking' | 'waiting' | 'backup' | 'database' | 'paths' | 'opening';

export interface LibraryRepairNotice {
  from: string;
  /** Image records whose file is not in the folder. */
  missing: number;
}

export interface LibraryProblem {
  code:
    | 'no-space'
    | 'no-permission'
    | 'in-use'
    | 'original-newer'
    | 'drive-offline'
    | 'unreadable'
    | 'original-unreadable'
    | 'other';
  /** The text of the system, shown as a secondary detail. */
  detail: string | null;
  detailText?: ServerText;
}

export interface LibraryQuestion {
  /**
   * `copy`: two folders hold a Studio database. `incomplete`: the folder was moved, but image
   * files are missing. `original-missing`: the original that the user chose is not there.
   * `unconfirmed`: the folder that `.env.local` names is not there. `failed`: the repair or the
   * database update did not finish and changed nothing.
   */
  state: 'copy' | 'incomplete' | 'original-missing' | 'unconfirmed' | 'failed';
  opened: LibraryFolderFacts;
  original: LibraryFolderFacts | null;
  /** The folder that the database names. */
  from: string;
  /** Image files of the old records: here, not here, and of those the ones only in `from`. */
  files: { found: number; missing: number; onlyOld: number };
  /** Images outside both data folders, which both folders use. */
  outside: { images: number; folder: string } | null;
  /** Queued and running jobs, which "use this folder" cancels in a copy. */
  activeJobs: number;
  busy: boolean;
  step: LibraryWorkStep | null;
  /** The language of the opened Library, for the page that asks. */
  language: StudioLanguage;
  error: LibraryProblem | null;
}

export interface LibraryWork {
  state: 'working';
  step: LibraryWorkStep;
  opened: { path: string };
  language: StudioLanguage;
}

export type LibraryLocationStatus =
  | { state: 'ready'; notice: LibraryRepairNotice | null }
  | LibraryWork
  | LibraryQuestion;

export const LIBRARY_LOCATION_WAITING_MESSAGE =
  'Studio is waiting for the user to choose a data folder in the Studio page. Nothing can be written until then. Ask the user to open Studio and answer.';

export const LIBRARY_WORKING_MESSAGE =
  'Studio is updating its data folder. Nothing can be written until it finishes. Wait, then call studio_status again.';

/** The error code of every call that Studio refuses while it works or waits. */
export const LIBRARY_WAITING_CODE = 'library_location_waiting';
