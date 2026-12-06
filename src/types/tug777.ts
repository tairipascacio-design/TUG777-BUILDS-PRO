export interface TopologyStatus {
  checkedAt: string;
  ubuntuHost: {
    status: 'online' | 'degraded' | 'offline';
    mode: 'local' | 'ssh';
    detail: string;
    platform: string;
    nodeVersion: string;
    workspaceDir: string;
  };
  pocketbase: {
    status: 'online' | 'offline';
    url: string;
    port: string;
    detail: string;
  };
  aiRouter: {
    status: 'online' | 'degraded' | 'offline';
    geminiReady: boolean;
    geminiModel: string;
    customEndpoint: string;
    customModel: string;
    customReachable: boolean;
    detail: string;
  };
  androidEngine: {
    status: 'ready' | 'web_only' | 'missing_sdk';
    javaPath: string | null;
    gradlePath: string | null;
    zipalignPath: string | null;
    apksignerPath: string | null;
    keytoolPath: string | null;
    androidHome: string | null;
    detail: string;
  };
  keystore: {
    status: 'verified' | 'pending';
    path: string;
    alias: string;
    existsOnDisk: boolean;
    hasPassword: boolean;
    detail: string;
  };
}

export interface SanitizedEnvStatus {
  PORT: string;
  EXEC_MODE: 'local' | 'ssh';
  SSH_HOST: string;
  SSH_PORT: string;
  SSH_USER: string;
  SSH_KEY_PATH: string;
  PB_HOST: string;
  PB_PORT: string;
  PB_URL: string;
  GEMINI_MODEL: string;
  CUSTOM_AI_ENDPOINT: string;
  CUSTOM_AI_MODEL: string;
  GITHUB_DEFAULT_USER: string;
  KEYSTORE_PATH: string;
  KEYSTORE_ALIAS: string;
  WORKSPACE_DIR: string;
  RESOLVED_WORKSPACE_DIR: string;
  PUBLIC_DOMAIN: string;
  ADMIN_USER: string;
  maskedGithubToken: string;
  maskedKeystorePass: string;
  maskedKeyPass: string;
  maskedAdminPassword: string;
  maskedSessionSecret: string;
  hasGeminiKey: boolean;
  hasGithubToken: boolean;
  hasKeystorePass: boolean;
  hasKeyPass: boolean;
  hasAdminPassword: boolean;
  hasSessionSecret: boolean;
  envFileExists: boolean;
  envFilePermissions: string | null;
}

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

export interface GithubRepoItem {
  id: number;
  name: string;
  fullName: string;
  description: string;
  language: string;
  cloneUrl: string;
  htmlUrl: string;
  updatedAt: string;
  defaultBranch: string;
  isPrivate: boolean;
  stars: number;
}

export interface LogEntry {
  id: string;
  jobId: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success' | 'cmd';
  message: string;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

export function filterGithubRepos(
  repos: GithubRepoItem[],
  query: string,
  language: string,
): GithubRepoItem[] {
  const q = query.trim().toLowerCase();
  return repos.filter((repo) => {
    const matchesText =
      !q ||
      repo.name.toLowerCase().includes(q) ||
      repo.description.toLowerCase().includes(q);
    const matchesLang =
      !language || language === 'ALL' || repo.language.toLowerCase() === language.toLowerCase();
    return matchesText && matchesLang;
  });
}
