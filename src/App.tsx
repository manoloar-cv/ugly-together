/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { subscribeSettings } from './lib/contestService';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';
import { InscripcionPage } from './pages/InscripcionPage';
import { RecuentoPage } from './pages/RecuentoPage';
import { VotarPage } from './pages/VotarPage';
import type { ContestSettings } from './shared/contest';

function normalizePath(raw: string): string {
  const clean = raw.split('?')[0].replace(/\/+$/, '');
  return clean === '' ? '/' : clean;
}

export default function App() {
  const [path, setPath] = useState<string>(() =>
    normalizePath(window.location.pathname),
  );
  const [settings, setSettings] = useState<ContestSettings>({
    registrationOpen: false,
    votingOpen: false,
    resultsRevealed: false,
    resultsPublic: false,
    voteEpoch: 1,
  });
  const [loadingSettings, setLoadingSettings] = useState(true);

  useEffect(() => {
    const onPopState = () => {
      setPath(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const unsub = subscribeSettings(
      (next) => {
        setSettings(next);
        setLoadingSettings(false);
      },
      () => {
        setLoadingSettings(false);
      },
    );
    return unsub;
  }, []);

  const navigate = useCallback((to: string) => {
    const normalized = normalizePath(to);
    if (normalized !== normalizePath(window.location.pathname)) {
      window.history.pushState({}, '', normalized);
    }
    setPath(normalized);
    window.scrollTo(0, 0);
  }, []);

  let view;
  if (path === '/inscripcion') {
    view = (
      <InscripcionPage
        settings={settings}
        loadingSettings={loadingSettings}
        navigate={navigate}
      />
    );
  } else if (path === '/votar') {
    view = (
      <VotarPage
        settings={settings}
        loadingSettings={loadingSettings}
        navigate={navigate}
      />
    );
  } else if (path === '/admin') {
    view = <AdminPage settings={settings} navigate={navigate} />;
  } else if (path === '/recuento') {
    view = (
      <RecuentoPage
        settings={settings}
        loadingSettings={loadingSettings}
        navigate={navigate}
      />
    );
  } else {
    view = (
      <HomePage
        settings={settings}
        loading={loadingSettings}
        navigate={navigate}
      />
    );
  }

  return <ErrorBoundary>{view}</ErrorBoundary>;
}
