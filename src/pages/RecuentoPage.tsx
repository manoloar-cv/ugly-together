import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { KnitBanner } from '../components/KnitBanner';
import {
  claimRecuentoScreen,
  fetchAdminRecuentoData,
  fetchPublicRecuentoData,
  getAdminStatus,
  heartbeatRecuentoScreen,
  loginAdmin,
  pushAdminRecuentoSnapshot,
  releaseRecuentoScreen,
  setupAdminPassword,
} from '../lib/adminAuth';
import {
  buildResultsSummaryData,
  fetchPublicResultsSummary,
  subscribeAdminDashboard,
} from '../lib/contestService';
import { auth } from '../lib/firebase';
import { CATEGORIES, type CategoryKey, type ContestSettings } from '../shared/contest';

interface RecuentoPageProps {
  settings: ContestSettings;
  loadingSettings: boolean;
  navigate: (to: string) => void;
}

const CONFETTI_PIECES = Array.from({ length: 36 }, (_, i) => ({
  id: i,
  left: `${(i * 19 + 7) % 98}%`,
  delay: `${((i * 13) % 30) / 10}s`,
  duration: `${2.6 + ((i * 7) % 18) / 10}s`,
  color: ['#C62828', '#124432', '#FFFDF8', '#E5403A', '#1B1B1B'][i % 5],
  size: `${10 + (i % 4) * 4}px`,
}));

