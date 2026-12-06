import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  PackageCheck,
  QrCode,
  Share2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { BuildRecord, formatBytes } from '../types/tug777';
import { TugBanner } from './TugBrandMarks';
import { tugFetch } from '../utils/api';

interface DistributionViewProps {
  builds: BuildRecord[];
  selectedBuildId: string | null;
  onSelectBuild: (id: string) => void;
}

export function DeliveryCard({
  build,
  isPublicShare = false,
}: {
  build: BuildRecord;
  isPublicShare?: boolean;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [fullShareUrl, setFullShareUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const isDirectApk = build.target === 'apk' && Boolean(build.artifactName?.endsWith('.apk'));
  const isPlayBundle = build.target === 'aab';

  useEffect(() => {
    let cancelled = false;
    setQrDataUrl(null);
    if (!build.downloadUrl) return;

    const endpoint = isPublicShare
      ? `/api/public/builds/${encodeURIComponent(build.id)}/qr`
      : `/api/builds/${encodeURIComponent(build.id)}/qr`;

    const fetcher = isPublicShare ? fetch : tugFetch;
    fetcher(endpoint)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.ok) {
          setQrDataUrl(data.qrAllowed ? data.qrDataUrl : null);
          setFullShareUrl(data.shareUrl || `${window.location.origin}/descarga/${build.id}`);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [build.id, build.downloadUrl, isPublicShare]);

  const handleCopyLink = async () => {
    const link = fullShareUrl || `${window.location.origin}/descarga/${build.id}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <article
      data-testid="delivery-card"
      className="overflow-hidden rounded-xl border border-[#d4af37]/45 bg-[#070707] shadow-[0_0_40px_rgba(212,175,55,0.12)]"
    >
      <TugBanner heightClass="h-44 sm:h-52" alt={`TUG777 — ${build.projectName}`} />

      <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12 md:items-center">
        <div className={`space-y-4 ${isDirectApk ? 'md:col-span-8' : 'md:col-span-12'}`}>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
              <span className="font-mono uppercase text-[#d4af37]">{build.target}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                v{build.version}
                {build.versionCode ? ` (code ${build.versionCode})` : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatBytes(build.fileSizeBytes)}</span>
            </div>
            <h3 className="mt-1 text-2xl font-bold text-white">{build.projectName}</h3>
            <p className="mt-0.5 font-mono text-xs text-neutral-400">{build.packageId}</p>
          </div>

          <div className="flex items-start gap-2.5 rounded-lg border border-neutral-800 bg-black/80 px-3.5 py-3 text-xs">
            {build.signed ? (
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-semibold text-neutral-200">{build.signatureLabel}</div>
              {build.sha256 && (
                <div className="truncate font-mono text-[11px] text-neutral-500">
                  SHA-256: {build.sha256}
                </div>
              )}
            </div>
          </div>

          {isPlayBundle && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#d4af37]/30 bg-black/80 px-3.5 py-2.5 text-xs text-neutral-300">
              <PackageCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#d4af37]" aria-hidden="true" />
              <span>
                Los archivos <strong className="text-white">.AAB</strong> están optimizados para publicación en Google Play Console y no se instalan directamente mediante QR en Android.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {build.downloadUrl && (
              <a
                href={build.downloadUrl}
                download={build.artifactName}
                className="tug777-gold-btn inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm whitespace-nowrap"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isPlayBundle
                    ? 'Paquete para Google Play Console'
                    : `Descargar ${build.artifactName || 'Artefacto'}`}
                </span>
              </a>
            )}

            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#d4af37]/45 bg-black px-4 py-2.5 text-xs font-semibold text-[#d4af37] hover:bg-neutral-900 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Enlace copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copiar enlace público</span>
                </>
              )}
            </button>

            {!isPublicShare && (
              <a
                href={`/descarga/${build.id}`}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-300 hover:text-[#fff3b0] whitespace-nowrap"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Abrir página de entrega</span>
              </a>
            )}
          </div>
        </div>

        {isDirectApk && (
          <div className="flex flex-col items-center justify-center rounded-xl border border-[#d4af37]/30 bg-black p-4 md:col-span-4">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Código QR de descarga para ${build.projectName}`}
                className="h-44 w-44 rounded-lg border border-[#d4af37]/30"
              />
            ) : (
              <div className="flex h-44 w-44 flex-col items-center justify-center gap-2 text-xs text-neutral-500">
                <QrCode className="h-8 w-8 text-[#d4af37]/50" aria-hidden="true" />
                <span>Generando QR...</span>
              </div>
            )}
            <span className="mt-2.5 text-center text-xs font-medium text-[#d4af37]">
              Escanea para instalar .APK en móvil
            </span>
          </div>
        )}
      </div>
    </article>
  );
}

export function DistributionView({
  builds,
  selectedBuildId,
  onSelectBuild,
}: DistributionViewProps) {
  const deliverableBuilds = builds.filter((b) => Boolean(b.downloadUrl));
  const activeBuild =
    deliverableBuilds.find((b) => b.id === selectedBuildId) || deliverableBuilds[0] || null;

  return (
    <div className="space-y-6">
      {deliverableBuilds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-neutral-400">Entregas disponibles:</span>
          {deliverableBuilds.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectBuild(b.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                activeBuild?.id === b.id
                  ? 'border-[#d4af37] bg-[#d4af37] text-black font-bold'
                  : 'border-neutral-800 bg-black text-neutral-300 hover:border-[#d4af37]/50'
              }`}
            >
              {b.projectName} · {b.target.toUpperCase()} v{b.version}
            </button>
          ))}
        </div>
      )}

      {activeBuild ? (
        <DeliveryCard build={activeBuild} />
      ) : (
        <div className="rounded-xl border border-dashed border-neutral-800 bg-[#070707] p-10 text-center">
          <p className="text-sm font-medium text-neutral-300">
            No hay artefactos compilados todavía.
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Compila cualquier proyecto en Web, .APK o .AAB para publicar su tarjeta de entrega aquí.
          </p>
        </div>
      )}
    </div>
  );
}
