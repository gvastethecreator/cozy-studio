import { IconArrowUpRight } from '@tabler/icons-react';
import { openStore, useStoreLink } from '../../hooks/usePackStore';
import { useT } from '../../lib/i18n';
import type { EmptyStateAction } from '../EmptyState';

/** One more way on when no style matches. The words of the search stay in Studio. */
export function useLookInStore(): EmptyStateAction[] {
  const { t } = useT();
  const url = useStoreLink();
  return url
    ? [
        {
          label: t('store.link.search'),
          variant: 'ghost',
          icon: <IconArrowUpRight />,
          onClick: () => openStore(url),
        },
      ]
    : [];
}
