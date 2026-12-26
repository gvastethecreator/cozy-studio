import { localizedServerText } from '../../lib/serverText';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import {
  IconAlertTriangleFilled,
  IconFolderFilled,
  IconFolderOpen,
  IconLoader2,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import Tooltip from '../Tooltip';
import { cn } from '@/lib/utils';
import { formatDateTime, formatNumber, t, useT, type TranslationKey } from '../../lib/i18n';
import type {
  LibraryChoice,
  LibraryFolderFacts,
  LibraryLocationStatus,
  LibraryProblem,
  LibraryQuestion,
  LibraryWorkStep,
} from '../../packages/shared/src/libraryLocation';
import {
  answerLibraryLocation,
  getLibraryLocation,
} from '../../services/studio-api/libraryLocation';

export type WaitingLibraryLocation = Exclude<LibraryLocationStatus, { state: 'ready' }>;

const TITLES: Record<WaitingLibraryLocation['state'], TranslationKey> = {
  working: 'libraryLocation.workingTitle',
  copy: 'libraryLocation.copyTitle',
  incomplete: 'libraryLocation.incompleteTitle',
  'original-missing': 'libraryLocation.originalMissingTitle',
  unconfirmed: 'libraryLocation.unconfirmedTitle',
  failed: 'libraryLocation.failedTitle',
};
const SUMMARIES: Record<WaitingLibraryLocation['state'], TranslationKey> = {
  working: 'libraryLocation.workingSummary',
  copy: 'libraryLocation.copySummary',
  incomplete: 'libraryLocation.incompleteSummary',
  'original-missing': 'libraryLocation.originalMissingSummary',
  unconfirmed: 'libraryLocation.unconfirmedSummary',
  failed: 'libraryLocation.failedSummary',
};
const STEPS: Record<LibraryWorkStep, TranslationKey> = {
  checking: 'libraryLocation.checking',
  waiting: 'libraryLocation.waitingForProcess',
  backup: 'libraryLocation.backup',
  database: 'libraryLocation.database',
  paths: 'libraryLocation.paths',
  opening: 'libraryLocation.opening',
};
const PROBLEMS: Record<LibraryProblem['code'], TranslationKey> = {
  'no-space': 'libraryLocation.errorNoSpace',
  'no-permission': 'libraryLocation.errorNoPermission',
  'in-use': 'libraryLocation.errorInUse',
  'original-newer': 'libraryLocation.errorOriginalNewer',
  'drive-offline': 'libraryLocation.driveOffline',
  unreadable: 'libraryLocation.databaseUnreadable',
  'original-unreadable': 'libraryLocation.errorOriginalUnreadable',
  other: 'libraryLocation.errorOther',
};

/** How long the server may be silent, while it becomes the full Studio, before the page says so. */
const START_PATIENCE_MS = 60_000;

type ChoiceButton = (
  choice: LibraryChoice,
  label: TranslationKey,
  help: TranslationKey,
  primary: boolean,
) => ReactNode;

/**
 * Shown instead of Studio while the server works on the data folder or waits to know which one to
 * use. It only asks and reports; closing the page changes nothing.
 */
export function LibraryLocationGate({
  initial,
  onReady,
}: {
  initial: WaitingLibraryLocation;
  onReady: () => void;
}) {
  useT();
  const [status, setStatus] = useState(initial);
  const [chosen, setChosen] = useState<LibraryChoice | null>(null);
  // The answer is on its way: a read sent before the server takes it would undo the choice.
  const [answering, setAnswering] = useState(false);
  const [silence, setSilence] = useState<{ long: boolean } | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const busy = chosen !== null || status.state === 'working' || status.busy || silence !== null;
  const stopped = silence?.long === true;
  const polling = busy && !answering && !stopped;

  useEffect(() => {
    if (!polling) return;
    let live = true;
    let timer = 0;
    let silentSince: number | null = null;
    // One read at a time: the next waits for the last to answer or time out.
    const poll = () => {
      // The server restarts into Studio when the folder is ready, so some reads fail.
      void getLibraryLocation(AbortSignal.timeout(3000)).then(
        (next) => {
          if (!live) return;
          silentSince = null;
          if (next.state === 'ready') return onReady();
          setSilence(null);
          setStatus(next);
          if (next.state !== 'working' && !next.busy) setChosen(null);
          timer = window.setTimeout(poll, 700);
        },
        () => {
          if (!live) return;
          silentSince ??= Date.now();
          setSilence({ long: Date.now() - silentSince > START_PATIENCE_MS });
          timer = window.setTimeout(poll, 700);
        },
      );
    };
    timer = window.setTimeout(poll, 700);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [polling, onReady]);

  const lookAgain = () => {
    setLooking(true);
    void getLibraryLocation(AbortSignal.timeout(3000))
      .then((next) => {
        if (next.state === 'ready') return onReady();
        setSilence(null);
        setStatus(next);
        setChosen(null);
      })
      // Still silent: the page stays as it is.
      .catch(() => undefined)
      .finally(() => setLooking(false));
  };

  const choose = (choice: LibraryChoice) => {
    if (busy) return;
    setChosen(choice);
    setAnswering(true);
    setRequestError(null);
    // The hold returns 202 before doing the work. A lost acknowledgement needs a status read.
    const signal = AbortSignal.timeout(10_000);
    answerLibraryLocation(choice, signal)
      .then(
        (next) => {
          if (next.state === 'ready') return onReady();
          setStatus(next);
          if (next.state !== 'working' && !next.busy) setChosen(null);
        },
        (error: unknown) => {
          setChosen(null);
          if (signal.aborted) setSilence({ long: false });
          else setRequestError(error instanceof Error ? error.message : String(error));
        },
      )
      .finally(() => setAnswering(false));
  };

  const action: ChoiceButton = (choice, label, help, primary) => (
    <Tooltip content={t(help)} className="w-full" contentClassName="max-w-72">
      <Button
        variant={primary ? 'default' : 'outline'}
        className="h-auto w-full whitespace-normal text-center"
        status={chosen === choice ? 'pending' : 'idle'}
        pendingLabel={t(label)}
        disabled={busy && chosen !== choice}
        onClick={() => choose(choice)}
      >
        {t(label)}
      </Button>
    </Tooltip>
  );

  let step: TranslationKey | null = null;
  if (silence) step = 'libraryLocation.opening';
  else if (status.state === 'working') step = STEPS[status.step];
  else if (status.busy || chosen) step = STEPS[status.step ?? 'checking'];
  const calm = !stopped && (status.state === 'working' || status.state === 'copy');
  // "Nothing changes until you choose" says nothing when the only action is to try again.
  const onlyRetry =
    status.state === 'failed' &&
    (!status.original || status.error?.code.startsWith('original-') === true);
  const separator = status.opened.path.includes('\\') ? '\\' : '/';
  const logFile = [status.opened.path, '.studio', 'logs', 'studio.log'].join(separator);

  return (
    <main
      data-library-location={status.state}
      className="h-dvh overflow-y-auto bg-background text-foreground"
    >
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center gap-5 p-4 sm:p-8">
        <header className="flex items-start gap-3">
          <span
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card',
              calm ? 'text-primary' : 'text-[color:var(--wb-warning)]',
            )}
          >
            {calm ? (
              <IconFolderFilled aria-hidden="true" className="size-6" />
            ) : (
              <IconAlertTriangleFilled aria-hidden="true" className="size-6" />
            )}
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-balance">
              {t(stopped ? 'libraryLocation.stoppedTitle' : TITLES[status.state])}
            </h1>
            <p className="text-sm text-muted-foreground text-pretty">
              {t(stopped ? 'libraryLocation.stopped' : SUMMARIES[status.state])}
            </p>
          </div>
        </header>

        {stopped ? (
          <>
            <Folder title={t('libraryLocation.log')} path={logFile} />
            <div className="flex sm:justify-end">
              <Button
                className="h-auto w-full whitespace-normal sm:w-auto"
                status={looking ? 'pending' : 'idle'}
                pendingLabel={t('libraryLocation.checkAgain')}
                onClick={lookAgain}
              >
                {t('libraryLocation.checkAgain')}
              </Button>
            </div>
          </>
        ) : status.state === 'working' ? (
          <Folder title={t('libraryLocation.dataFolder')} path={status.opened.path} current />
        ) : (
          <Question
            status={status}
            action={action}
            error={requestError ?? (busy ? null : status.error)}
          />
        )}

        {!stopped && (step || !onlyRetry) && (
          <p role="status" className="flex items-start gap-2 text-sm text-muted-foreground">
            {step ? (
              <IconLoader2
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none"
              />
            ) : (
              <span
                aria-hidden="true"
                className="mt-1.5 size-2 shrink-0 rounded-full bg-[color:var(--wb-warning)]"
              />
            )}
            <span className="min-w-0 wrap-anywhere">
              {t(step ?? 'libraryLocation.nothingChanged')}
            </span>
          </p>
        )}
      </div>
    </main>
  );
}

