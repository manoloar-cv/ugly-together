import { useEffect, useState } from 'react';
import { KnitBanner } from '../components/KnitBanner';
import {
  lookupParticipantByNumber,
  searchParticipantsNonBiased,
  submitPairedVote,
} from '../lib/contestService';
import {
  CATEGORIES,
  type CategoryKey,
  type ContestSettings,
  type ParticipantRecord,
  normalizeText,
} from '../shared/contest';

const DEVICE_ID_KEY = 'ugly_sweater_device_id';
const VOTED_SUMMARY_KEY = 'ugly_sweater_voted_summary';

interface VotedSummaryItem {
  cat: string;
  pick: string;
}

interface StoredVoteState {
  epoch: number;
  items: VotedSummaryItem[];
}

function getOrCreateDeviceId(): string {
  try {
    let existing = localStorage.getItem(DEVICE_ID_KEY);
    if (!existing || !/^[a-zA-Z0-9-]{8,80}$/.test(existing)) {
      existing = crypto.randomUUID();
      localStorage.setItem(DEVICE_ID_KEY, existing);
    }
    return existing;
  } catch {
    return crypto.randomUUID();
  }
}

function readStoredSummary(): StoredVoteState | null {
  try {
    const raw = localStorage.getItem(VOTED_SUMMARY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 2) {
      return { epoch: 1, items: parsed };
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.epoch === 'number' &&
      Array.isArray(parsed.items) &&
      parsed.items.length === 2
    ) {
      return parsed as StoredVoteState;
    }
    return null;
  } catch {
    return null;
  }
}

interface CategoryState {
  query: string;
  results: ParticipantRecord[];
  searching: boolean;
  hasSearched: boolean;
  selected: ParticipantRecord | null;
  numText: string;
  numMsg: string;
  numErr: boolean;
  numValidTarget: number | null;
}

function initialCatState(): CategoryState {
  return {
    query: '',
    results: [],
    searching: false,
    hasSearched: false,
    selected: null,
    numText: '',
    numMsg: '',
    numErr: false,
    numValidTarget: null,
  };
}

interface VotarPageProps {
  settings: ContestSettings;
  loadingSettings: boolean;
  navigate: (to: string) => void;
}

