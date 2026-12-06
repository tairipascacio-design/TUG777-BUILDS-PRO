import { useEffect, useState } from 'react';
import { GoldParticlesCanvas } from './GoldParticlesCanvas';
import { TugBanner } from './TugBrandMarks';

interface SplashScreenProps {
  onComplete: () => void;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [progress, setProgress] = useState(14);

  useEffect(() => {
    const start = Date.now();
    const duration = 1250;
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(timer);
        window.setTimeout(onComplete, 160);
      }
    }, 32);
    return () => window.clearInterval(timer);
  }, [onComplete]);

  return (
    <div
      data-testid="tug777-splash"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black px-6"
    >
      <GoldParticlesCanvas density={65} className="fixed inset-0 h-full w-full" />

      <div className="relative z-10 flex w-full max-w-xl flex-col items-center text-center">
        <div className="mb-6 w-full overflow-hidden rounded-xl border border-[#d4af37]/40 shadow-[0_0_50px_rgba(212,175,55,0.18)]">
          <TugBanner heightClass="h-44 sm:h-56" />
        </div>

        <h1 className="tug777-gold-text text-5xl sm:text-6xl tracking-[0.12em]">
          TUG777
        </h1>
        <p className="mt-2 text-xs tracking-[0.26em] text-[#d4af37]/80">
          PLATFORM APPS
        </p>

        <div className="mt-8 w-full max-w-sm">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-900 border border-[#d4af37]/25">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#8a6618] via-[#d4af37] to-[#fff3b0] transition-all duration-75"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between text-xs font-mono tabular-nums text-neutral-400">
            <span>Inicializando workspace y topología</span>
            <span className="text-[#d4af37]">{progress}%</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onComplete}
          className="mt-6 rounded-md border border-[#d4af37]/30 bg-neutral-950/80 px-4 py-1.5 text-xs font-medium text-[#d4af37] transition hover:border-[#d4af37] hover:text-[#fff3b0]"
        >
          Entrar al panel
        </button>
      </div>
    </div>
  );
}
