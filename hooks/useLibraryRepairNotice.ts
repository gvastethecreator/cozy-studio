import { useEffect, useRef } from 'react';
import type { useToastUi } from '../contexts/GlobalContext';
import { formatNumber, t } from '../lib/i18n';
import {
  dismissLibraryRepairNotice,
  getLibraryLocation,
} from '../services/studio-api/libraryLocation';

/** Says once that a moved data folder was repaired. */
export function useLibraryRepairNotice(addToast: ReturnType<typeof useToastUi>['addToast']) {
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    void getLibraryLocation().then(
      (location) => {
        if (location.state !== 'ready' || !location.notice) return;
        const { missing } = location.notice;
        addToast(
          missing
            ? t('libraryLocation.repairedWithGaps', { count: formatNumber(missing) })
            : t('libraryLocation.repaired'),
          'info',
        );
        void dismissLibraryRepairNotice().catch(() => undefined);
      },
      () => undefined,
    );
  }, [addToast]);
}
