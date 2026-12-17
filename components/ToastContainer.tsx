import React, { Suspense, lazy, useState } from 'react';
import { useToastList } from '../contexts/ToastUiContext';

const StudioToaster = lazy(() => import('./StudioToaster'));

/**
 * Leaf toast list consumer. It subscribes to the toast store, so toast appends do not re-render
 * WorkspaceProvider / useStudioShell, and it loads the message stack with the first message, so the
 * stack's code stays out of the page's start.
 */
const ToastContainer: React.FC = () => {
  const { toasts } = useToastList();
  const [ready, setReady] = useState(false);
  if (!ready && toasts.some((toast) => toast.placement !== 'status')) setReady(true);
  return ready ? (
    <Suspense fallback={null}>
      <StudioToaster />
    </Suspense>
  ) : null;
};

export default ToastContainer;
