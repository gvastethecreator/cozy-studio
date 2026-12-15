import { logger } from '../lib/logger';
import { t } from '../../../lib/i18n';

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { IconAlert, IconRotateCcw } from './Icons';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public override state: State;

  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    logger.error('Uncaught error:', {
      error: error.message,
      componentStack: errorInfo.componentStack,
    });
  }

  public override render() {
    if (this.state.hasError) {
      return (
        <div className="h-full w-full flex flex-col items-center justify-center bg-app-surface text-app-muted p-8 text-center">
          <div className="p-4 bg-app-danger/10 rounded-full mb-4 border border-app-danger/20">
            <IconAlert className="w-10 h-10 text-app-danger" />
          </div>
          <h2 className="text-xl font-semibold uppercase tracking-wide text-app-text mb-2">
            {t('promptWizard.shell.errorBoundary.title')}
          </h2>
          <p className="text-xs font-mono mb-6 max-w-md opacity-70">
            {t('promptWizard.shell.errorBoundary.fallback')}
          </p>
          {this.state.error?.message ? (
            <details className="mb-6 max-w-md text-xs opacity-70">
              <summary className="cursor-pointer">
                {t('promptWizard.shell.errorBoundary.details')}
              </summary>
              <code className="mt-2 block font-mono">{this.state.error.message}</code>
            </details>
          ) : null}
          <button
            onClick={() => window.location.reload()}
            className="flex items-center gap-2 px-6 py-3 bg-app-surface hover:bg-app-surface text-app-text text-xs font-semibold uppercase tracking-wide rounded-xl transition-transform shadow-lg active:scale-95 border border-app-line"
          >
            <IconRotateCcw className="w-4 h-4" /> {t('promptWizard.shell.errorBoundary.reload')}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
