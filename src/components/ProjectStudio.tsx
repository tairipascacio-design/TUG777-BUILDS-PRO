import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Code2,
  FolderGit2,
  GitBranch,
  Hammer,
  Mic,
  MicOff,
  Plus,
  Search,
  Sparkles,
  TerminalSquare,
} from 'lucide-react';
import {
  filterGithubRepos,
  GithubRepoItem,
  ProjectRecord,
  SanitizedEnvStatus,
} from '../types/tug777';
import { tugFetch } from '../utils/api';

interface ProjectStudioProps {
  defaultGithubUser: string;
  envStatus: SanitizedEnvStatus | null;
  projects: ProjectRecord[];
  selectedProjectId: string | null;
  onSelectProject: (id: string) => void;
  onProjectCreated: (project: ProjectRecord) => void;
  onQuickBuild: (projectId: string, target: 'web' | 'apk' | 'aab') => void;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export function ProjectStudio({
  defaultGithubUser,
  envStatus,
  projects,
  selectedProjectId,
  onSelectProject,
  onProjectCreated,
  onQuickBuild,
}: ProjectStudioProps) {
  const [mode, setMode] = useState<'scratch' | 'github'>('scratch');

  // Scratch creator state
  const [appName, setAppName] = useState('');
  const [appDesc, setAppDesc] = useState('');
  const [platform, setPlatform] = useState<'hybrid' | 'web' | 'android'>('hybrid');
  const [packageId, setPackageId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createMsg, setCreateMsg] = useState<string | null>(null);

  // Voice dictation state
  const [listeningField, setListeningField] = useState<'desc' | 'ai' | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // GitHub importer state
  const [ghUser, setGhUser] = useState(defaultGithubUser || 'tairipascacio-design');
  const [ghRepos, setGhRepos] = useState<GithubRepoItem[]>([]);
  const [ghQuery, setGhQuery] = useState('');
  const [ghLang, setGhLang] = useState('ALL');
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [cloningRepo, setCloningRepo] = useState<string | null>(null);

  // Workspace file explorer & /v1/ai orchestrator state
  const [files, setFiles] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiProvider, setAiProvider] = useState<'gemini' | 'custom'>('gemini');
  const [aiRunning, setAiRunning] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const configuredGeminiModel = envStatus?.GEMINI_MODEL || 'gemini-2.5-flash';
  const configuredCustomModel = envStatus?.CUSTOM_AI_MODEL || 'warcore-local-v1';

  useEffect(() => {
    if (defaultGithubUser && !ghUser) {
      setGhUser(defaultGithubUser);
    }
  }, [defaultGithubUser, ghUser]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || projects[0] || null,
    [projects, selectedProjectId],
  );

  useEffect(() => {
    if (!selectedProject) {
      setFiles([]);
      setActiveFile(null);
      setFileContent('');
      return;
    }
    let cancelled = false;
    tugFetch(`/api/projects/${encodeURIComponent(selectedProject.id)}/files`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.ok) {
          setFiles(data.files || []);
          const defaultFile = (data.files || []).includes('index.html')
            ? 'index.html'
            : (data.files || [])[0] || null;
          setActiveFile(defaultFile);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedProject?.id, selectedProject?.updatedAt]);

  useEffect(() => {
    if (!selectedProject || !activeFile) {
      setFileContent('');
      return;
    }
    let cancelled = false;
    tugFetch(
      `/api/projects/${encodeURIComponent(selectedProject.id)}/file?path=${encodeURIComponent(activeFile)}`,
    )
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.ok) {
          setFileContent(data.content || '');
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedProject?.id, activeFile, selectedProject?.updatedAt]);

  const toggleVoiceDictation = (target: 'desc' | 'ai') => {
    setVoiceError(null);
    if (listeningField === target) {
      recognitionRef.current?.stop();
      setListeningField(null);
      return;
    }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceError('Dictado por voz (Web Speech API) no disponible en este navegador.');
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'es-ES';
    rec.interimResults = false;
    rec.continuous = false;

    rec.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript || '')
        .join(' ')
        .trim();
      if (transcript) {
        if (target === 'desc') {
          setAppDesc((prev) => (prev ? `${prev} ${transcript}` : transcript));
        } else {
          setAiPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      }
    };
    rec.onerror = (ev) => {
      setVoiceError(`Error de micrófono: ${ev.error}`);
      setListeningField(null);
    };
    rec.onend = () => {
      setListeningField(null);
    };

    recognitionRef.current = rec;
    setListeningField(target);
    rec.start();
  };

