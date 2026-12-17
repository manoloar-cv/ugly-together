import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Ha ocurrido un error inesperado.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6ECDC] text-[#1B1B1B] flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-[#FFFDF8] border-2 border-[#0F4A31] rounded-2xl p-6 flex flex-col gap-4">
            <h1 className="font-display text-2xl text-[#0F4A31] m-0">Algo no ha ido bien</h1>
            <p className="text-sm text-[#5B6159] m-0">
              Recarga la página o vuelve a intentarlo en unos segundos.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-12 rounded-xl bg-[#C62828] text-white font-bold text-base cursor-pointer border-0"
            >
              Recargar página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
