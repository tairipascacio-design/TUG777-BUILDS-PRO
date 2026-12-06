import { Cpu, Database, KeyRound, RefreshCw, Server, Smartphone } from 'lucide-react';
import { TopologyStatus } from '../types/tug777';

interface InfraTopologyStripProps {
  topology: TopologyStatus | null;
  loading: boolean;
  onRefresh: () => void;
}

export function InfraTopologyStrip({
  topology,
  loading,
  onRefresh,
}: InfraTopologyStripProps) {
  const nodes = [
    {
      key: 'ubuntu',
      label: 'Servidor Ubuntu',
      value: topology
        ? `${topology.ubuntuHost.mode.toUpperCase()} · ${topology.ubuntuHost.status === 'online' ? 'Activo' : topology.ubuntuHost.status === 'degraded' ? 'Parcial' : 'Sin conexión'}`
        : 'Sondeando...',
      detail: topology?.ubuntuHost.detail || 'Verificando host',
      ok: topology?.ubuntuHost.status === 'online',
      warn: topology?.ubuntuHost.status === 'degraded',
      icon: Server,
    },
    {
      key: 'pb',
      label: 'PocketBase',
      value: topology
        ? `${topology.pocketbase.status === 'online' ? 'Conectado' : 'Local / Inactivo'} · :${topology.pocketbase.port}`
        : 'Sondeando...',
      detail: topology?.pocketbase.detail || 'Verificando puerto',
      ok: topology?.pocketbase.status === 'online',
      warn: topology?.pocketbase.status === 'offline',
      icon: Database,
    },
    {
      key: 'ai',
      label: 'Router IA (/v1/ai)',
      value: topology
        ? topology.aiRouter.status === 'online'
          ? 'Operativo'
          : topology.aiRouter.status === 'degraded'
            ? 'Parcial'
            : 'Sin configurar'
        : 'Sondeando...',
      detail: topology?.aiRouter.detail || 'Verificando modelos',
      ok: topology?.aiRouter.status === 'online',
      warn: topology?.aiRouter.status === 'degraded',
      icon: Cpu,
    },
    {
      key: 'android',
      label: 'Motor Android',
      value: topology
        ? topology.androidEngine.status === 'ready'
          ? 'JDK + Gradle listos'
          : 'Solo Web / Bundle'
        : 'Sondeando...',
      detail: topology?.androidEngine.detail || 'Verificando toolchain',
      ok: topology?.androidEngine.status === 'ready',
      warn: topology?.androidEngine.status !== 'ready',
      icon: Smartphone,
    },
    {
      key: 'keystore',
      label: `Keystore (${topology?.keystore.alias || 'tug777'})`,
      value: topology
        ? topology.keystore.status === 'verified'
          ? 'Firmado listo'
          : 'Pendiente'
        : 'Sondeando...',
      detail: topology?.keystore.detail || 'Verificando archivo en disco',
      ok: topology?.keystore.status === 'verified',
      warn: topology?.keystore.status !== 'verified',
      icon: KeyRound,
    },
  ];

  return (
    <section
      aria-label="Topología de infraestructura en tiempo real"
      className="border-b border-[#d4af37]/20 bg-[#050505]/95 px-4 py-3 sm:px-6"
    >
      <div className="mx-auto flex max-w-[1360px] flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {nodes.map((node) => {
            const Icon = node.icon;
            const statusColor = node.ok
              ? 'text-emerald-400'
              : node.warn
                ? 'text-amber-300'
                : 'text-rose-400';

            return (
              <div
                key={node.key}
                title={node.detail}
                className="flex items-start gap-2.5 rounded-lg border border-neutral-800/90 bg-black/70 px-3 py-2"
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${statusColor}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-neutral-400 truncate">
                    {node.label}
                  </div>
                  <div className={`text-xs font-semibold tabular-nums truncate ${statusColor}`}>
                    {node.value}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-[#d4af37]/35 bg-neutral-950 px-3 py-2 text-xs font-medium text-[#d4af37] transition hover:border-[#d4af37] hover:bg-neutral-900 disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Sondear Infra</span>
        </button>
      </div>
    </section>
  );
}
