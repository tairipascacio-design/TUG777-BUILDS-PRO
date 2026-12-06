import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Hammer,
  Link2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  BuildRecord,
  formatBytes,
  LogEntry,
  ProjectRecord,
} from '../types/tug777';
import { tugFetch } from '../utils/api';

interface BuildAndSignConsoleProps {
  projects: ProjectRecord[];
  selectedProjectId: string | null;
  builds: BuildRecord[];
  logs: LogEntry[];
  onTriggerBuild: (projectId: string, target: 'web' | 'apk' | 'aab', version: string) => void;
  onProjectUpdated: (project: ProjectRecord) => void;
  onInspectDelivery: (buildId: string) => void;
}

export function BuildAndSignConsole({
  projects,
  selectedProjectId,
  builds,
  logs,
  onTriggerBuild,
  onProjectUpdated,
  onInspectDelivery,
}: BuildAndSignConsoleProps) {
  const [projectId, setProjectId] = useState<string>(selectedProjectId || projects[0]?.id || '');
  const [target, setTarget] = useState<'web' | 'apk' | 'aab'>('web');
  const [version, setVersion] = useState('1.0.0');

  // Optional Centralized Hub Connection per project
  const [hubBaseUrl, setHubBaseUrl] = useState('');
  const [hubAppId, setHubAppId] = useState('');
  const [hubSaving, setHubSaving] = useState(false);
  const [hubFeedback, setHubFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const consoleEndRef = useRef<HTMLDivElement | null>(null);

  const hasActiveBuild = builds.some((b) => b.status === 'running' || b.status === 'queued');
  const queuedCount = builds.filter((b) => b.status === 'queued').length;

  useEffect(() => {
    if (selectedProjectId) {
      setProjectId(selectedProjectId);
    } else if (!projectId && projects[0]) {
      setProjectId(projects[0].id);
    }
  }, [selectedProjectId, projects, projectId]);

  useEffect(() => {
    const activeProj = projects.find((p) => p.id === projectId);
    if (activeProj) {
      setVersion(activeProj.version || '1.0.0');
      setHubBaseUrl(activeProj.hubBaseUrl || '');
      setHubAppId(activeProj.hubAppId || '');
      setHubFeedback(null);
    }
  }, [projectId, projects]);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs.length]);

  const handleSubmitBuild = (e: FormEvent) => {
    e.preventDefault();
    if (!projectId) return;
    onTriggerBuild(projectId, target, version.trim() || '1.0.0');
  };

  const handleSaveHub = async (e: FormEvent) => {
    e.preventDefault();
    if (!projectId) return;
    setHubSaving(true);
    setHubFeedback(null);
    try {
      const resp = await tugFetch(`/api/projects/${encodeURIComponent(projectId)}/hub`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hubBaseUrl: hubBaseUrl.trim(),
          hubAppId: hubAppId.trim(),
        }),
      });
      const data = await resp.json();
      if (data.ok && data.project) {
        onProjectUpdated(data.project);
        setHubFeedback({
          ok: true,
          text:
            data.project.hubBaseUrl && data.project.hubAppId
              ? 'Conexión al Hub guardada. Se inyectará en la próxima compilación.'
              : 'Conexión al Hub desactivada para este proyecto.',
        });
      } else {
        setHubFeedback({ ok: false, text: data.error || 'Error guardando configuración del Hub.' });
      }
    } catch (err) {
      setHubFeedback({ ok: false, text: (err as Error).message });
    } finally {
      setHubSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left: Compiler Controls & Optional Hub Connection */}
      <div className="space-y-6 xl:col-span-5">
        <form
          onSubmit={handleSubmitBuild}
          className="rounded-xl border border-neutral-800 bg-[#070707] p-5 space-y-4"
        >
          <div className="border-b border-neutral-800 pb-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#fff3b0]">
                Motor de Compilación, Sello y Firma
              </h2>
              {hasActiveBuild && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#d4af37]/40 bg-black px-2 py-0.5 font-mono text-[11px] text-[#d4af37]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Cola: 1 activa{queuedCount > 0 ? ` · ${queuedCount} en espera` : ''}</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-neutral-400">
              Inyecta metadatos TUG777, marca de agua flotante con destellos y firma zipalign + apksigner v2/v3 (.APK) o jarsigner (.AAB) en cola secuencial.
            </p>
          </div>

          <div>
            <label htmlFor="build-project-select" className="mb-1.5 block text-xs font-medium text-neutral-300">
              Proyecto objetivo
            </label>
            <select
              id="build-project-select"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
            >
              {projects.length === 0 && <option value="">Sin proyectos disponibles</option>}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.packageId})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="build-target-select" className="mb-1.5 block text-xs font-medium text-neutral-300">
                Formato de salida
              </label>
              <select
                id="build-target-select"
                value={target}
                onChange={(e) => setTarget(e.target.value as 'web' | 'apk' | 'aab')}
                className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
              >
                <option value="web">Bundle Web (.ZIP)</option>
                <option value="apk">Android Instalable (.APK)</option>
                <option value="aab">Google Play Bundle (.AAB)</option>
              </select>
            </div>

            <div>
              <label htmlFor="build-version-input" className="mb-1.5 block text-xs font-medium text-neutral-300">
                Versión (versionCode auto-incrementa)
              </label>
              <input
                id="build-version-input"
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="1.0.0"
                className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2.5 font-mono text-sm tabular-nums text-white focus:border-[#d4af37] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={!projectId}
            className="tug777-gold-btn inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm disabled:opacity-40"
          >
            <Hammer className="h-4 w-4" aria-hidden="true" />
            <span>
              {hasActiveBuild ? 'Encolar Compilación TUG777' : 'Iniciar Compilación TUG777'}
            </span>
          </button>
        </form>

        {/* Optional Centralized Hub Connection */}
        <form
          onSubmit={handleSaveHub}
          className="rounded-xl border border-neutral-800 bg-[#070707] p-5 space-y-3"
        >
          <div className="border-b border-neutral-800 pb-3">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-white">
                Conexión Opcional al Hub Centralizado
              </h3>
            </div>
            <p className="mt-1 text-xs text-neutral-400">
              Si ambos campos están definidos, el pipeline inyecta la consulta ligera a{' '}
              <code className="font-mono text-[#fff3b0]">/api/public/verificar-licencia</code> sin bloquear la app ante errores de red.
            </p>
          </div>

          <div>
            <label htmlFor="hub-base-url" className="mb-1 block text-xs text-neutral-400">
              HUB_BASE_URL
            </label>
            <input
              id="hub-base-url"
              type="url"
              value={hubBaseUrl}
              onChange={(e) => setHubBaseUrl(e.target.value)}
              placeholder="https://hub.tudominio.com"
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="hub-app-id" className="mb-1 block text-xs text-neutral-400">
                HUB_APP_ID
              </label>
              <input
                id="hub-app-id"
                type="text"
                value={hubAppId}
                onChange={(e) => setHubAppId(e.target.value)}
                placeholder="app_tug777_001"
                className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!projectId || hubSaving}
              className="rounded-lg border border-[#d4af37]/50 bg-black px-3.5 py-2 text-xs font-semibold text-[#d4af37] hover:bg-[#d4af37] hover:text-black disabled:opacity-40 whitespace-nowrap"
            >
              {hubSaving ? 'Guardando...' : 'Guardar Hub'}
            </button>
          </div>

          {hubFeedback && (
            <p className={`text-xs ${hubFeedback.ok ? 'text-[#fff3b0]' : 'text-rose-300'}`}>
              {hubFeedback.text}
            </p>
          )}
        </form>
      </div>

      {/* Right: Live Streaming Console + Build History */}
      <div className="space-y-6 xl:col-span-7">
        <div className="rounded-xl border border-neutral-800 bg-[#070707] p-5">
          <div className="mb-3 flex items-center justify-between border-b border-neutral-800 pb-3">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-white">
                Consola de Streaming en Tiempo Real
              </h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-neutral-400">
              {logs.length} líneas
            </span>
          </div>

          <div
            data-testid="live-console-log"
            className="h-72 overflow-y-auto rounded-lg border border-neutral-800 bg-black p-3.5 font-mono text-xs leading-relaxed"
          >
            {logs.length === 0 ? (
              <div className="text-neutral-500">
                Esperando comandos de clonación, orquestación IA, compilación o firma...
              </div>
            ) : (
              logs.map((entry) => {
                const color =
                  entry.level === 'error'
                    ? 'text-rose-400'
                    : entry.level === 'warn'
                      ? 'text-amber-300'
                      : entry.level === 'success'
                        ? 'text-emerald-400'
                        : entry.level === 'cmd'
                          ? 'text-[#fff3b0]'
                          : 'text-neutral-300';
                return (
                  <div key={entry.id} className="py-0.5 break-words">
                    <span className="mr-2 text-neutral-600 tabular-nums">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                    <span className={color}>{entry.message}</span>
                  </div>
                );
              })
            )}
            <div ref={consoleEndRef} />
          </div>
        </div>

        {/* Build History Table */}
        <div className="rounded-xl border border-neutral-800 bg-[#070707] p-5">
          <div className="mb-3 flex items-center justify-between border-b border-neutral-800 pb-3">
            <h3 className="text-sm font-bold text-white">
              Historial de Compilaciones
            </h3>
            <span className="font-mono text-xs tabular-nums text-neutral-400">
              {builds.length} registros
            </span>
          </div>

          {builds.length === 0 ? (
            <div className="py-6 text-center text-xs text-neutral-500">
              Todavía no se ha ejecutado ninguna compilación.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-800 text-neutral-400">
                    <th className="py-2 pr-3 font-medium">Aplicación</th>
                    <th className="py-2 pr-3 font-medium">Tipo</th>
                    <th className="py-2 pr-3 font-medium">Estado / Firma</th>
                    <th className="py-2 pr-3 font-medium text-right">Peso</th>
                    <th className="py-2 text-right font-medium">Entrega</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-900">
                  {builds.map((b) => (
                    <tr key={b.id} className="hover:bg-neutral-950/60">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-white">{b.projectName}</div>
                        <div className="font-mono text-[11px] tabular-nums text-neutral-500">
                          v{b.version}
                          {b.versionCode ? ` (code ${b.versionCode})` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono uppercase text-[#d4af37]">
                        {b.target}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="inline-flex items-center gap-1.5">
                          {b.status === 'queued' ? (
                            <Clock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                          ) : b.status === 'running' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#d4af37]" aria-hidden="true" />
                          ) : b.signed ? (
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          ) : b.status === 'completed' ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#d4af37]" aria-hidden="true" />
                          ) : (
                            <ShieldAlert className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                          )}
                          <span className="text-neutral-300">
                            {b.status === 'queued'
                              ? 'En cola'
                              : b.status === 'running'
                                ? 'Compilando...'
                                : b.signed
                                  ? 'Firmado'
                                  : b.status === 'requires_sdk'
                                    ? 'Bundle SDK'
                                    : b.status === 'failed'
                                      ? 'Error'
                                      : 'Completado'}
                          </span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-neutral-400">
                        {formatBytes(b.fileSizeBytes)}
                      </td>
                      <td className="py-2.5 text-right">
                        {b.downloadUrl ? (
                          <button
                            type="button"
                            onClick={() => onInspectDelivery(b.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#d4af37] hover:text-[#fff3b0] whitespace-nowrap"
                          >
                            <span>{b.target === 'apk' ? 'Tarjeta / QR' : 'Ver entrega'}</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-neutral-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
