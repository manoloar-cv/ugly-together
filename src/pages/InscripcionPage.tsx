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
    <div className="min-h-screen bg-[#F6ECDC] text-[#1B1B1B] flex flex-col">
      <KnitBanner />

      <main className="flex-1 w-full max-w-[440px] mx-auto px-6 pt-6 pb-8 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[44px] px-3 -ml-3 rounded-xl text-sm font-semibold text-[#0F4A31] bg-transparent border-0 cursor-pointer hover:bg-[#0F4A31]/5"
          >
            ← Portada
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <span className="font-subtitle text-[14px] tracking-[0.08em] uppercase text-[#C62828]">
            Navidad · Inscripción
          </span>
          <h1 className="font-display text-[36px] leading-[1.03] text-[#0F4A31] m-0">
            JERSEY FEO Y COMPLEMENTO FEO
          </h1>
          <p className="text-[15px] leading-[1.45] text-[#5B6159] m-0">
            Apúntate una vez y participas en las dos categorías.
          </p>
        </div>

        {loadingSettings ? (
          <div className="bg-[#FFFDF8] border-2 border-[#0F4A31] rounded-[18px] p-6 text-[15px] text-[#5B6159]">
            Comprobando estado de la inscripción…
          </div>
        ) : !settings.registrationOpen && step === 'form' ? (
          <div className="bg-[#FFFDF8] border-2 border-[#0F4A31] rounded-[18px] p-6 flex flex-col gap-4">
            <h2 className="font-display text-2xl text-[#0F4A31] m-0">Inscripción cerrada</h2>
            <p className="text-[15px] leading-[1.45] text-[#5B6159] m-0">
              Ahora mismo no está abierto el registro de participantes. Si ya tienes número, ve a votar cuando empiece la votación.
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="h-12 rounded-[14px] border-2 border-[#0F4A31] bg-transparent text-[#0F4A31] font-semibold text-base cursor-pointer"
            >
              Volver a la portada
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
                className="h-[52px] border-2 border-[#0F4A31] rounded-[12px] px-[14px] text-[17px] bg-[#FFFDF8] text-[#1B1B1B] box-border"
              />
              {dupError ? (
                <span role="alert" className="text-[13px] font-semibold text-[#C62828]">
                  Ya hay alguien inscrito con este nombre en {dept}. Si no eres tú, añade tu segundo apellido.
                </span>
              ) : (
                <span className="text-[13px] leading-[1.4] text-[#5B6159]">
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
                      className={`min-h-[52px] rounded-[12px] border-2 border-[#0F4A31] font-semibold text-[15px] cursor-pointer py-[6px] px-2 transition-colors ${
                        selected
                          ? 'bg-[#0F4A31] text-white'
                          : 'bg-[#FFFDF8] text-[#0F4A31]'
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
                className="bg-[#FFFDF8] border-2 border-[#C62828] rounded-[12px] px-4 py-3 text-[14px] font-semibold text-[#C62828]"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={!valid}
              className={`h-[56px] border-0 rounded-[14px] text-white font-bold text-[17px] transition-colors ${
                valid
                  ? 'bg-[#C62828] cursor-pointer hover:brightness-95'
                  : 'bg-[#9AA39A] cursor-not-allowed'
              }`}
            >
              {submitting ? 'Asignando número…' : 'Inscribirme y ver mi número'}
            </button>
          </form>
        ) : (
          <div className="flex flex-col items-center gap-[22px] text-center pt-1">
            <p className="m-0 text-[17px] font-semibold">
              ¡Hecho, {firstName}! Tu número es
            </p>
            <div
              className="w-[210px] h-[210px] bg-[#E9B43A] shadow-[0_12px_24px_rgba(0,0,0,0.18)] -rotate-3 flex flex-col items-center justify-center gap-0.5 select-none"
            >
              <span className="font-display-num text-[116px] leading-none text-[#1B1B1B]">
                {assigned?.number}
              </span>
              <span className="text-[14px] font-semibold text-[#3B3414]">
                {assigned?.department}
              </span>
            </div>
            <p className="m-0 text-[15px] leading-[1.45] text-[#5B6159] max-w-[310px]">
              Escríbelo bien grande en un post-it y pégatelo en el pecho. Es el número que usará la gente para votarte.
            </p>
            <button
              type="button"
              onClick={resetForm}
              className="h-[52px] w-full border-2 border-[#0F4A31] rounded-[14px] bg-transparent text-[#0F4A31] font-semibold text-[16px] cursor-pointer"
            >
              Inscribir a otra persona
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
