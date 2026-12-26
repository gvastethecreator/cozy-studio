import {
  IconAlertTriangle,
  IconBan,
  IconCircleCheck,
  IconCircleX,
  IconClock,
  IconLoader2,
} from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import type { ShellActivityJob } from '../../lib/shellActivityJob';
import { formatJobStatusLabel } from './jobListModel';

const statusPresentation = {
  queued: { tone: 'info', Icon: IconClock },
  running: { tone: 'accent', Icon: IconLoader2 },
  completed: { tone: 'success', Icon: IconCircleCheck },
  needs_review: { tone: 'warning', Icon: IconAlertTriangle },
  failed: { tone: 'danger', Icon: IconCircleX },
  cancelled: { tone: 'neutral', Icon: IconBan },
} as const;

export function JobStatusBadge({ status }: { status: ShellActivityJob['status'] }) {
  const { tone, Icon } = statusPresentation[status];
  return (
    <Badge tone={tone} className="job-status-badge">
      <Icon
        size={13}
        aria-hidden="true"
        className={status === 'running' ? 'motion-safe:animate-spin' : undefined}
      />
      {formatJobStatusLabel(status)}
    </Badge>
  );
}