export function VotarPage({
  settings,
  loadingSettings,
  navigate,
}: VotarPageProps) {
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [storedSummary, setStoredSummary] = useState<StoredVoteState | null>(() =>
    readStoredSummary(),
  );
  const [cats, setCats] = useState<Record<CategoryKey, CategoryState>>({
    jersey: initialCatState(),
    comp: initialCatState(),
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (loadingSettings) return;
    if (storedSummary && storedSummary.epoch !== settings.voteEpoch) {
      try {
        localStorage.removeItem(VOTED_SUMMARY_KEY);
      } catch {
        // Ignore storage errors
      }
      setStoredSummary(null);
      setCats({
        jersey: initialCatState(),
        comp: initialCatState(),
      });
      setSubmitError('');
    }
  }, [loadingSettings, settings.voteEpoch, storedSummary]);

  // Debounced non-biased search per category
  useEffect(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    for (const { key } of CATEGORIES) {
      const q = cats[key].query.trim();
      const isExactNum = /^\d+$/.test(q) && Number(q) >= 0 && Number(q) <= 300;
      const normLetters = normalizeText(q).replace(/[^a-z0-9]/g, '');
      const canSearch = isExactNum || normLetters.length >= 2;

      if (!canSearch) {
        if (cats[key].hasSearched || cats[key].results.length > 0 || cats[key].searching) {
          setCats((prev) => ({
            ...prev,
            [key]: { ...prev[key], results: [], hasSearched: false, searching: false },
          }));
        }
        continue;
      }

      const timer = setTimeout(async () => {
        setCats((prev) => ({
          ...prev,
          [key]: { ...prev[key], searching: true },
        }));
        try {
          const found = await searchParticipantsNonBiased(q);
          setCats((prev) => {
            if (prev[key].query.trim() !== q) return prev;
            return {
              ...prev,
              [key]: {
                ...prev[key],
                results: found,
                hasSearched: true,
                searching: false,
              },
            };
          });
        } catch {
          setCats((prev) => ({
            ...prev,
            [key]: { ...prev[key], searching: false, hasSearched: true },
          }));
        }
      }, 180);

      timers.push(timer);
    }

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [cats.jersey.query, cats.comp.query]);

  // Lookup participant info when typing "Nº post-it" (0-300)
  useEffect(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    for (const { key } of CATEGORIES) {
      const txt = cats[key].numText.trim();
      if (txt === '') {
        if (cats[key].numMsg !== '' || cats[key].numValidTarget !== null || cats[key].numErr) {
          setCats((prev) => ({
            ...prev,
            [key]: { ...prev[key], numMsg: '', numErr: false, numValidTarget: null },
          }));
        }
        continue;
      }

      const n = Number(txt);
      if (!/^\d+$/.test(txt) || n < 0 || n > 300) {
        setCats((prev) => ({
          ...prev,
          [key]: {
            ...prev[key],
            numMsg: 'Tiene que ser un número entre 0 y 300.',
            numErr: true,
            numValidTarget: null,
          },
        }));
        continue;
      }

      const timer = setTimeout(async () => {
        try {
          const p = await lookupParticipantByNumber(n);
          setCats((prev) => {
            if (prev[key].numText.trim() !== txt) return prev;
            if (p) {
              return {
                ...prev,
                [key]: {
                  ...prev[key],
                  numMsg: `El #${n} es ${p.name} (${p.department}). Voto válido.`,
                  numErr: false,
                  numValidTarget: n,
                },
              };
            }
            return {
              ...prev,
              [key]: {
                ...prev,
                numMsg: `El #${n} no está inscrito, pero el voto cuenta igual.`,
                numErr: false,
                numValidTarget: n,
              },
            };
          });
        } catch {
          setCats((prev) => ({
            ...prev,
            [key]: {
              ...prev[key],
              numMsg: `El #${n} contará como voto válido.`,
              numErr: false,
              numValidTarget: n,
            },
          }));
        }
      }, 150);

      timers.push(timer);
    }

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [cats.jersey.numText, cats.comp.numText]);

  function getCategoryChoice(key: CategoryKey): {
    ok: boolean;
    targetNumber: number | null;
    label: string;
  } {
    const c = cats[key];
    if (c.selected) {
      return {
        ok: true,
        targetNumber: c.selected.number,
        label: `#${c.selected.number} · ${c.selected.name}`,
      };
    }
    if (c.numValidTarget !== null) {
      const txt = c.numText.trim();
      const matchedName = c.numMsg.match(/^El #\d+ es (.+?) \(/);
      return {
        ok: true,
        targetNumber: c.numValidTarget,
        label: matchedName
          ? `#${txt} · ${matchedName[1]}`
          : `#${txt} · sin inscribir`,
      };
    }
    return { ok: false, targetNumber: null, label: '' };
  }

  const jerseyChoice = getCategoryChoice('jersey');
  const compChoice = getCategoryChoice('comp');
  const ready = jerseyChoice.ok && compChoice.ok && !submitting;

  async function handleSend() {
    if (!ready || jerseyChoice.targetNumber === null || compChoice.targetNumber === null) {
      return;
    }
    setSubmitError('');
    setSubmitting(true);

    const epoch = settings.voteEpoch || 1;
    const effectiveDeviceId = epoch > 1 ? `${deviceId}-e${epoch}` : deviceId;

    try {
      await submitPairedVote(
        effectiveDeviceId,
        jerseyChoice.targetNumber,
        compChoice.targetNumber,
      );
      const nextState: StoredVoteState = {
        epoch,
        items: [
          { cat: 'Mejor ugly sweater', pick: jerseyChoice.label },
          { cat: 'Mejor complemento', pick: compChoice.label },
        ],
      };
      try {
        localStorage.setItem(VOTED_SUMMARY_KEY, JSON.stringify(nextState));
      } catch {
        // Ignore storage error
      }
      setStoredSummary(nextState);
    } catch (err) {
      if (err instanceof Error && err.message === 'VOTE_REJECTED_OR_ALREADY_VOTED') {
        if (!settings.votingOpen) {
          setSubmitError('La votación está cerrada en este momento.');
        } else {
          const fallbackState: StoredVoteState = {
            epoch,
            items: [
              { cat: 'Mejor ugly sweater', pick: jerseyChoice.label },
              { cat: 'Mejor complemento', pick: compChoice.label },
            ],
          };
          try {
            localStorage.setItem(VOTED_SUMMARY_KEY, JSON.stringify(fallbackState));
          } catch {
            // Ignore
          }
          setStoredSummary(fallbackState);
        }
      } else {
        setSubmitError('No se pudieron enviar los votos. Inténtalo de nuevo.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const alreadyVoted =
    !loadingSettings &&
    storedSummary !== null &&
    storedSummary.epoch === (settings.voteEpoch || 1);

  return (
    <div className="min-h-screen bg-[#124432] text-[#F6ECDC] flex flex-col">
      <KnitBanner dark />

      <main className="flex-1 w-full max-w-[460px] mx-auto px-5 pt-6 pb-10 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[40px] px-2 -ml-2 rounded-none text-sm font-medium text-[#F6ECDC]/80 bg-transparent border-0 cursor-pointer hover:text-[#F6ECDC]"
          >
            ← Portada
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <span
            className={`self-start inline-flex items-center gap-1.5 rounded-none border px-2.5 py-1 text-[12.5px] font-semibold ${
              settings.votingOpen
                ? 'bg-[#0D3526] border-[#F6ECDC]/25 text-[#F6ECDC]'
                : 'bg-[#0D3526] border-[#F6ECDC]/15 text-[#F6ECDC]/65'
            }`}
          >
            <svg width="7" height="7" aria-hidden="true">
              <circle
                cx="3.5"
                cy="3.5"
                r="3.5"
                fill={settings.votingOpen ? '#E9B43A' : '#8A9D93'}
              />
            </svg>
            {settings.votingOpen ? 'Votación abierta' : 'Votación cerrada'}
          </span>

          <h1 className="font-display text-[34px] leading-[1.03] text-[#F6ECDC] m-0">
            VOTACIÓN
          </h1>
          <p className="text-[14px] leading-[1.45] text-[#F6ECDC]/75 m-0">
            Elige un número en cada categoría.
          </p>
        </div>

        {alreadyVoted ? (
          <div className="bg-[#FFFDF8] text-[#1B1B1B] rounded-none p-6 flex flex-col gap-3.5">
            <h2 className="font-display text-[28px] text-[#124432] m-0">
              ¡VOTOS ENVIADOS!
            </h2>
            {storedSummary?.items.map((s) => (
              <div
                key={s.cat}
                className="flex justify-between gap-3 border-t border-[#E3DCCB] pt-3 text-[15px]"
              >
                <span className="text-[#5B6159]">{s.cat}</span>
                <span className="font-bold text-right">{s.pick}</span>
              </div>
            ))}
            <div className="flex items-center gap-2.5 bg-[#F6ECDC] rounded-none px-3.5 py-3 text-[14px] text-[#3F453E]">
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
                <rect x="7" y="2" width="10" height="20" rx="2" stroke="#124432" strokeWidth="2" fill="none" />
                <path d="M11 18h2" stroke="#124432" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <span>Este dispositivo ya ha votado.</span>
            </div>
          </div>
        ) : loadingSettings ? (
          <div className="bg-[#0D3526] border border-[#F6ECDC]/20 rounded-none p-6 text-[15px] text-[#F6ECDC]/80">
            Cargando votación…
          </div>
        ) : !settings.votingOpen ? (
          <div className="bg-[#0D3526] border border-[#F6ECDC]/20 rounded-none p-6 flex flex-col gap-4">
            <h2 className="font-display text-2xl text-[#F6ECDC] m-0">
              VOTACIÓN CERRADA
            </h2>
            <p className="m-0 text-[14px] leading-[1.45] text-[#F6ECDC]/75">
              La votación aún no está abierta.
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="h-11 rounded-none border border-[#F6ECDC]/35 bg-transparent text-[#F6ECDC] font-medium text-sm cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors"
            >
              Volver a portada
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-[18px]">
            {CATEGORIES.map(({ key, title }) => {
              const c = cats[key];
              const choice = getCategoryChoice(key);
              const searchId = `q-${key}`;
              const numId = `n-${key}`;

              return (
                <section
                  key={key}
                  className="bg-[#FFFDF8] text-[#1B1B1B] rounded-none p-5 flex flex-col gap-3"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="font-display text-[23px] leading-tight text-[#124432] m-0">
                      {title}
                    </h2>
                    <span
                      className={`text-[13px] font-semibold shrink-0 ${
                        choice.ok ? 'text-[#124432]' : 'text-[#6B6B6B]'
                      }`}
                    >
                      {choice.ok ? 'Elegido' : 'Sin elegir'}
                    </span>
                  </div>

                  {c.selected && (
                    <div className="flex items-center justify-between gap-3 bg-[#EEF5EF] border border-[#124432]/30 rounded-none px-3 py-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 shrink-0 bg-[#E9B43A] flex items-center justify-center font-display-num text-[17px] text-[#1B1B1B]">
                          {c.selected.number}
                        </span>
                        <div className="flex flex-col min-w-0">
                          <span className="text-[15px] font-semibold text-[#1B1B1B] truncate">
                            {c.selected.name}
                          </span>
                          <span className="text-[13px] text-[#5B6159]">
                            {c.selected.department}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setCats((prev) => ({
                            ...prev,
                            [key]: { ...prev[key], selected: null },
                          }))
                        }
                        className="min-h-[34px] px-2.5 text-[13px] font-medium text-[#124432] bg-transparent border border-[#124432]/25 rounded-none cursor-pointer shrink-0 hover:bg-[#124432]/5"
                      >
                        Cambiar
                      </button>
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={searchId} className="text-[14px] font-semibold">
                      Buscar participante
                    </label>
                    <input
                      id={searchId}
                      type="text"
                      value={c.query}
                      onChange={(e) =>
                        setCats((prev) => ({
                          ...prev,
                          [key]: { ...prev[key], query: e.target.value },
                        }))
                      }
                      placeholder="Nombre o número"
                      autoComplete="off"
                      className="h-[46px] border border-[#B9B3A3] rounded-none px-[14px] text-[15px] bg-white box-border"
                    />
                    <span className="text-[12.5px] text-[#5B6159]">
                      Escribe al menos 2 letras del nombre o el número exacto
                    </span>
                  </div>

                  {c.results.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      {c.results.map((p) => {
                        const isSelected = c.selected?.number === p.number;
                        return (
                          <button
                            key={p.number}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() =>
                              setCats((prev) => ({
                                ...prev,
                                [key]: {
                                  ...prev[key],
                                  selected: isSelected ? null : p,
                                  numText: '',
                                  numMsg: '',
                                  numErr: false,
                                  numValidTarget: null,
                                },
                              }))
                            }
                            className={`flex items-center gap-3 min-h-[46px] px-2.5 py-1.5 rounded-none border cursor-pointer text-left transition-colors ${
                              isSelected
                                ? 'border-[#124432] bg-[#EEF5EF]'
                                : 'border-[#E3DCCB] bg-white hover:border-[#124432]/50'
                            }`}
                          >
                            <span className="w-9 h-9 shrink-0 bg-[#E9B43A] flex items-center justify-center font-display-num text-[17px] text-[#1B1B1B]">
                              {p.number}
                            </span>
                            <span className="flex flex-col flex-1 min-w-0">
                              <span className="text-[15px] font-semibold text-[#1B1B1B] truncate">
                                {p.name}
                              </span>
                              <span className="text-[12.5px] text-[#5B6159]">
                                {p.department}
                              </span>
                            </span>
                            {isSelected && (
                              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                                <path
                                  d="M5 12.5l4.5 4.5L19 7.5"
                                  stroke="#124432"
                                  strokeWidth="2.5"
                                  fill="none"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {!c.searching && c.hasSearched && c.results.length === 0 && (
                    <span className="text-[14px] text-[#5B6159] px-0.5 py-1">
                      Nadie con ese nombre. Prueba con el número del post-it.
                    </span>
                  )}

                  <div className="flex items-center gap-2.5 text-[#5B6159] text-[13px]">
                    <span className="flex-1 h-px bg-[#E3DCCB]" />
                    <span>o escribe un número (0–300)</span>
                    <span className="flex-1 h-px bg-[#E3DCCB]" />
                  </div>

                  <div className="flex gap-2.5 items-center">
                    <label
                      htmlFor={numId}
                      className="text-[14px] font-semibold whitespace-nowrap"
                    >
                      Nº post-it
                    </label>
                    <input
                      id={numId}
                      type="text"
                      inputMode="numeric"
                      value={c.numText}
                      maxLength={3}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/\D/g, '');
                        setCats((prev) => ({
                          ...prev,
                          [key]: {
                            ...prev[key],
                            numText: clean,
                            selected: null,
                          },
                        }));
                      }}
                      placeholder="213"
                      className="h-[44px] w-[104px] border border-[#B9B3A3] rounded-none px-[12px] text-[17px] font-bold bg-white box-border font-display-num"
                    />
                  </div>

                  {c.numMsg && (
                    <span
                      role="status"
                      className={`text-[13.5px] font-semibold ${
                        c.numErr ? 'text-[#C62828]' : 'text-[#124432]'
                      }`}
                    >
                      {c.numMsg}
                    </span>
                  )}
                </section>
              );
            })}

            {submitError && (
              <div
                role="alert"
                className="bg-[#FFFDF8] border border-[#C62828] rounded-none px-4 py-3 text-[14px] font-semibold text-[#C62828]"
              >
                {submitError}
              </div>
            )}

            <button
              type="button"
              disabled={!ready}
              onClick={handleSend}
              className={`h-[48px] border-0 rounded-none font-semibold text-[15px] tracking-wide transition-colors ${
                ready
                  ? 'bg-[#C62828] text-white cursor-pointer hover:brightness-110'
                  : 'bg-[#FFFDF8]/15 text-[#F6ECDC]/45 cursor-not-allowed'
              }`}
            >
              {submitting ? 'Enviando votos…' : 'Enviar votos'}
            </button>

            <p className="m-0 text-[13px] text-[#F6ECDC]/65 text-center">
              Máximo 1 voto por dispositivo.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