function Question({
  status,
  action,
  error,
}: {
  status: LibraryQuestion;
  action: ChoiceButton;
  error: LibraryProblem | string | null;
}) {
  useT();
  const { state, opened, original, from, files, outside, activeJobs } = status;
  const originalFails = status.error?.code.startsWith('original-') === true;
  // No choice is applied on its own; the folder with more images gets the accent.
  const originalHasMore = (original?.images ?? -1) > (opened.images ?? -1);
  // Without a database there is no card of facts, only where Studio looked.
  const absent = !original && from !== opened.path;
  const notes = [
    files.missing > 0 && state !== 'failed' && t('libraryLocation.copyFirst'),
    outside &&
      t('libraryLocation.outside', {
        folder: outside.folder,
        count: formatNumber(outside.images),
      }),
    state === 'copy' &&
      activeJobs > 0 &&
      t('libraryLocation.cancelsJobs', { count: formatNumber(activeJobs) }),
  ].filter((note): note is string => Boolean(note));

  const counts: [TranslationKey, string][] = [];
  if (files.missing > 0)
    counts.push([
      'libraryLocation.filesHere',
      t('libraryLocation.filesOfTotal', {
        found: formatNumber(files.found),
        total: formatNumber(files.found + files.missing),
      }),
    ]);
  if (files.onlyOld > 0) counts.push(['libraryLocation.onlyOld', formatNumber(files.onlyOld)]);

  const checkAgain = (primary: boolean) =>
    action('check-again', 'libraryLocation.checkAgain', 'libraryLocation.checkAgainHelp', primary);
  const answerHere = (label: TranslationKey, help: TranslationKey, primary: boolean) =>
    action('use-this', label, help, primary);
  const buttons: [LibraryChoice, ReactNode][] = [];
  if (state === 'incomplete') {
    buttons.push(
      ['use-this', answerHere('libraryLocation.useAnyway', 'libraryLocation.useAnywayHelp', false)],
      ['check-again', checkAgain(true)],
    );
  } else if (state === 'original-missing') {
    buttons.push(
      ['use-this', answerHere('libraryLocation.useThis', 'libraryLocation.useThisHelp', false)],
      ['check-again', checkAgain(true)],
    );
  } else if (state === 'unconfirmed') {
    buttons.push(
      ['check-again', checkAgain(false)],
      ['use-this', answerHere('libraryLocation.useThis', 'libraryLocation.useThisHelp', true)],
    );
  } else if (state === 'failed') {
    buttons.push([
      'use-this',
      answerHere('libraryLocation.tryAgain', 'libraryLocation.tryAgainHelp', true),
    ]);
  } else if (originalFails || files.missing > 0) {
    buttons.push(['check-again', checkAgain(false)]);
  }

  return (
    <>
      <div
        className={cn(
          'grid gap-3 motion-safe:animate-in motion-safe:fade-in',
          (original || absent) && 'sm:grid-cols-2',
        )}
      >
        <Folder
          title={t('libraryLocation.thisFolder')}
          path={opened.path}
          facts={opened}
          counts={counts}
          current
        >
          {state === 'copy' &&
            answerHere('libraryLocation.useThis', 'libraryLocation.useThisHelp', !originalHasMore)}
        </Folder>
        {original && (
          <Folder title={t('libraryLocation.originalFolder')} path={original.path} facts={original}>
            {(state === 'copy' || state === 'failed') &&
              !originalFails &&
              action(
                'use-original',
                'libraryLocation.useOriginal',
                'libraryLocation.useOriginalHelp',
                state === 'copy' && originalHasMore,
              )}
          </Folder>
        )}
        {absent && (
          <Folder
            title={t(
              state === 'original-missing'
                ? 'libraryLocation.originalFolder'
                : 'libraryLocation.oldFolder',
            )}
            path={from}
          >
            {state !== 'incomplete' && (
              <p className="text-sm font-medium text-[color:var(--wb-warning)]">
                {t('libraryLocation.notAvailable')}
              </p>
            )}
          </Folder>
        )}
      </div>

      {notes.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
          {notes.map((note) => (
            <li key={note} className="wrap-anywhere text-pretty">
              {note}
            </li>
          ))}
        </ul>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[color:var(--wb-danger)] p-3 text-sm wrap-anywhere"
        >
          {typeof error === 'string' ? (
            error
          ) : (
            <>
              <p>{t(PROBLEMS[error.code])}</p>
              {error.detail && (
                <details className="mt-1 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">{t('libraryLocation.details')}</summary>
                  <p className="mt-1 font-mono">
                    {localizedServerText(error.detailText, error.detail)}
                  </p>
                </details>
              )}
            </>
          )}
        </div>
      )}

      {buttons.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          {buttons.map(([choice, button]) => (
            <div key={choice}>{button}</div>
          ))}
        </div>
      )}
    </>
  );
}

