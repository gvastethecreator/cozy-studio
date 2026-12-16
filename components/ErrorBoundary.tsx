import { Button } from '@/components/ui/button';
import React, { Component, ErrorInfo, ReactNode } from 'react';
import { IconAlertTriangle } from '@tabler/icons-react';
import { runtimeLogger } from '../utils/runtimeLogger';
import { t } from '../lib/i18n';
import { EmptyState } from './EmptyState';
import { isViewLoadError, ViewLoadFailed } from './ViewLoadFailed';

interface Props {
  children: ReactNode;
  fallbackMessage?: string;
  onDismiss?: () => void;
  /** The view stays mounted but is not the one on screen, so its failure shows nothing. */
  hidden?: boolean;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public override state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    runtimeLogger.error('Uncaught render error', {
      error,
      componentStack: errorInfo.componentStack,
    });
  }

  public override render() {
    if (!this.state.hasError) return this.props.children;

    const { fallbackMessage, onDismiss, hidden } = this.props;
    if (hidden) return null;
    const message = fallbackMessage || t('errorBoundary.default');
    const failure = isViewLoadError(this.state.error) ? (
      <ViewLoadFailed message={fallbackMessage || t('errorBoundary.view')} />
    ) : (
      <EmptyState
        role="alert"
        tone="error"
        size={onDismiss ? 'compact' : 'page'}
        icon={<IconAlertTriangle />}
        title={t('errorBoundary.title')}
        detail={message}
        actions={[
          onDismiss
            ? {
                label: t('errorBoundary.reload'),
                variant: 'default',
                onClick: () => window.location.reload(),
              }
            : {
                label: t('errorBoundary.retry'),
                variant: 'default',
                onClick: () => this.setState({ hasError: false, error: null }),
              },
        ]}
      />
    );
    if (!onDismiss) return <div className="h-full min-h-0 w-full min-w-0 flex-1">{failure}</div>;
    return (
      <div className="studio-dialog fixed right-6 bottom-14 z-[150] flex max-h-[calc(100dvh-5rem)] w-[min(28rem,calc(100vw-3rem))] flex-col items-center gap-2 overflow-y-auto p-6 shadow-(--shadow-overlay)">
        {failure}
        <Button variant="ghost" type="button" onClick={onDismiss}>
          {t('errorBoundary.close')}
        </Button>
      </div>
    );
  }
}
