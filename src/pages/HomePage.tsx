import { KnitBanner } from '../components/KnitBanner';
import type { ContestSettings } from '../shared/contest';

interface HomePageProps {
  settings: ContestSettings;
  loading: boolean;
  navigate: (to: string) => void;
}

export function HomePage({ settings, loading, navigate }: HomePageProps) {
  const regOpen = !loading && settings.registrationOpen;
  const voteOpen = !loading && settings.votingOpen;
  const publicResults = !loading && settings.resultsPublic;

  return (
    <div className="min-h-screen bg-[#124432] text-[#F6ECDC] flex flex-col">
      <KnitBanner dark />

      <main className="flex-1 flex flex-col items-center justify-center px-5 py-6 sm:py-8">
        <div className="w-full max-w-[440px] flex flex-col gap-5 items-center">
          <img
            src="/assets/aistudio/0001-298889075041363442_52621681.png"
            alt="Cartel Ugly Sweater Day · Aduanas, Control Stock, Tech, Transporte"
            className="w-full max-h-[64vh] mx-auto block object-contain"
          />

          <div className="w-full flex flex-col gap-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!regOpen}
                onClick={() => navigate('/inscripcion')}
                className={`h-[46px] w-full rounded-none font-semibold text-[15px] tracking-wide transition-colors ${
                  regOpen
                    ? 'bg-[#C62828] text-white border-0 cursor-pointer hover:brightness-110'
                    : 'bg-transparent text-[#F6ECDC]/45 border border-[#F6ECDC]/25 cursor-not-allowed'
                }`}
              >
                {regOpen ? 'Inscribirme' : 'Inscribirme · Cerrada'}
              </button>

              <button
                type="button"
                disabled={!voteOpen}
                onClick={() => navigate('/votar')}
                className={`h-[46px] w-full rounded-none font-semibold text-[15px] tracking-wide transition-colors ${
                  voteOpen
                    ? 'bg-[#FFFDF8] text-[#124432] border-0 cursor-pointer hover:bg-[#F6ECDC]'
                    : 'bg-transparent text-[#F6ECDC]/45 border border-[#F6ECDC]/25 cursor-not-allowed'
                }`}
              >
                {voteOpen ? 'Votar' : 'Votar · Cerrada'}
              </button>
            </div>

            {publicResults && (
              <button
                type="button"
                onClick={() => navigate('/recuento')}
                className="h-[46px] w-full rounded-none border-0 bg-[#E9B43A] text-[#124432] font-semibold text-[15px] tracking-wide cursor-pointer hover:brightness-95 transition-colors"
              >
                Recuento
              </button>
            )}
          </div>

          <nav
            aria-label="Accesos de organización"
            className="flex items-center justify-center gap-5 text-[13px] font-medium text-[#F6ECDC]/65"
          >
            <a
              href="/admin"
              onClick={(e) => {
                e.preventDefault();
                navigate('/admin');
              }}
              className="text-[#F6ECDC]/85 underline-offset-4 hover:underline py-1 px-1"
            >
              Panel admin
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="/recuento"
              onClick={(e) => {
                e.preventDefault();
                navigate('/recuento');
              }}
              className="text-[#F6ECDC]/85 underline-offset-4 hover:underline py-1 px-1"
            >
              Recuento
            </a>
          </nav>
        </div>
      </main>
    </div>
  );
}
