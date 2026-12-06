import fs from 'node:fs';
import path from 'node:path';
import { getSanitizedEnvStatus, resolveDataDir } from './envManager';

export interface ProjectRecord {
  id: string;
  name: string;
  slug: string;
  packageId: string;
  platform: 'web' | 'android' | 'hybrid';
  source: 'scratch' | 'github';
  repoUrl?: string;
  language?: string;
  description: string;
  workspacePath: string;
  version: string;
  androidVersionCode?: number;
  hubBaseUrl?: string;
  hubAppId?: string;
  status: 'ready' | 'building' | 'built' | 'error';
  lastBuildId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BuildRecord {
  id: string;
  projectId: string;
  projectName: string;
  slug: string;
  packageId: string;
  version: string;
  versionCode?: number;
  target: 'web' | 'apk' | 'aab';
  status: 'queued' | 'running' | 'completed' | 'requires_sdk' | 'failed';
  signed: boolean;
  signatureLabel: string;
  artifactName?: string;
  artifactPath?: string;
  downloadUrl?: string;
  shareUrl?: string;
  sha256?: string;
  fileSizeBytes?: number;
  logs: string[];
  createdAt: string;
  finishedAt?: string;
}

export interface ClaimedAdminCredential {
  username: string;
  passwordHash: string;
  salt: string;
  claimedAt: string;
}

interface StoreShape {
  projects: ProjectRecord[];
  builds: BuildRecord[];
  claimedAdmin?: ClaimedAdminCredential;
}

function getStorePath(): string {
  return path.join(resolveDataDir(), 'tug777-store.json');
}

function readDiskStore(): StoreShape {
  const file = getStorePath();
  if (!fs.existsSync(file)) {
    return { projects: [], builds: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<StoreShape>;
    return {
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      builds: Array.isArray(parsed.builds) ? parsed.builds : [],
      claimedAdmin: parsed.claimedAdmin,
    };
  } catch {
    return { projects: [], builds: [] };
  }
}

function writeDiskStore(data: StoreShape): void {
  const file = getStorePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
}

export function getClaimedAdmin(): ClaimedAdminCredential | undefined {
  return readDiskStore().claimedAdmin;
}

export function setClaimedAdminIfUnset(cred: ClaimedAdminCredential): boolean {
  const store = readDiskStore();
  if (store.claimedAdmin) return false;
  store.claimedAdmin = cred;
  writeDiskStore(store);
  return true;
}

async function syncRecordToPocketBase(
  collection: 'tug777_projects' | 'tug777_builds',
  payload: Record<string, unknown>,
): Promise<boolean> {
  const env = getSanitizedEnvStatus();
  const base = env.PB_URL.replace(/\/+$/, '');
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    const res = await fetch(`${base}/api/collections/${collection}/records`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const store = readDiskStore();
  return store.projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProjectById(id: string): Promise<ProjectRecord | undefined> {
  const store = readDiskStore();
  return store.projects.find((p) => p.id === id || p.slug === id);
}

export async function upsertProject(project: ProjectRecord): Promise<ProjectRecord> {
  const store = readDiskStore();
  const idx = store.projects.findIndex((p) => p.id === project.id || p.slug === project.slug);
  if (idx >= 0) {
    store.projects[idx] = project;
  } else {
    store.projects.unshift(project);
  }
  writeDiskStore(store);
  void syncRecordToPocketBase('tug777_projects', {
    external_id: project.id,
    name: project.name,
    slug: project.slug,
    package_id: project.packageId,
    platform: project.platform,
    source: project.source,
    repo_url: project.repoUrl || '',
    version: project.version,
    android_version_code: project.androidVersionCode || 1,
    hub_base_url: project.hubBaseUrl || '',
    hub_app_id: project.hubAppId || '',
    status: project.status,
  });
  return project;
}

export async function listBuilds(projectId?: string): Promise<BuildRecord[]> {
  const store = readDiskStore();
  const list = projectId
    ? store.builds.filter((b) => b.projectId === projectId)
    : store.builds;
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getBuildById(buildId: string): Promise<BuildRecord | undefined> {
  const store = readDiskStore();
  return store.builds.find((b) => b.id === buildId);
}

export async function upsertBuild(build: BuildRecord): Promise<BuildRecord> {
  const store = readDiskStore();
  const idx = store.builds.findIndex((b) => b.id === build.id);
  if (idx >= 0) {
    store.builds[idx] = build;
  } else {
    store.builds.unshift(build);
  }
  writeDiskStore(store);
  void syncRecordToPocketBase('tug777_builds', {
    external_id: build.id,
    project_id: build.projectId,
    version: build.version,
    version_code: build.versionCode || 1,
    target: build.target,
    status: build.status,
    signed: build.signed,
    download_url: build.downloadUrl || '',
    sha256: build.sha256 || '',
  });
  return build;
}
