import { useState } from 'react';

interface TugBannerProps {
  className?: string;
  heightClass?: string;
  alt?: string;
}

export function TugBanner({
  className = '',
  heightClass = 'h-48 sm:h-60',
  alt = 'TUG777',
}: TugBannerProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#050505] border border-[#d4af37]/30 ${heightClass} ${className}`}
    >
      {!imgFailed ? (
        <img
          src="/tug777-banner.jpg"
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover object-center"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.18)_0%,#050505_70%)] px-6 text-center">
          <span className="tug777-gold-text text-5xl sm:text-6xl tracking-[0.14em]">
            TUG777
          </span>
          <span className="mt-2 text-xs tracking-[0.28em] text-[#d4af37]/80 uppercase">
            Platform Apps
          </span>
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20"
      />
    </div>
  );
}

export function TugGlobalWatermarks() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 flex select-none items-center justify-center overflow-hidden"
    >
      <div className="grid -rotate-[18deg] grid-cols-2 gap-24 opacity-[0.045]">
        {Array.from({ length: 6 }).map((_, idx) => (
          <span
            key={idx}
            className="font-['Outfit'] text-7xl sm:text-8xl font-black italic tracking-[0.14em] text-[#d4af37]"
          >
            TUG777
          </span>
        ))}
      </div>
    </div>
  );
}
