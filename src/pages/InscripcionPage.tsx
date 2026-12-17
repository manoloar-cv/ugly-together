import { useEffect, useState, type FormEvent } from 'react';
import { KnitBanner } from '../components/KnitBanner';
import { checkDuplicateParticipant, registerParticipant } from '../lib/contestService';
import {
  DEPARTMENTS,
  type ContestSettings,
  type Department,
  normalizeText,
} from '../shared/contest';

interface InscripcionPageProps {
  settings: ContestSettings;
  loadingSettings: boolean;
  navigate: (to: string) => void;
}

export function InscripcionPage({
  settings,
  loadingSettings,
  navigate,
}: InscripcionPageProps) {
  const [step, setStep] = useState<'form' | 'done'>('form');
  const [name, setName] = useState('');
  const [dept, setDept] = useState<Department | null>(null);
  const [dupError, setDupError] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [assigned, setAssigned] = useState<{
    number: number;
    name: string;
    department: Department;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const norm = normalizeText(name);
    if (!dept || norm.length < 3) {
      setDupError(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await checkDuplicateParticipant(name, dept);
        if (!cancelled) {
          setDupError(res.duplicate);
        }
      } catch {
        // Silently ignore transient check error; server transaction validates again on submit.
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [name, dept]);

  const valid = name.trim().length > 2 && dept !== null && !dupError && !submitting;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!valid || !dept) return;
    setSubmitError('');
    setSubmitting(true);

    try {
      const result = await registerParticipant(name, dept);
      setAssigned(result);
      setStep('done');
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'DUPLICATE_PARTICIPANT') {
          setDupError(true);
        } else if (err.message === 'REGISTRATION_CLOSED') {
          setSubmitError('La inscripción está cerrada en este momento.');
        } else if (err.message === 'NO_NUMBERS_LEFT') {
          setSubmitError('No quedan números libres del 1 al 300.');
        } else {
          setSubmitError('No se pudo completar la inscripción. Inténtalo de nuevo.');
        }
      } else {
        setSubmitError('No se pudo completar la inscripción.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setStep('form');
    setName('');
    setDept(null);
    setDupError(false);
    setSubmitError('');
    setAssigned(null);
  }

  const firstName = (assigned?.name || name).trim().split(' ')[0] || 'listo';

  return (
    <div className="min-h-screen bg-[#124432] text-[#F6ECDC] flex flex-col">
      <KnitBanner dark />

      <main className="flex-1 w-full max-w-[440px] mx-auto px-6 pt-6 pb-8 flex flex-col gap-5">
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
          <span className="font-subtitle text-[13px] tracking-[0.08em] uppercase text-[#E9B43A]">
            Inscripción
          </span>
          <h1 className="font-display text-[36px] leading-[1.03] text-[#F6ECDC] m-0">
            UGLY SWEATER DAY
          </h1>
          <p className="text-[14px] leading-[1.45] text-[#F6ECDC]/75 m-0">
            Una inscripción vale para las dos categorías.
          </p>
        </div>

        {loadingSettings ? (
          <div className="bg-[#0D3526] border border-[#F6ECDC]/20 rounded-none p-6 text-[15px] text-[#F6ECDC]/80">
            Comprobando estado de la inscripción…
          </div>
        ) : !settings.registrationOpen && step === 'form' ? (
          <div className="bg-[#0D3526] border border-[#F6ECDC]/20 rounded-none p-6 flex flex-col gap-4">
            <h2 className="font-display text-2xl text-[#F6ECDC] m-0">Inscripción cerrada</h2>
            <p className="text-[14px] leading-[1.45] text-[#F6ECDC]/75 m-0">
              El registro no está abierto ahora mismo.
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="h-11 rounded-none border border-[#F6ECDC]/35 bg-transparent text-[#F6ECDC] font-medium text-sm cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors"
            >
              Volver a portada
            </button>
          </div>
        ) : step === 'form' ? (
          <form onSubmit={handleSubmit} className="flex flex-col gap-[22px]">
            <div className="flex flex-col gap-2">
              <label htmlFor="nombre" className="font-semibold text-[15px]">
                Nombre y apellido
              </label>
              <input
                id="nombre"
                type="text"
                value={name}
                maxLength={100}
                onChange={(e) => {
                  setName(e.target.value);
                  setSubmitError('');
                }}
                placeholder="Ej. Laura Martín"
                autoComplete="off"
                className="h-[48px] border border-[#F6ECDC]/35 rounded-none px-[14px] text-[16px] bg-[#FFFDF8] text-[#1B1B1B] box-border"
              />
              {dupError ? (
                <span role="alert" className="text-[13px] font-semibold text-[#E9B43A]">
                  Ya hay alguien inscrito con este nombre en {dept}. Si no eres tú, añade tu segundo apellido.
                </span>
              ) : (
                <span className="text-[13px] leading-[1.4] text-[#F6ECDC]/65">
                  No se puede repetir nombre dentro del mismo departamento.
                </span>
              )}
            </div>

            <fieldset className="border-0 m-0 p-0 min-w-0">
              <legend className="font-semibold text-[15px] p-0 mb-[10px]">
                Departamento
              </legend>
              <div className="grid grid-cols-2 gap-[10px]">
                {DEPARTMENTS.map((d) => {
                  const selected = dept === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setDept(d);
                        setSubmitError('');
                      }}
                      aria-pressed={selected}
                      className={`min-h-[46px] rounded-none border font-medium text-[14px] cursor-pointer py-1.5 px-2 transition-colors ${
                        selected
                          ? 'bg-[#FFFDF8] text-[#124432] border-[#FFFDF8] font-semibold'
                          : 'bg-transparent text-[#F6ECDC] border-[#F6ECDC]/30 hover:border-[#F6ECDC]/60'
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {submitError && (
              <div
                role="alert"
                className="bg-[#FFFDF8] border border-[#C62828] rounded-none px-4 py-3 text-[14px] font-semibold text-[#C62828]"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={!valid}
              className={`h-[48px] border-0 rounded-none font-semibold text-[15px] tracking-wide transition-colors ${
                valid
                  ? 'bg-[#C62828] text-white cursor-pointer hover:brightness-110'
                  : 'bg-[#FFFDF8]/15 text-[#F6ECDC]/45 cursor-not-allowed'
              }`}
            >
              {submitting ? 'Asignando número…' : 'Inscribirme'}
            </button>
          </form>
        ) : (
          <div className="flex flex-col items-center gap-[22px] text-center pt-1">
            <p className="m-0 text-[17px] font-semibold text-[#F6ECDC]">
              ¡Listo, {firstName}! Tu número:
            </p>
            <div
              className="w-[210px] h-[210px] bg-[#E9B43A] shadow-[0_12px_24px_rgba(0,0,0,0.25)] -rotate-3 flex flex-col items-center justify-center gap-0.5 select-none"
            >
              <span className="font-display-num text-[116px] leading-none text-[#1B1B1B]">
                {assigned?.number}
              </span>
              <span className="text-[14px] font-semibold text-[#3B3414]">
                {assigned?.department}
              </span>
            </div>
            <p className="m-0 text-[14px] leading-[1.45] text-[#F6ECDC]/80 max-w-[300px]">
              Anótalo en tu post-it para que puedan votarte.
            </p>
            <button
              type="button"
              onClick={resetForm}
              className="h-[46px] w-full border border-[#F6ECDC]/35 rounded-none bg-transparent text-[#F6ECDC] font-medium text-[15px] cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors"
            >
              Nueva inscripción
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
