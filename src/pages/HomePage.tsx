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
    <div className="min-h-screen bg-[#F6ECDC] text-[#1B1B1B] flex flex-col">
      <KnitBanner />

      <main className="flex-1 flex flex-col items-center justify-center px-5 py-6 sm:py-8">
        <div className="w-full max-w-[420px] flex flex-col gap-5 items-center">
          <img
            src="/assets/aistudio/0001-1277296059570146295_604a66c4.png"
            alt="Cartel Ugly Sweater Day · Viernes 18 de diciembre, 11:30"
            className="w-full max-h-[62vh] mx-auto block object-contain"
          />

          <div className="w-full flex flex-col gap-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!regOpen}
                onClick={() => navigate('/inscripcion')}
                className={`h-[52px] w-full rounded-none font-bold text-[16px] border-0 transition-transform active:scale-[0.99] ${
                  regOpen
                    ? 'bg-[#C62828] text-white cursor-pointer hover:brightness-95'
                    : 'bg-[#9AA39A] text-white cursor-not-allowed opacity-85'
                }`}
              >
                {regOpen ? 'Inscribirme' : 'Inscribirme · Cerrada'}
              </button>

              <button
                type="button"
                disabled={!voteOpen}
                onClick={() => navigate('/votar')}
                className={`h-[52px] w-full rounded-none font-bold text-[16px] transition-transform active:scale-[0.99] ${
                  voteOpen
                    ? 'bg-[#0F4A31] text-white border-0 cursor-pointer hover:brightness-110'
                    : 'bg-transparent text-[#5B6159] border-2 border-[#B9B3A3] cursor-not-allowed'
                }`}
              >
                {voteOpen ? 'Votar' : 'Votar · Cerrada'}
              </button>
            </div>

            {publicResults && (
              <button
                type="button"
                onClick={() => navigate('/recuento')}
                className="h-[52px] w-full rounded-none border-2 border-[#0F4A31] bg-[#E9B43A] text-[#0F4A31] font-extrabold text-[16px] cursor-pointer hover:brightness-95 transition-transform active:scale-[0.99]"
              >
                Recuento
              </button>
            )}
          </div>

          <nav
            aria-label="Accesos de organización"
            className="flex items-center justify-center gap-5 text-[13px] font-medium text-[#5B6159]"
          >
            <a
              href="/admin"
              onClick={(e) => {
                e.preventDefault();
                navigate('/admin');
              }}
              className="text-[#0F4A31] underline-offset-4 hover:underline py-1 px-1"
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
              className="text-[#0F4A31] underline-offset-4 hover:underline py-1 px-1"
            >
              Recuento
            </a>
          </nav>
        </div>
      </main>
    </div>
  );
}
