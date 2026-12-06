import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { BuildRecord } from '../types/tug777';
import { GoldParticlesCanvas } from './GoldParticlesCanvas';
import { DeliveryCard } from './DistributionView';
import { TugGlobalWatermarks } from './TugBrandMarks';

interface PublicSharePageProps {
  buildId: string;
}

export function PublicSharePage({ buildId }: PublicSharePageProps) {
  const [build, setBuild] = useState<BuildRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/public/builds/${encodeURIComponent(buildId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.ok && data.build) {
          setBuild(data.build);
        } else {
          setError(data.error || 'Artefacto no encontrado.');
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [buildId]);

  return (
    <div className="relative min-h-screen bg-black text-neutral-100">
      <GoldParticlesCanvas density={35} className="fixed inset-0 h-full w-full" />
      <TugGlobalWatermarks />

      <header className="relative z-10 border-b border-[#d4af37]/30 bg-black/90 px-6 py-4 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
          <a href="/" className="flex flex-col whitespace-nowrap">
            <span className="tug777-gold-text text-xl leading-none tracking-[0.1em]">TUG777</span>
            <span className="mt-1 text-[10px] font-semibold tracking-[0.18em] text-[#d4af37]/85">
              PLATFORM APPS • DESCARGA DIRECTA
            </span>
          </a>

          <a
            href="/?autostart=1"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d4af37] hover:text-[#fff3b0] whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ir al Panel TUG777</span>
          </a>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-4xl px-4 py-10 sm:px-6">
        {loading ? (
          <div className="rounded-xl border border-neutral-800 bg-[#070707] p-12 text-center text-sm text-neutral-400">
            Cargando entrega oficial TUG777...
          </div>
        ) : error || !build ? (
          <div className="rounded-xl border border-rose-500/40 bg-[#070707] p-10 text-center text-sm text-rose-200">
            {error || 'No se encontró la entrega solicitada.'}
          </div>
        ) : (
          <DeliveryCard build={build} isPublicShare />
        )}
      </main>
    </div>
  );
}
