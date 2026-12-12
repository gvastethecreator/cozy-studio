import { version } from '../package.json';
import {
  compareStudioVersions,
  isStableStudioVersion,
  type RepositoryUpdateStatus,
} from '../packages/shared/src/repositoryUpdates';
import type { TranslationKey } from './i18n';

interface GuideItem {
  title: TranslationKey;
  description: TranslationKey;
  tour?: 'workflows' | 'duplicates' | 'similarity';
}

// The UI ships its own guide. Change edition when publishing new highlights on the
// same version. A small change only needs title and description in both dictionaries.
export const studioUpdateGuide = {
  version,
  edition: 'workflow-and-library-similarity',
  items: [
    { title: 'news.workflow', description: 'news.workflowIntro', tour: 'workflows' },
    { title: 'news.duplicates', description: 'news.duplicatesIntro', tour: 'duplicates' },
    { title: 'news.similarity', description: 'news.similarityIntro', tour: 'similarity' },
    { title: 'news.setup', description: 'news.setupIntro' },
  ] as readonly GuideItem[],
};

const GIT_RECEIPT = 'cozy-studio-applied-commit';

/** Carry a successful managed reconnection across the UI reload, in this tab only. */
export function rememberAppliedCommit(instanceId: string, commit: string) {
  try {
    sessionStorage.setItem(GIT_RECEIPT, JSON.stringify({ instanceId, commit }));
  } catch {
    // Private storage must not interfere with the launcher reconnecting.
  }
}

/** Called only when the UI is free to show the guide. Reading a remote update is never evidence. */
export function claimStudioUpdateGuide(status: RepositoryUpdateStatus) {
  const current = status.currentVersion;
  // A failed remote check can coexist with a healthy new installation.
  if (
    (status.phase !== 'idle' && status.phase !== 'error') ||
    !isStableStudioVersion(current) ||
    current !== studioUpdateGuide.version
  )
    return false;
  const key = `cozy-studio-installed-${status.source}`;
  const edition = `${current}/${studioUpdateGuide.edition}`;
  try {
    const previous = JSON.parse(localStorage.getItem(key) ?? 'null');
    const existing = isStableStudioVersion(previous?.version);
    const delta = existing ? compareStudioVersions(current, previous.version) : 0;
    // A restored copy never lowers the high-water mark.
    if (delta < 0) return false;
    let applied = delta > 0;
    if (status.source === 'release') {
      applied ||= !existing && status.installedOnStartup === true;
    } else if (status.currentCommit) {
      const receipt = JSON.parse(sessionStorage.getItem(GIT_RECEIPT) ?? 'null');
      sessionStorage.removeItem(GIT_RECEIPT);
      applied ||=
        receipt?.instanceId === status.instanceId && receipt.commit === status.currentCommit;
    }
    // A tab that saw the new Git process but did not request Apply must not consume a tour.
    const show = applied && previous?.shown !== edition;
    if (!existing || delta > 0 || show)
      localStorage.setItem(
        key,
        JSON.stringify({ version: current, shown: show ? edition : previous?.shown }),
      );
    return show;
  } catch {
    // If storage is unavailable or corrupt, keep manual access and avoid repeated interruptions.
    return false;
  }
}
