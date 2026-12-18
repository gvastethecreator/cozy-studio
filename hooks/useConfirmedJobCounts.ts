import { useState } from 'react';
import type { JobCounts, JobListPage } from '../packages/shared/src';

export function useConfirmedJobCounts(
  page: JobListPage | null,
  workspace: string,
): JobCounts | null {
  const [confirmedCounts, setConfirmedCounts] = useState<{
    workspace: string;
    counts: JobCounts;
  } | null>(null);
  if (
    page?.counts &&
    (confirmedCounts?.workspace !== workspace || confirmedCounts.counts !== page.counts)
  ) {
    setConfirmedCounts({ workspace, counts: page.counts });
  }
  return page?.counts ?? (confirmedCounts?.workspace === workspace ? confirmedCounts.counts : null);
}