  const handleCreateScratch = async (e: FormEvent) => {
    e.preventDefault();
    if (!appName.trim()) {
      setCreateMsg('Escribe un nombre para la aplicación.');
      return;
    }
    setCreating(true);
    setCreateMsg(null);
    try {
      const resp = await tugFetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: appName.trim(),
          description: appDesc.trim(),
          platform,
          packageId: packageId.trim() || undefined,
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        setCreateMsg(data.error || 'Error creando proyecto.');
      } else {
        onProjectCreated(data.project);
        setAppName('');
        setAppDesc('');
        setPackageId('');
        setCreateMsg(`Proyecto "${data.project.name}" creado en ${data.project.workspacePath}`);
      }
    } catch (err) {
      setCreateMsg((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const fetchGithubRepos = async (userToFetch?: string) => {
    const targetUser = (userToFetch ?? ghUser).trim() || 'tairipascacio-design';
    setGhLoading(true);
    setGhError(null);
    try {
      const resp = await tugFetch(`/api/github/repos?user=${encodeURIComponent(targetUser)}`);
      const data = await resp.json();
      if (!data.ok) {
        setGhError(data.error || 'Error consultando GitHub API.');
        setGhRepos([]);
      } else {
        setGhRepos(data.repos || []);
      }
    } catch (err) {
      setGhError((err as Error).message);
    } finally {
      setGhLoading(false);
    }
  };

  const handleCloneRepo = async (repo: GithubRepoItem) => {
    setCloningRepo(repo.fullName);
    setGhError(null);
    try {
      const [owner, name] = repo.fullName.split('/');
      const resp = await tugFetch('/api/github/clone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner,
          repo: name,
          cloneUrl: repo.cloneUrl,
          language: repo.language,
          description: repo.description,
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        setGhError(data.error || 'Error clonando repositorio.');
      } else {
        onProjectCreated(data.project);
      }
    } catch (err) {
      setGhError((err as Error).message);
    } finally {
      setCloningRepo(null);
    }
  };

  const handleAiScaffold = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !aiPrompt.trim()) return;
    setAiRunning(true);
    setAiStatusMsg(null);
    try {
      const resp = await tugFetch('/v1/ai/scaffold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: selectedProject.id,
          instruction: aiPrompt.trim(),
          provider: aiProvider,
          model: aiProvider === 'gemini' ? configuredGeminiModel : configuredCustomModel,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setAiStatusMsg({
          ok: false,
          text: `[HTTP ${resp.status}${data.code ? ` · ${data.code}` : ''}] ${data.error || 'Error en el router /v1/ai.'}`,
        });
      } else {
        setAiStatusMsg({
          ok: true,
          text: `${data.summary} (${(data.writtenFiles || []).join(', ')})`,
        });
        setAiPrompt('');
        onSelectProject(selectedProject.id);
        const filesResp = await tugFetch(`/api/projects/${encodeURIComponent(selectedProject.id)}/files`);
        const filesData = await filesResp.json();
        if (filesData.ok) {
          setFiles(filesData.files || []);
          if (data.writtenFiles?.[0]) {
            setActiveFile(data.writtenFiles[0]);
          }
        }
      }
    } catch (err) {
      setAiStatusMsg({ ok: false, text: (err as Error).message });
    } finally {
      setAiRunning(false);
    }
  };

  const availableLanguages = useMemo(() => {
    const langs = Array.from(new Set(ghRepos.map((r) => r.language).filter(Boolean)));
    return ['ALL', ...langs];
  }, [ghRepos]);

  const filteredRepos = useMemo(
    () => filterGithubRepos(ghRepos, ghQuery, ghLang),
    [ghRepos, ghQuery, ghLang],
  );

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left Column: Creation & GitHub Import */}
      <div className="space-y-6 xl:col-span-5">
        <div className="rounded-xl border border-neutral-800 bg-[#070707] p-5">
          <div className="mb-5 flex items-center justify-between gap-3 border-b border-neutral-800 pb-4">
            <h2 className="text-base font-bold text-[#fff3b0]">
              Nueva Aplicación
            </h2>
            <div className="flex items-center gap-1 rounded-lg bg-black p-1 border border-neutral-800">
              <button
                type="button"
                onClick={() => setMode('scratch')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  mode === 'scratch'
                    ? 'bg-[#d4af37] text-black font-bold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                Desde cero
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('github');
                  if (ghRepos.length === 0) void fetchGithubRepos();
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  mode === 'github'
                    ? 'bg-[#d4af37] text-black font-bold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                GitHub
              </button>
            </div>
          </div>

          {voiceError && (
            <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
              {voiceError}
            </div>
          )}

          {mode === 'scratch' ? (
            <form onSubmit={handleCreateScratch} className="space-y-4">
              <div>
                <label htmlFor="tug-app-name" className="mb-1.5 block text-xs font-medium text-neutral-300">
                  Nombre de la aplicación
                </label>
                <input
                  id="tug-app-name"
                  type="text"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="Ej. Control Flota VIP"
                  className="w-full rounded-lg border border-neutral-800 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="tug-platform" className="mb-1.5 block text-xs font-medium text-neutral-300">
                    Objetivo
                  </label>
                  <select
                    id="tug-platform"
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as 'hybrid' | 'web' | 'android')}
                    className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  >
                    <option value="hybrid">Web + Android (.APK / .AAB)</option>
                    <option value="android">Android Nativo / Capacitor</option>
                    <option value="web">Aplicación Web Autónoma</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="tug-pkg" className="mb-1.5 block text-xs font-medium text-neutral-300">
                    Package ID (opcional)
                  </label>
                  <input
                    id="tug-pkg"
                    type="text"
                    value={packageId}
                    onChange={(e) => setPackageId(e.target.value)}
                    placeholder="com.tug777.miapp"
                    className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2.5 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="tug-app-desc" className="text-xs font-medium text-neutral-300">
                    Descripción / Especificación inicial
                  </label>
                  <button
                    type="button"
                    onClick={() => toggleVoiceDictation('desc')}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      listeningField === 'desc'
                        ? 'border-rose-500 bg-rose-950/60 text-rose-200'
                        : 'border-[#d4af37]/40 bg-black text-[#d4af37] hover:border-[#d4af37]'
                    }`}
                  >
                    {listeningField === 'desc' ? (
                      <>
                        <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Detener voz</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Dictar</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  id="tug-app-desc"
                  rows={3}
                  value={appDesc}
                  onChange={(e) => setAppDesc(e.target.value)}
                  placeholder="Describe funcionalidades, pantallas o dicta por micrófono..."
                  className="w-full rounded-lg border border-neutral-800 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              {createMsg && (
                <p className="text-xs text-[#fff3b0]">{createMsg}</p>
              )}

              <button
                type="submit"
                disabled={creating}
                className="tug777-gold-btn inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm disabled:opacity-50"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{creating ? 'Creando workspace...' : 'Crear Proyecto en Workspace'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex-1">
                  <label htmlFor="gh-user-input" className="sr-only">
                    Usuario de GitHub
                  </label>
                  <input
                    id="gh-user-input"
                    type="text"
                    value={ghUser}
                    onChange={(e) => setGhUser(e.target.value)}
                    placeholder="tairipascacio-design"
                    className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void fetchGithubRepos()}
                  disabled={ghLoading}
                  className="tug777-gold-btn rounded-lg px-4 py-2 text-xs whitespace-nowrap disabled:opacity-50"
                >
                  {ghLoading ? 'Buscando...' : 'Cargar Repos'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-500" aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="Filtrar repositorios por nombre"
                    value={ghQuery}
                    onChange={(e) => setGhQuery(e.target.value)}
                    placeholder="Filtrar por nombre..."
                    className="w-full rounded-lg border border-neutral-800 bg-black py-2 pl-9 pr-3 text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Filtrar por lenguaje"
                  value={ghLang}
                  onChange={(e) => setGhLang(e.target.value)}
                  className="rounded-lg border border-neutral-800 bg-black px-3 py-2 text-xs text-white focus:border-[#d4af37] focus:outline-none"
                >
                  {availableLanguages.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang === 'ALL' ? 'Todos los lenguajes' : lang}
                    </option>
                  ))}
                </select>
              </div>

              {ghError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                  {ghError}
                </div>
              )}

              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {ghLoading ? (
                  <div className="py-8 text-center text-xs text-neutral-400">
                    Consultando GitHub API para {ghUser}...
                  </div>
                ) : filteredRepos.length === 0 ? (
                  <div className="py-8 text-center text-xs text-neutral-500">
                    No se encontraron repositorios con el filtro actual.
                  </div>
                ) : (
                  filteredRepos.map((repo) => (
                    <div
                      key={repo.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-neutral-800/90 bg-black/80 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-white">
                          {repo.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-400">
                          <span>{repo.language}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{repo.defaultBranch}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{repo.stars} ★</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCloneRepo(repo)}
                        disabled={cloningRepo === repo.fullName}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#d4af37]/50 bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-[#d4af37] transition hover:bg-[#d4af37] hover:text-black disabled:opacity-50 whitespace-nowrap"
                      >
                        <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{cloningRepo === repo.fullName ? 'Clonando...' : 'Clonar'}</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Project Manager List */}
        <div className="rounded-xl border border-neutral-800 bg-[#070707] p-5">
          <div className="mb-4 flex items-center justify-between border-b border-neutral-800 pb-3">
            <h2 className="text-base font-bold text-[#fff3b0]">
              Gestor de Proyectos
            </h2>
            <span className="font-mono text-xs tabular-nums text-neutral-400">
              {projects.length} en workspace
            </span>
          </div>

          {projects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-neutral-800 px-4 py-8 text-center text-xs text-neutral-500">
              Aún no hay proyectos en el workspace. Crea uno desde cero o clona un repositorio desde GitHub.
            </div>
          ) : (
            <div className="space-y-2.5">
              {projects.map((proj) => {
                const isSelected = selectedProject?.id === proj.id;
                return (
                  <div
                    key={proj.id}
                    className={`rounded-lg border p-3.5 transition ${
                      isSelected
                        ? 'border-[#d4af37] bg-neutral-950'
                        : 'border-neutral-800 bg-black/70 hover:border-neutral-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectProject(proj.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-sm font-bold text-white">
                          {proj.name}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-400">
                          <span className="font-mono text-[#d4af37]">v{proj.version}</span>
                          <span aria-hidden="true">·</span>
                          <span>{proj.platform.toUpperCase()}</span>
                          <span aria-hidden="true">·</span>
                          <span>{proj.source === 'github' ? 'GitHub' : 'Local'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{proj.status}</span>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onQuickBuild(proj.id, 'web')}
                          className="rounded-md border border-neutral-700 bg-black px-2.5 py-1 text-xs font-medium text-neutral-200 hover:border-[#d4af37] hover:text-[#d4af37] whitespace-nowrap"
                        >
                          Web
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickBuild(proj.id, 'apk')}
                          className="rounded-md border border-[#d4af37]/50 bg-black px-2.5 py-1 text-xs font-semibold text-[#d4af37] hover:bg-[#d4af37] hover:text-black whitespace-nowrap"
                        >
                          .APK
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Active Project + /v1/ai Orchestrator + File Inspector */}
      <div className="space-y-6 xl:col-span-7">
        <div className="rounded-xl border border-neutral-800 bg-[#070707] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-[#fff3b0]">
                Orquestador de Código IA (/v1/ai)
              </h2>
              <p className="mt-0.5 text-xs text-neutral-400">
                {selectedProject
                  ? `Workspace activo: ${selectedProject.workspacePath}`
                  : 'Selecciona o crea un proyecto para generar o modificar archivos'}
              </p>
            </div>
            {selectedProject && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onQuickBuild(selectedProject.id, 'apk')}
                  className="tug777-gold-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs whitespace-nowrap"
                >
                  <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Compilar .APK</span>
                </button>
                <button
                  type="button"
                  onClick={() => onQuickBuild(selectedProject.id, 'aab')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4af37]/50 bg-black px-3.5 py-2 text-xs font-semibold text-[#d4af37] hover:bg-neutral-900 whitespace-nowrap"
                >
                  <span>.AAB</span>
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleAiScaffold} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label htmlFor="ai-provider-select" className="text-xs font-medium text-neutral-300">
                  Modelo / Ruta:
                </label>
                <select
                  id="ai-provider-select"
                  value={aiProvider}
                  onChange={(e) => setAiProvider(e.target.value as 'gemini' | 'custom')}
                  className="rounded-md border border-neutral-800 bg-black px-2.5 py-1.5 text-xs text-white focus:border-[#d4af37] focus:outline-none"
                >
                  <option value="gemini">
                    Gemini ({configuredGeminiModel} · .env)
                  </option>
                  <option value="custom">
                    Endpoint Propio ({configuredCustomModel})
                  </option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => toggleVoiceDictation('ai')}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  listeningField === 'ai'
                    ? 'border-rose-500 bg-rose-950/60 text-rose-200'
                    : 'border-[#d4af37]/40 bg-black text-[#d4af37] hover:border-[#d4af37]'
                }`}
              >
                {listeningField === 'ai' ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Escuchando...</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Dictado por Voz</span>
                  </>
                )}
              </button>
            </div>

            <textarea
              aria-label="Instrucción para el router de IA"
              rows={3}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              disabled={!selectedProject}
              placeholder={
                selectedProject
                  ? 'Ej. Construye una pantalla de inicio con calculadora financiera en negro y dorado y guarda en index.html...'
                  : 'Primero crea o clona un proyecto...'
              }
              className="w-full rounded-lg border border-neutral-800 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none disabled:opacity-40"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-neutral-500">
                Cada cambio auto-inyecta la marca de agua TUG777 obligatoria antes de compilar.
              </span>
              <button
                type="submit"
                disabled={!selectedProject || aiRunning || !aiPrompt.trim()}
                className="tug777-gold-btn inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs whitespace-nowrap disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{aiRunning ? 'Orquestando código...' : 'Generar / Modificar en Workspace'}</span>
              </button>
            </div>
          </form>

          {aiStatusMsg && (
            <div
              className={`mt-4 rounded-lg border px-3.5 py-2.5 text-xs ${
                aiStatusMsg.ok
                  ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
              }`}
            >
              {aiStatusMsg.text}
            </div>
          )}
        </div>

        {/* Workspace Files Inspector */}
        <div className="rounded-xl border border-neutral-800 bg-[#070707] p-5">
          <div className="mb-3 flex items-center justify-between border-b border-neutral-800 pb-3">
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-white">
                Archivos del Workspace
              </h3>
            </div>
            {selectedProject && (
              <span className="font-mono text-xs text-neutral-400">
                {selectedProject.packageId}
              </span>
            )}
          </div>

          {!selectedProject ? (
            <div className="flex items-center gap-2 py-8 text-xs text-neutral-500">
              <FolderGit2 className="h-4 w-4" aria-hidden="true" />
              <span>Sin proyecto seleccionado.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-neutral-800 bg-black p-2 md:col-span-4">
                {files.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setActiveFile(f)}
                    className={`w-full truncate rounded px-2.5 py-1.5 text-left font-mono text-xs transition ${
                      activeFile === f
                        ? 'bg-[#d4af37]/20 text-[#fff3b0]'
                        : 'text-neutral-400 hover:bg-neutral-900 hover:text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="md:col-span-8">
                <div className="flex items-center justify-between rounded-t-lg border border-b-0 border-neutral-800 bg-neutral-950 px-3 py-1.5">
                  <span className="font-mono text-xs text-[#d4af37]">
                    {activeFile || 'Selecciona un archivo'}
                  </span>
                  <TerminalSquare className="h-3.5 w-3.5 text-neutral-500" aria-hidden="true" />
                </div>
                <pre className="max-h-64 overflow-auto rounded-b-lg border border-neutral-800 bg-black p-3 font-mono text-xs leading-relaxed text-neutral-300">
                  {fileContent || '// Selecciona un archivo del árbol para inspeccionar su contenido'}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
