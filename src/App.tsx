import { useCallback, useEffect, useMemo, useState } from 'react';
import { Hammer, LogOut } from 'lucide-react';
import {
  BuildRecord,
  LogEntry,
  ProjectRecord,
  SanitizedEnvStatus,
  TopologyStatus,
} from './types/tug777';
import { GoldParticlesCanvas } from './components/GoldParticlesCanvas';
import { TugBanner, TugGlobalWatermarks } from './components/TugBrandMarks';
import { SplashScreen } from './components/SplashScreen';
import { InfraTopologyStrip } from './components/InfraTopologyStrip';
import { ProjectStudio } from './components/ProjectStudio';
import { BuildAndSignConsole } from './components/BuildAndSignConsole';
import { DistributionView } from './components/DistributionView';
import { InfraConfigPanel } from './components/InfraConfigPanel';
import { PublicSharePage } from './components/PublicSharePage';
import { LoginScreen } from './components/LoginScreen';
import { getMemorySessionToken, setMemorySessionToken, tugFetch } from './utils/api';

type ActiveTab = 'projects' | 'build' | 'distribution' | 'infra';

export default function App() {
  const publicBuildId = useMemo(() => {
    const path = window.location.pathname;
    if (path.startsWith('/descarga/')) {
      return path.replace('/descarga/', '').split('/')[0] || null;
    }
    if (path.startsWith('/share/')) {
      return path.replace('/share/', '').split('/')[0] || null;
    }
    return null;
  }, []);

  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authUser, setAuthUser] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);

  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (publicBuildId) return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') !== '1';
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('projects');
  const [topology, setTopology] = useState<TopologyStatus | null>(null);
  const [topoLoading, setTopoLoading] = useState(false);
  const [envStatus, setEnvStatus] = useState<SanitizedEnvStatus | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [builds, setBuilds] = useState<BuildRecord[]>([]);
  const [selectedBuildId, setSelectedBuildId] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const checkAuth = useCallback(async () => {
    if (publicBuildId) return;
    try {
      const resp = await tugFetch('/api/auth/status');
      const data = await resp.json();
      if (data.ok) {
        setAuthenticated(Boolean(data.authenticated));
        setAuthUser(data.user || null);
        setNeedsSetup(Boolean(data.needsSetup));
      }
    } catch {
      // Keep current state
    } finally {
      setAuthChecked(true);
    }
  }, [publicBuildId]);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const loadTopology = useCallback(async () => {
    setTopoLoading(true);
    try {
      const resp = await tugFetch('/api/infra/topology');
      if (resp.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await resp.json();
      if (data.ok) {
        setTopology(data.topology);
        setEnvStatus(data.env);
      }
    } catch {
      // Keep previous topology if probe fails transiently
    } finally {
      setTopoLoading(false);
    }
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [projResp, bldResp] = await Promise.all([
        tugFetch('/api/projects'),
        tugFetch('/api/builds'),
      ]);
      if (projResp.status === 401 || bldResp.status === 401) {
        setAuthenticated(false);
        return;
      }
      const projData = await projResp.json();
      const bldData = await bldResp.json();
      if (projData.ok) {
        setProjects(projData.projects || []);
        setSelectedProjectId((prev) => prev || projData.projects?.[0]?.id || null);
      }
      if (bldData.ok) {
        setBuilds(bldData.builds || []);
        setSelectedBuildId((prev) => prev || bldData.builds?.[0]?.id || null);
      }
    } catch {
      // Ignore transient load error
    }
  }, []);

  useEffect(() => {
    if (publicBuildId || !authenticated) return;
    void loadTopology();
    void loadWorkspaceData();

    const memToken = getMemorySessionToken();
    const sseUrl = memToken
      ? `/api/logs/stream?token=${encodeURIComponent(memToken)}`
      : '/api/logs/stream';
    const sse = new EventSource(sseUrl);
    sse.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type: 'history' | 'log';
          entries?: LogEntry[];
          entry?: LogEntry;
        };
        if (msg.type === 'history' && Array.isArray(msg.entries)) {
          setLogs(msg.entries);
        } else if (msg.type === 'log' && msg.entry) {
          setLogs((prev) => [...prev.slice(-249), msg.entry!]);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    return () => {
      sse.close();
    };
  }, [publicBuildId, authenticated, loadTopology, loadWorkspaceData]);

  // Poll build queue status while any build is queued or running
  const hasPendingBuilds = useMemo(
    () => builds.some((b) => b.status === 'queued' || b.status === 'running'),
    [builds],
  );

  useEffect(() => {
    if (publicBuildId || !authenticated || !hasPendingBuilds) return;
    const timer = window.setInterval(() => {
      void loadWorkspaceData();
    }, 1800);
    return () => window.clearInterval(timer);
  }, [publicBuildId, authenticated, hasPendingBuilds, loadWorkspaceData]);

  const handleProjectCreated = (project: ProjectRecord) => {
    setProjects((prev) => {
      const filtered = prev.filter((p) => p.id !== project.id);
      return [project, ...filtered];
    });
    setSelectedProjectId(project.id);
  };

  const handleTriggerBuild = async (
    projectId: string,
    target: 'web' | 'apk' | 'aab',
    version = '1.0.0',
  ) => {
    setActiveTab('build');
    const resp = await tugFetch('/api/builds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, target, version }),
    });
    if (resp.status === 401) {
      setAuthenticated(false);
      return;
    }
    const data = await resp.json();
    if (data.ok && data.build) {
      setBuilds((prev) => [data.build, ...prev.filter((b) => b.id !== data.build.id)]);
      setSelectedBuildId(data.build.id);
      await loadWorkspaceData();
    }
  };

  const handleLogout = async () => {
    await tugFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setMemorySessionToken(null);
    setAuthenticated(false);
    setAuthUser(null);
    setLogs([]);
    await checkAuth();
  };

  if (publicBuildId) {
    return <PublicSharePage buildId={publicBuildId} />;
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-xs font-mono text-[#d4af37]">
        Verificando sesión TUG777...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <LoginScreen
        needsSetup={needsSetup}
        onAuthenticated={(user) => {
          setAuthUser(user);
          setNeedsSetup(false);
          setAuthenticated(true);
        }}
      />
    );
  }

  return (
    <div className="relative min-h-screen bg-black text-neutral-100">
      <GoldParticlesCanvas density={40} className="fixed inset-0 h-full w-full" />
      <TugGlobalWatermarks />

      {showSplash && <SplashScreen onComplete={() => setShowSplash(false)} />}

      {/* Official Header (No 777 box, clean TUG777 + subtitle) */}
      <header className="sticky top-0 z-30 border-b border-[#d4af37]/30 bg-black/92 backdrop-blur-md">
        <div className="relative overflow-hidden">
          <GoldParticlesCanvas density={18} className="absolute inset-0 h-full w-full opacity-75" />
          <div className="relative mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
            {/* Brand Zone */}
            <div className="flex flex-col shrink-0">
              <span className="tug777-gold-text text-xl leading-none tracking-[0.1em] whitespace-nowrap">
                TUG777
              </span>
              <span className="mt-1 text-[10px] font-semibold tracking-[0.18em] text-[#d4af37]/85 whitespace-nowrap">
                PLATFORM APPS • ACTIVA
              </span>
            </div>

            {/* Navigation Tabs */}
            <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-6">
              {(
                [
                  { id: 'projects', label: 'Proyectos' },
                  { id: 'build', label: 'Compilación' },
                  { id: 'distribution', label: 'Distribución' },
                  { id: 'infra', label: 'Infra y .env' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`border-b-2 py-1 text-sm font-medium transition whitespace-nowrap shrink-0 ${
                    activeTab === item.id
                      ? 'border-[#d4af37] text-[#fff3b0]'
                      : 'border-transparent text-neutral-400 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            {/* Primary CTA + Logout */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (selectedProjectId) {
                    void handleTriggerBuild(selectedProjectId, 'web');
                  } else {
                    setActiveTab('build');
                  }
                }}
                className="tug777-gold-btn inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-xs whitespace-nowrap"
              >
                <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{hasPendingBuilds ? 'Encolar App' : 'Compilar App'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleLogout()}
                title={`Cerrar sesión (${authUser || 'admin'})`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-black px-3 py-2 text-xs font-medium text-neutral-400 hover:border-[#d4af37]/50 hover:text-[#d4af37] whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Salir</span>
              </button>
            </div>
          </div>

          {/* Mobile Tab Bar */}
          <div className="relative flex border-t border-neutral-900 px-4 py-2 md:hidden overflow-x-auto gap-2">
            {(
              [
                { id: 'projects', label: 'Proyectos' },
                { id: 'build', label: 'Compilación' },
                { id: 'distribution', label: 'Distribución' },
                { id: 'infra', label: 'Infra y .env' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'bg-[#d4af37] text-black font-bold'
                    : 'bg-neutral-950 text-neutral-400'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Live Infrastructure Topology Strip */}
      <div className="relative z-20">
        <InfraTopologyStrip
          topology={topology}
          loading={topoLoading}
          onRefresh={() => void loadTopology()}
        />
      </div>

      {/* Main Content */}
      <main className="relative z-10 mx-auto max-w-[1360px] space-y-5 px-4 py-5 pb-24 sm:px-6">
        {/* Mandatory Hero Banner */}
        <section aria-label="Portada oficial TUG777" className="overflow-hidden rounded-xl border border-[#d4af37]/35 bg-[#050505]">
          <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
            <div className="lg:col-span-7">
              <TugBanner heightClass="h-44 sm:h-52 lg:h-full lg:max-h-[210px]" />
            </div>
            <div className="flex flex-col justify-center gap-2.5 p-5 lg:col-span-5">
              <div className="flex items-center gap-2 text-xs font-mono text-[#d4af37]">
                <span>TUG777</span>
                <span aria-hidden="true">·</span>
                <span>WEB + ANDROID (.APK / .AAB)</span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl text-balance">
                Creación, Compilación Firmada y Distribución Directa
              </h1>
              <p className="text-sm leading-relaxed text-neutral-400">
                Importa repositorios desde GitHub o inicia desde cero con dictado por voz, orquesta código vía{' '}
                <code className="font-mono text-xs text-[#fff3b0]">/v1/ai</code>, inyecta el sello{' '}
                <strong className="text-[#d4af37]">TUG777</strong> y publica descargas con QR.
              </p>
            </div>
          </div>
        </section>

        {activeTab === 'projects' && (
          <ProjectStudio
            defaultGithubUser={envStatus?.GITHUB_DEFAULT_USER || 'tairipascacio-design'}
            envStatus={envStatus}
            projects={projects}
            selectedProjectId={selectedProjectId}
            onSelectProject={setSelectedProjectId}
            onProjectCreated={handleProjectCreated}
            onQuickBuild={(projId, target) => void handleTriggerBuild(projId, target)}
          />
        )}

        {activeTab === 'build' && (
          <BuildAndSignConsole
            projects={projects}
            selectedProjectId={selectedProjectId}
            builds={builds}
            logs={logs}
            onTriggerBuild={(projId, target, ver) => void handleTriggerBuild(projId, target, ver)}
            onProjectUpdated={handleProjectCreated}
            onInspectDelivery={(buildId) => {
              setSelectedBuildId(buildId);
              setActiveTab('distribution');
            }}
          />
        )}

        {activeTab === 'distribution' && (
          <DistributionView
            builds={builds}
            selectedBuildId={selectedBuildId}
            onSelectBuild={setSelectedBuildId}
          />
        )}

        {activeTab === 'infra' && (
          <InfraConfigPanel
            env={envStatus}
            topology={topology}
            onSaved={(newEnv, newTopo) => {
              setEnvStatus(newEnv);
              setTopology(newTopo);
            }}
          />
        )}
      </main>
    </div>
  );
}