function Folder({
  title,
  path,
  facts,
  counts,
  current,
  children,
}: {
  title: string;
  path: string;
  facts?: LibraryFolderFacts;
  counts?: [TranslationKey, string][];
  current?: boolean;
  children?: ReactNode;
}) {
  useT();
  const Icon = current ? IconFolderOpen : IconFolderFilled;
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        {title}
      </h2>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t('libraryLocation.path')}</dt>
        <dd className="font-mono text-xs leading-5 wrap-anywhere">
          {/* A long path breaks after a separator, not in the middle of a name. */}
          {path.split(/(?<=[\\/])/).map((part, index) => (
            <Fragment key={index}>
              {part}
              <wbr />
            </Fragment>
          ))}
        </dd>
        {facts && (
          <>
            <dt className="text-muted-foreground">{t('libraryLocation.images')}</dt>
            <dd className="text-base leading-5 font-semibold tabular-nums">
              {facts.images === null ? (
                <span className="text-sm text-[color:var(--wb-warning)]">
                  {t('libraryLocation.unreadable')}
                </span>
              ) : (
                formatNumber(facts.images)
              )}
            </dd>
            {facts.images !== null && (
              <>
                <dt className="text-muted-foreground">{t('libraryLocation.lastChange')}</dt>
                <dd>
                  {facts.lastChangedAt
                    ? formatDateTime(facts.lastChangedAt)
                    : t('libraryLocation.noChange')}
                </dd>
              </>
            )}
          </>
        )}
      </dl>
      {counts && counts.length > 0 && (
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 border-t border-border pt-3 text-sm">
          {counts.map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-muted-foreground">{t(label)}</dt>
              <dd className="text-right font-semibold tabular-nums">{value}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {children ? <div className="mt-auto">{children}</div> : null}
    </section>
  );
}
