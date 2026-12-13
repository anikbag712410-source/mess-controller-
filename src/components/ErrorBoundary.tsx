import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { formatUserFacingError } from '../lib/messValidation.ts';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: formatUserFacingError(
        error,
        'An unexpected Firestore or network error occurred.',
      ),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught application error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-light-surface flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-light-error-container text-light-on-error-container flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined">error</span>
              </div>
              <div>
                <h1 className="font-headline text-headline-md text-light-primary">
                  Session or Permission Error
                </h1>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  SMART MESS CONTROLLER — BCKV Burdwan
                </p>
              </div>
            </div>
            <p className="font-body text-body-md text-light-on-surface bg-light-surface-container-low p-3 rounded border border-light-outline-variant">
              {this.state.errorMessage || 'An unexpected Firestore or network error occurred.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 rounded bg-light-primary text-light-on-primary font-label text-label-lg btn-3d-navy"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