export function RecuentoPage({ settings, loadingSettings, navigate }: RecuentoPageProps) {
  const [checkingServer, setCheckingServer] = useState(true);
  const [passwordConfigured, setPasswordConfigured] = useState(true);
  const [serverAuthed, setServerAuthed] = useState(false);

  const [pwd, setPwd] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [submittingPwd, setSubmittingPwd] = useState(false);

  const screenIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const [lockState, setLockState] = useState<
    'idle' | 'claiming' | 'granted' | 'conflict' | 'revoked'
  >('idle');
  const [lockMessage, setLockMessage] = useState('');

  useEffect(() => {
    let active = true;
    getAdminStatus().then((st) => {
      if (!active) return;
      setPasswordConfigured(st.passwordConfigured);
      setServerAuthed(st.authenticated);
      setCheckingServer(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // Release lock if results are unlocked publicly or when closing/unmounting
  useEffect(() => {
    if (settings.resultsPublic) {
      if (lockState === 'granted') {
        releaseRecuentoScreen(screenIdRef.current);
        setLockState('idle');
      }
      return;
    }

    if (loadingSettings || !serverAuthed) {
      return;
    }

    let cancelled = false;
    setLockState('claiming');
    setLockMessage('');

    claimRecuentoScreen(screenIdRef.current, false).then((res) => {
      if (cancelled) return;
      if (res.granted) {
        setLockState('granted');
      } else if (res.conflict) {
        setLockState('conflict');
        setLockMessage(res.error || 'El recuento ya está abierto en otra pantalla.');
      } else {
        setServerAuthed(false);
      }
    });

    const onUnload = () => {
      releaseRecuentoScreen(screenIdRef.current);
    };
    window.addEventListener('beforeunload', onUnload);

    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', onUnload);
      releaseRecuentoScreen(screenIdRef.current);
    };
  }, [loadingSettings, serverAuthed, settings.resultsPublic]);

  // Keep single-screen lock alive via heartbeat while active in admin-only mode
  useEffect(() => {
    if (settings.resultsPublic || lockState !== 'granted') return;

    const timer = setInterval(async () => {
      const res = await heartbeatRecuentoScreen(screenIdRef.current);
      if (res.revoked) {
        setLockState('revoked');
        setLockMessage('El recuento se ha abierto en otra pantalla.');
      } else if (!res.active) {
        setServerAuthed(false);
        setLockState('idle');
      }
    }, 4000);

    return () => clearInterval(timer);
  }, [lockState, settings.resultsPublic]);

  async function handleTakeOver() {
    setLockState('claiming');
    const res = await claimRecuentoScreen(screenIdRef.current, true);
    if (res.granted) {
      setLockState('granted');
      setLockMessage('');
    } else if (res.conflict) {
      setLockState('conflict');
      setLockMessage(res.error || 'El recuento ya está abierto en otra pantalla.');
    } else {
      setServerAuthed(false);
    }
  }

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setPwdError('');
    setSubmittingPwd(true);
    try {
      const res = passwordConfigured
        ? await loginAdmin(pwd)
        : await setupAdminPassword(pwd);
      if (!res.ok) {
        setPwdError(res.error || 'Contraseña incorrecta.');
      } else {
        setPwd('');
        setPasswordConfigured(true);
        setServerAuthed(true);
      }
    } finally {
      setSubmittingPwd(false);
    }
  }

  if (loadingSettings || (!settings.resultsPublic && checkingServer)) {
    return (
      <div className="min-h-screen bg-[#124432] text-[#F6ECDC] flex items-center justify-center p-6">
        <p className="text-base font-medium">Comprobando acceso…</p>
      </div>
    );
  }

  // When NOT unlocked publicly, enforce server ADMIN_PASSWORD + single-screen lock
  if (!settings.resultsPublic) {
    if (!serverAuthed) {
      return (
        <div className="min-h-screen bg-[#124432] flex items-center justify-center p-6 box-border">
          <form
            onSubmit={handlePasswordSubmit}
            className="w-full max-w-[400px] bg-[#FFFDF8] rounded-none p-8 flex flex-col gap-4 text-[#1B1B1B] shadow-lg"
          >
            <svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="5" y="10" width="14" height="10" rx="2" stroke="#124432" strokeWidth="2" fill="none" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="#124432" strokeWidth="2" fill="none" />
            </svg>
            <div className="flex flex-col gap-1">
              <h1 className="font-display text-[28px] text-[#124432] m-0 leading-none">
                RECUENTO
              </h1>
              <p className="m-0 text-[13.5px] text-[#5B6159]">
                Acceso protegido con contraseña de administrador.
              </p>
            </div>

            {!passwordConfigured && (
              <p className="m-0 text-[13px] leading-relaxed text-[#5B6159]">
                No hay contraseña definida en <code className="font-mono">ADMIN_PASSWORD</code>. Define una para esta sesión del servidor.
              </p>
            )}

            <div className="flex flex-col gap-2">
              <label htmlFor="recuento-pwd" className="text-[14.5px] font-semibold">
                {passwordConfigured ? 'Contraseña' : 'Nueva contraseña'}
              </label>
              <input
                id="recuento-pwd"
                type="password"
                value={pwd}
                onChange={(e) => {
                  setPwd(e.target.value);
                  setPwdError('');
                }}
                autoComplete="current-password"
                className="h-[46px] border border-[#124432]/35 rounded-none px-[14px] text-[16px] bg-white box-border"
              />
            </div>

            {pwdError && (
              <span role="alert" className="text-[14px] font-semibold text-[#C62828]">
                {pwdError}
              </span>
            )}

            <button
              type="submit"
              disabled={submittingPwd || pwd.length === 0}
              className="h-[46px] border-0 rounded-none bg-[#C62828] text-white font-semibold text-[15px] cursor-pointer disabled:opacity-60 hover:brightness-110 transition-colors"
            >
              {submittingPwd
                ? 'Verificando…'
                : passwordConfigured
                  ? 'Entrar'
                  : 'Guardar y entrar'}
            </button>

            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-[40px] rounded-none text-sm font-medium text-[#124432]/75 hover:text-[#124432] bg-transparent border-0 cursor-pointer"
            >
              Volver a portada
            </button>
          </form>
        </div>
      );
    }

    if (lockState === 'claiming' || lockState === 'idle') {
      return (
        <div className="min-h-screen bg-[#124432] text-[#F6ECDC] flex items-center justify-center p-6">
          <p className="text-base font-medium">Conectando…</p>
        </div>
      );
    }

    if (lockState === 'conflict' || lockState === 'revoked') {
      return (
        <div className="min-h-screen bg-[#124432] flex items-center justify-center p-6 box-border">
          <div className="w-full max-w-[440px] bg-[#FFFDF8] rounded-none p-8 flex flex-col gap-4 text-[#1B1B1B] shadow-lg">
            <h1 className="font-display text-[28px] text-[#124432] m-0 leading-none">
              {lockState === 'revoked' ? 'SESIÓN MOVIDA' : 'RECUENTO ACTIVO'}
            </h1>
            <p className="m-0 text-[15px] leading-relaxed text-[#5B6159]">
              {lockMessage || 'El recuento ya está abierto en otro dispositivo.'}
            </p>
            <button
              type="button"
              onClick={handleTakeOver}
              className="h-[46px] border-0 rounded-none bg-[#C62828] text-white font-semibold text-[15px] cursor-pointer hover:brightness-110 transition-colors"
            >
              {lockState === 'revoked' ? 'Recuperar aquí' : 'Abrir aquí en su lugar'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="h-[42px] rounded-none border border-[#124432]/30 bg-transparent text-[#124432] font-medium text-[14px] cursor-pointer hover:bg-[#124432]/5"
            >
              Volver a portada
            </button>
          </div>
        </div>
      );
    }
  }

  return (
    <RecuentoStage
      settings={settings}
      isPublicMode={settings.resultsPublic}
      navigate={navigate}
    />
  );
}

interface RecuentoStageProps {
  settings: ContestSettings;
  isPublicMode: boolean;
  navigate: (to: string) => void;
}

function RecuentoStage({ settings, isPublicMode, navigate }: RecuentoStageProps) {
  const [jerseySeq, setJerseySeq] = useState<number[]>([]);
  const [compSeq, setCompSeq] = useState<number[]>([]);
  const [participantsMap, setParticipantsMap] = useState<
    Record<string, { name: string; department: string }>
  >({});
  const [hasSnapshot, setHasSnapshot] = useState(false);

  const [cat, setCat] = useState<CategoryKey>('jersey');
  const [idxMap, setIdxMap] = useState<Record<CategoryKey, number>>({
    jersey: 0,
    comp: 0,
  });
  const [playing, setPlaying] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showBoardAfterWin, setShowBoardAfterWin] = useState(false);

  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Load recuento data from public Firestore summary (when unlocked) or admin server snapshot (plus live Firestore if signed in)
  useEffect(() => {
    let active = true;

    async function loadPublic() {
      const fsSummary = await fetchPublicResultsSummary();
      if (!active) return;
      if (fsSummary) {
        setJerseySeq(fsSummary.jerseySeq);
        setCompSeq(fsSummary.compSeq);
        setParticipantsMap(fsSummary.participants);
        setHasSnapshot(true);
        return;
      }
      const apiSummary = await fetchPublicRecuentoData();
      if (!active) return;
      if (apiSummary) {
        setJerseySeq(apiSummary.jerseySeq);
        setCompSeq(apiSummary.compSeq);
        setParticipantsMap(apiSummary.participants);
        setHasSnapshot(true);
      }
    }

    async function loadAdminSnapshot() {
      const snap = await fetchAdminRecuentoData();
      if (!active) return;
      if (snap && (snap.updatedAt || snap.jerseySeq.length > 0 || snap.compSeq.length > 0)) {
        setJerseySeq(snap.jerseySeq);
        setCompSeq(snap.compSeq);
        setParticipantsMap(snap.participants);
        setHasSnapshot(true);
      }
    }

    if (isPublicMode) {
      loadPublic();
      const poll = setInterval(loadPublic, 10000);
      return () => {
        active = false;
        clearInterval(poll);
      };
    }

    loadAdminSnapshot();
    const poll = setInterval(loadAdminSnapshot, 3000);

    // If this browser also has Google Admin auth, keep snapshot synced live directly
    let unsubFirestore: (() => void) | null = null;
    if (auth.currentUser) {
      unsubFirestore = subscribeAdminDashboard(
        (p, v) => {
          if (!active) return;
          const summary = buildResultsSummaryData(p, v);
          setJerseySeq(summary.jerseySeq);
          setCompSeq(summary.compSeq);
          setParticipantsMap(summary.participants);
          setHasSnapshot(true);
          pushAdminRecuentoSnapshot({
            jerseySeq: summary.jerseySeq,
            compSeq: summary.compSeq,
            participants: summary.participants,
            resultsRevealed: settings.resultsRevealed,
            resultsPublic: settings.resultsPublic,
          }).catch(() => {});
        },
        () => {
          // Non-Google-authenticated projector relies on /api/recuento/data
        },
      );
    }

    return () => {
      active = false;
      clearInterval(poll);
      if (unsubFirestore) unsubFirestore();
    };
  }, [isPublicMode, settings.resultsPublic, settings.resultsRevealed]);

  const sequences = useMemo(
    () => ({
      jersey: jerseySeq,
      comp: compSeq,
    }),
    [compSeq, jerseySeq],
  );

  const seq = sequences[cat];
  const total = seq.length;
  const n = Math.min(idxMap[cat], total);
  const done = total > 0 && n >= total;
  const isRevealed = settings.resultsRevealed || settings.resultsPublic;

  const stop = useCallback(() => {
    if (playTimerRef.current) {
      clearInterval(playTimerRef.current);
      playTimerRef.current = null;
    }
    setPlaying(false);
  }, []);

  const start = useCallback(() => {
    if (!isRevealed) return;
    if (n >= total || total === 0) return;
    if (playTimerRef.current) clearInterval(playTimerRef.current);
    setShowBoardAfterWin(false);
    setPlaying(true);
    playTimerRef.current = setInterval(() => {
      setIdxMap((prev) => {
        const current = prev[cat];
        const nextVal = Math.min(current + 1, total);
        if (nextVal >= total && playTimerRef.current) {
          clearInterval(playTimerRef.current);
          playTimerRef.current = null;
          setPlaying(false);
        }
        return { ...prev, [cat]: nextVal };
      });
    }, 220);
  }, [cat, isRevealed, n, total]);

  const togglePlay = useCallback(() => {
    if (playing) stop();
    else start();
  }, [playing, start, stop]);

  const skipToEnd = useCallback(() => {
    stop();
    setShowBoardAfterWin(false);
    setIdxMap((prev) => ({ ...prev, [cat]: total }));
  }, [cat, stop, total]);

  const restart = useCallback(() => {
    stop();
    setShowBoardAfterWin(false);
    setIdxMap((prev) => ({ ...prev, [cat]: 0 }));
  }, [cat, stop]);

  const switchCategory = useCallback(
    (nextCat: CategoryKey) => {
      stop();
      setShowBoardAfterWin(false);
      setCat(nextCat);
    },
    [stop],
  );

  useEffect(() => {
    return () => {
      if (playTimerRef.current) clearInterval(playTimerRef.current);
    };
  }, []);

  // Mouse inactivity auto-hide (3s)
  useEffect(() => {
    const wake = () => {
      setControlsVisible(true);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    };

    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('mousedown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('mousedown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts: Space, ArrowRight, R, 1, 2
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        skipToEnd();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        restart();
      } else if (e.key === '1') {
        e.preventDefault();
        switchCategory('jersey');
      } else if (e.key === '2') {
        e.preventDefault();
        switchCategory('comp');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [restart, skipToEnd, switchCategory, togglePlay]);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }

  // Tally votes up to index n, breaking ties by earliest vote index reaching that count
  const { counts, ranked, allCandidateIds } = useMemo(() => {
    const countMap = new Map<number, number>();
    const reachedMap = new Map<number, number>();

    for (let i = 0; i < n; i++) {
      const id = seq[i];
      countMap.set(id, (countMap.get(id) || 0) + 1);
      reachedMap.set(id, i);
    }

    const uniqueIds = Array.from(new Set(seq));
    const sortedRanked = uniqueIds
      .filter((id) => (countMap.get(id) || 0) > 0)
      .sort((a, b) => {
        const diff = (countMap.get(b) || 0) - (countMap.get(a) || 0);
        if (diff !== 0) return diff;
        return (reachedMap.get(a) ?? 0) - (reachedMap.get(b) ?? 0);
      });

    return {
      counts: countMap,
      ranked: sortedRanked,
      allCandidateIds: uniqueIds,
    };
  }, [n, seq]);

  const maxCount = Math.max(1, ...ranked.map((id) => counts.get(id) || 0));
  const lastVoteNum = n > 0 ? seq[n - 1] : null;
  const catMeta = CATEGORIES.find((c) => c.key === cat) || CATEGORIES[0];
  const progressPct = total > 0 ? Math.round((n / total) * 100) : 0;

  function resolveLabel(num: number): { name: string; dept: string } {
    const p = participantsMap[String(num)];
    if (p) return { name: p.name, dept: p.department };
    return { name: `Nº ${num} (sin inscribir)`, dept: 'Número libre' };
  }

  const winnerId = ranked[0] ?? null;
  const winnerInfo = winnerId !== null ? resolveLabel(winnerId) : null;
  const winnerVotes = winnerId !== null ? counts.get(winnerId) || 0 : 0;

  const [viewportH, setViewportH] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 1080,
  );

  useEffect(() => {
    const onResize = () => setViewportH(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const rowHeight = viewportH >= 920 ? 78 : viewportH >= 780 ? 64 : 54;
  const rowStep = viewportH >= 920 ? 88 : viewportH >= 780 ? 72 : 60;

  // Pre-reveal waiting screen
  if (!isRevealed) {
    return (
      <div
        className={`h-screen w-screen overflow-hidden bg-[#124432] text-[#F6ECDC] flex flex-col ${
          controlsVisible ? '' : 'cursor-none'
        }`}
      >
        <KnitBanner dark />

        <div
          className={`fixed top-14 right-6 z-30 flex items-center gap-2.5 transition-opacity duration-300 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="h-10 px-3.5 rounded-none border border-[#F6ECDC]/35 bg-[#0D3526]/90 text-[#F6ECDC] font-medium text-[13.5px] cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors"
          >
            Panel admin
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="h-10 px-3.5 rounded-none border border-[#F6ECDC]/35 bg-[#0D3526]/90 text-[#F6ECDC] font-medium text-[13.5px] cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors"
          >
            {isFullscreen ? 'Salir pantalla completa' : 'Pantalla completa'}
          </button>
        </div>

        <main className="flex-1 flex flex-col items-center justify-center px-8 text-center gap-6">
          <span className="font-subtitle text-[24px] lg:text-[30px] tracking-[0.14em] uppercase text-[#E9B43A]">
            UGLY SWEATER DAY · VIERNES 18 DE DICIEMBRE
          </span>
          <h1 className="font-display text-[64px] lg:text-[104px] leading-none text-[#F6ECDC] m-0">
            RECUENTO EN BREVE
          </h1>
          <p className="font-subtitle text-[24px] lg:text-[30px] text-[#F6ECDC]/75 m-0 max-w-3xl">
            Resultados disponibles al cerrar la votación.
          </p>
        </main>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen lg:h-screen w-screen overflow-x-hidden lg:overflow-hidden bg-[#124432] text-[#F6ECDC] flex flex-col relative ${
        controlsVisible ? '' : 'lg:cursor-none'
      }`}
    >
      <KnitBanner dark />

      {/* Big mustard winner finale screen with CSS confetti */}
      {done && winnerId !== null && winnerInfo && !showBoardAfterWin && (
        <div
          role="status"
          className="fixed inset-0 z-40 bg-[#E9B43A] text-[#1B1B1B] flex flex-col items-center justify-center p-6 sm:p-8 text-center overflow-hidden"
        >
          <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden">
            {CONFETTI_PIECES.map((c) => (
              <span
                key={c.id}
                className="confetti-piece rounded-sm"
                style={{
                  left: c.left,
                  width: c.size,
                  height: c.size,
                  backgroundColor: c.color,
                  animationDelay: c.delay,
                  animationDuration: c.duration,
                }}
              />
            ))}
          </div>

          <div className="relative z-10 flex flex-col items-center gap-5 max-w-5xl">
            <div className="w-20 h-20 rounded-none bg-[#124432] text-[#E9B43A] flex items-center justify-center shadow-lg">
              <svg width="48" height="48" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M7 4h10v4a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 13v4M8 20h8"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  fill="none"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            <span className="font-subtitle text-[24px] lg:text-[36px] uppercase tracking-wider text-[#124432]">
              GANA {catMeta.title}
            </span>

            <div className="flex items-center justify-center gap-6 flex-wrap">
              <span className="min-w-[104px] h-[104px] lg:min-w-[116px] lg:h-[116px] px-5 bg-[#FFFDF8] text-[#124432] border-2 border-[#124432] shadow-lg flex items-center justify-center font-display-num text-[54px] lg:text-[64px] leading-none -rotate-3">
                #{winnerId}
              </span>
              <div className="flex flex-col items-center lg:items-start text-center lg:text-left">
                <h2 className="font-display text-[44px] lg:text-[84px] leading-[0.95] text-[#124432] m-0">
                  {winnerInfo.name}
                </h2>
                <span className="font-subtitle text-[22px] lg:text-[34px] text-[#1B1B1B] mt-2">
                  {winnerInfo.dept} · {winnerVotes} {winnerVotes === 1 ? 'voto' : 'votos'}
                </span>
              </div>
            </div>
          </div>

          <div
            className={`relative z-10 mt-10 flex flex-wrap items-center justify-center gap-2.5 transition-opacity duration-300 ${
              controlsVisible ? 'opacity-100' : 'lg:opacity-0 lg:pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowBoardAfterWin(true)}
              className="h-11 px-5 rounded-none border-0 bg-[#FFFDF8] text-[#124432] font-semibold text-[14.5px] cursor-pointer hover:bg-[#F6ECDC] transition-colors"
            >
              Ver Top 8
            </button>
            <button
              type="button"
              onClick={() => switchCategory(cat === 'jersey' ? 'comp' : 'jersey')}
              className="h-11 px-5 rounded-none border-0 bg-[#C62828] text-white font-semibold text-[14.5px] cursor-pointer hover:brightness-110 transition-colors"
            >
              Ir a {cat === 'jersey' ? 'Mejor complemento' : 'Mejor ugly sweater'}
            </button>
            <button
              type="button"
              onClick={restart}
              className="h-11 px-4 rounded-none border border-[#124432]/45 bg-transparent text-[#124432] font-semibold text-[14.5px] cursor-pointer hover:bg-[#124432]/10 transition-colors"
            >
              Reiniciar
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 w-full max-w-[1760px] mx-auto px-4 sm:px-6 xl:px-10 py-4 xl:py-6 flex flex-col gap-4 min-h-0">
        <header className="flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <h1 className="font-display text-[28px] sm:text-[36px] xl:text-[48px] leading-none m-0 text-[#F6ECDC] truncate">
              RECUENTO
            </h1>
          </div>

          <div
            className={`flex flex-wrap items-center gap-2 shrink-0 transition-opacity duration-300 ${
              controlsVisible ? 'opacity-100' : 'lg:opacity-0 lg:pointer-events-none'
            }`}
          >
            <div className="flex gap-1 bg-[#0D3526] border border-[#F6ECDC]/15 p-1 rounded-none">
              {CATEGORIES.map((c, idx) => {
                const active = c.key === cat;
                return (
                  <button
                    key={c.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => switchCategory(c.key)}
                    className={`h-9 px-3 sm:px-3.5 rounded-none border-0 font-semibold text-[13px] sm:text-[14px] cursor-pointer whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#FFFDF8] text-[#124432]'
                        : 'bg-transparent text-[#F6ECDC]/80 hover:text-[#F6ECDC]'
                    }`}
                  >
                    {idx + 1} · {c.shortTitle}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="hidden sm:inline-flex items-center h-10 px-3.5 rounded-none border border-[#F6ECDC]/35 bg-transparent text-[#F6ECDC] font-medium text-[13.5px] cursor-pointer whitespace-nowrap hover:bg-[#F6ECDC]/10 transition-colors"
            >
              {isFullscreen ? 'Salir pantalla completa' : 'Pantalla completa'}
            </button>

            <button
              type="button"
              onClick={() => navigate(isPublicMode ? '/' : '/admin')}
              className="h-10 px-3.5 rounded-none border border-[#F6ECDC]/35 bg-transparent text-[#F6ECDC] font-medium text-[13.5px] cursor-pointer whitespace-nowrap hover:bg-[#F6ECDC]/10 transition-colors"
            >
              {isPublicMode ? 'Portada' : 'Admin'}
            </button>
          </div>
        </header>

        <div className="flex-1 flex flex-col lg:flex-row gap-6 xl:gap-8 items-stretch min-h-0">
          {/* Left Column: Counter, Last Vote, Controls */}
          <div className="w-full lg:w-[340px] xl:w-[410px] shrink-0 flex flex-col gap-4 justify-between">
            <div className="flex flex-col gap-4">
              <div className="bg-[#0D3526] border border-[#F6ECDC]/15 rounded-none p-5 flex flex-col gap-2.5">
                <span className="font-subtitle text-[18px] text-[#E9B43A]">
                  {catMeta.title}
                </span>
                <div className="flex items-baseline gap-3">
                  <span className="font-display-num text-[64px] lg:text-[76px] xl:text-[96px] leading-none text-[#F6ECDC]">
                    {n}
                  </span>
                  <span className="text-[20px] xl:text-[26px] text-[#F6ECDC]/75 font-semibold">
                    de {total} votos
                  </span>
                </div>
                <span className="text-[18px] font-semibold text-[#F6ECDC]">
                  Voto {n} de {total}
                </span>
                <div className="h-3 bg-[#1A5840] rounded-none overflow-hidden">
                  <div
                    className="recuento-bar h-3 bg-[#E9B43A] rounded-none"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              <div className="bg-[#0D3526] border border-[#F6ECDC]/15 rounded-none p-5 flex items-center gap-4 min-h-[116px] box-border">
                {lastVoteNum !== null ? (
                  <>
                    <span className="w-[74px] h-[74px] shrink-0 bg-[#E9B43A] text-[#1B1B1B] flex items-center justify-center font-display-num text-[34px] -rotate-3 shadow-md">
                      {lastVoteNum}
                    </span>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-[14px] text-[#F6ECDC]/70">Último voto</span>
                      <span className="text-[24px] font-bold leading-tight truncate text-[#F6ECDC]">
                        {resolveLabel(lastVoteNum).name}
                      </span>
                      <span className="text-[14px] text-[#E9B43A]">
                        {resolveLabel(lastVoteNum).dept}
                      </span>
                    </div>
                  </>
                ) : (
                  <span className="text-[18px] text-[#F6ECDC]/75">
                    {total === 0
                      ? hasSnapshot
                        ? 'Todavía no hay votos en esta categoría.'
                        : 'Esperando sincronización desde el panel admin…'
                      : 'Pulsa «Empezar» o Espacio para abrir la urna.'}
                  </span>
                )}
              </div>
            </div>

            <div
              className={`flex flex-col gap-2.5 transition-opacity duration-300 ${
                controlsVisible ? 'opacity-100' : 'lg:opacity-0 lg:pointer-events-none'
              }`}
            >
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={total === 0}
                  onClick={togglePlay}
                  className="h-11 flex-1 min-w-[130px] border-0 rounded-none bg-[#C62828] text-white font-semibold text-[15px] cursor-pointer hover:brightness-110 transition-colors disabled:opacity-50"
                >
                  {playing ? 'Pausa' : done ? 'Terminado' : n > 0 ? 'Seguir' : 'Empezar'}
                </button>
                <button
                  type="button"
                  disabled={total === 0}
                  onClick={skipToEnd}
                  className="h-11 px-4 rounded-none border border-[#F6ECDC]/35 bg-transparent text-[#F6ECDC] font-medium text-[14px] cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors disabled:opacity-50"
                >
                  Saltar al final
                </button>
                <button
                  type="button"
                  disabled={total === 0}
                  onClick={restart}
                  className="h-11 px-4 rounded-none border border-[#F6ECDC]/35 bg-transparent text-[#F6ECDC] font-medium text-[14px] cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors disabled:opacity-50"
                >
                  Reiniciar
                </button>
              </div>
              <span className="hidden lg:inline text-[12.5px] text-[#F6ECDC]/65">
                Atajos: Espacio (empezar/pausa) · → (final) · R (reiniciar) · 1 y 2 (categoría)
              </span>
            </div>
          </div>

          {/* Right Column: Top 8 Animated Leaderboard */}
          <div className="flex-1 min-w-0 flex flex-col gap-3 min-h-[540px] lg:min-h-0">
            {done && winnerId !== null && winnerInfo && (
              <div
                role="status"
                className="bg-[#E9B43A] text-[#1B1B1B] rounded-none px-5 py-3 flex items-center justify-between gap-4 shrink-0"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-subtitle text-[16px] uppercase font-bold text-[#124432] shrink-0">
                    Ganador:
                  </span>
                  <span className="font-display text-[24px] lg:text-[32px] leading-none text-[#124432] truncate">
                    #{winnerId} · {winnerInfo.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBoardAfterWin(false)}
                  className="h-9 px-3.5 rounded-none border-0 bg-[#FFFDF8] text-[#124432] font-semibold text-sm cursor-pointer shrink-0 hover:bg-[#F6ECDC] transition-colors"
                >
                  Ver ganador
                </button>
              </div>
            )}

            <div className="relative flex-1 min-h-0">
              {allCandidateIds.map((id) => {
                const rankIdx = ranked.indexOf(id);
                const shown = rankIdx >= 0 && rankIdx < 8;
                const info = resolveLabel(id);
                const count = counts.get(id) || 0;
                const pct = Math.round((count / maxCount) * 100);
                const isFirstDone = done && rankIdx === 0;
                const isLastVoted = id === lastVoteNum;

                return (
                  <div
                    key={id}
                    aria-hidden={!shown}
                    className="recuento-row absolute left-0 right-0 flex items-center gap-3.5 px-3.5 sm:px-4 rounded-none box-border"
                    style={{
                      height: `${rowHeight}px`,
                      transform: `translateY(${shown ? rankIdx * rowStep : 8 * rowStep}px)`,
                      opacity: shown ? 1 : 0,
                      pointerEvents: shown ? 'auto' : 'none',
                      backgroundColor: isFirstDone
                        ? 'rgba(233, 180, 58, 0.30)'
                        : isLastVoted
                          ? 'rgba(255, 255, 255, 0.16)'
                          : 'rgba(255, 255, 255, 0.06)',
                    }}
                  >
                    <span
                      className={`w-7 sm:w-9 font-display-num text-[24px] sm:text-[28px] shrink-0 ${
                        rankIdx === 0 ? 'text-[#E9B43A]' : 'text-[#F6ECDC]/75'
                      }`}
                    >
                      {rankIdx >= 0 ? rankIdx + 1 : ''}
                    </span>

                    <span
                      className="shrink-0 bg-[#E9B43A] text-[#1B1B1B] flex items-center justify-center font-display-num text-[20px] sm:text-[24px]"
                      style={{ width: `${rowHeight - 10}px`, height: `${rowHeight - 10}px` }}
                    >
                      {id}
                    </span>

                    <div className="flex items-baseline gap-3 min-w-0 flex-[2] overflow-hidden">
                      <span className="text-[22px] sm:text-[32px] lg:text-[40px] leading-none font-bold whitespace-nowrap overflow-hidden text-ellipsis text-[#F6ECDC]">
                        {info.name}
                      </span>
                      <span className="text-[16px] text-[#F6ECDC]/70 whitespace-nowrap shrink-0 hidden xl:inline">
                        {info.dept}
                      </span>
                    </div>

                    <div className="flex-1 h-3.5 sm:h-4 bg-[#1A5840] rounded-none min-w-[50px] sm:min-w-[70px] overflow-hidden">
                      <div
                        className="recuento-bar h-3.5 sm:h-4 rounded-none"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: rankIdx === 0 ? '#E9B43A' : '#F6ECDC',
                        }}
                      />
                    </div>

                    <span className="w-10 sm:w-14 text-right font-display-num text-[26px] sm:text-[34px] text-[#F6ECDC] shrink-0">
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
