import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export const ALLOWED_ENV_KEYS = [
  'PORT',
  'EXEC_MODE',
  'SSH_HOST',
  'SSH_PORT',
  'SSH_USER',
  'SSH_KEY_PATH',
  'PB_HOST',
  'PB_PORT',
  'PB_URL',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'CUSTOM_AI_ENDPOINT',
  'CUSTOM_AI_MODEL',
  'GITHUB_DEFAULT_USER',
  'GITHUB_TOKEN',
  'KEYSTORE_PATH',
  'KEYSTORE_ALIAS',
  'KEYSTORE_PASS',
  'KEY_PASS',
  'WORKSPACE_DIR',
  'PUBLIC_DOMAIN',
  'ADMIN_USER',
  'ADMIN_PASSWORD',
  'SESSION_SECRET',
] as const;

export type EnvKey = (typeof ALLOWED_ENV_KEYS)[number];

const SECRET_KEYS = new Set<string>([
  'GEMINI_API_KEY',
  'GITHUB_TOKEN',
  'KEYSTORE_PASS',
  'KEY_PASS',
  'ADMIN_PASSWORD',
  'SESSION_SECRET',
]);

const PROTECTED_EMPTY_KEEP_KEYS = new Set<string>([
  'GEMINI_API_KEY',
  'KEYSTORE_PASS',
  'KEY_PASS',
  'ADMIN_PASSWORD',
  'SESSION_SECRET',
]);

export function maskSecret(raw?: string): string {
  const clean = raw?.trim() || '';
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `****${clean.slice(-4)}`;
}

export function isMaskedPlaceholder(val: string): boolean {
  const trimmed = val.trim();
  return trimmed.startsWith('****') || trimmed.startsWith('••••');
}

export function getEnvFilePath(): string {
  return path.resolve(process.cwd(), '.env');
}

export function loadPersistentEnv(): void {
  const envPath = getEnvFilePath();
  if (fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf-8'));
    for (const [k, v] of Object.entries(parsed)) {
      if (v !== undefined && v !== '') {
        process.env[k] = v;
      } else if (!(k in process.env)) {
        process.env[k] = v;
      }
    }
  }
}

export function resolveWorkspaceDir(): string {
  const configured = process.env.WORKSPACE_DIR?.trim();
  if (configured) {
    try {
      fs.mkdirSync(configured, { recursive: true });
      fs.accessSync(configured, fs.constants.W_OK);
      return path.resolve(configured);
    } catch {
      // Fallback below if configured system path is not writable by current OS user
    }
  }

  const defaultUbuntuDir = '/opt/tug777-standalone/projects';
  try {
    fs.mkdirSync(defaultUbuntuDir, { recursive: true });
    fs.accessSync(defaultUbuntuDir, fs.constants.W_OK);
    return defaultUbuntuDir;
  } catch {
    const localFallback = path.resolve(process.cwd(), 'tug777-workspace/projects');
    fs.mkdirSync(localFallback, { recursive: true });
    return localFallback;
  }
}

export function resolveArtifactsDir(): string {
  const workspace = resolveWorkspaceDir();
  const artifactsDir = path.resolve(workspace, '..', 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  return artifactsDir;
}

export function resolveDataDir(): string {
  const workspace = resolveWorkspaceDir();
  const dataDir = path.resolve(workspace, '..', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  return dataDir;
}

export function resolveKeystorePath(): string {
  const configured = process.env.KEYSTORE_PATH?.trim();
  if (configured) return configured;
  return '/opt/tug777-standalone/keys/tug777.keystore';
}

export function sanitizeEnvValue(raw: string): string {
  return raw.replace(/[\r\n\0]/g, '').trim();
}

export function formatDotEnvLine(key: string, value: string): string {
  const clean = sanitizeEnvValue(value);
  if (/[\s#"']/.test(clean)) {
    const escaped = clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `${key}="${escaped}"`;
  }
  return `${key}=${clean}`;
}

export function saveEnvConfig(updates: Partial<Record<EnvKey, string>>): {
  updatedKeys: string[];
  envPath: string;
} {
  const envPath = getEnvFilePath();
  let existing: Record<string, string> = {};
  if (fs.existsSync(envPath)) {
    existing = dotenv.parse(fs.readFileSync(envPath, 'utf-8'));
  }

  const updatedKeys: string[] = [];
  for (const key of ALLOWED_ENV_KEYS) {
    if (key in updates && typeof updates[key] === 'string') {
      const val = sanitizeEnvValue(updates[key]!);
      if (SECRET_KEYS.has(key)) {
        if (isMaskedPlaceholder(val)) {
          continue;
        }
        if (PROTECTED_EMPTY_KEEP_KEYS.has(key) && val === '') {
          continue;
        }
      }
      existing[key] = val;
      process.env[key] = val;
      updatedKeys.push(key);
    }
  }

  const lines: string[] = [
    '# TUG777 Platform Apps — Configuración Persistente (.env)',
    `# Actualizado: ${new Date().toISOString()}`,
    '',
  ];

  for (const key of ALLOWED_ENV_KEYS) {
    const val = existing[key] ?? process.env[key] ?? '';
    lines.push(formatDotEnvLine(key, val));
  }

  for (const [k, v] of Object.entries(existing)) {
    if (!ALLOWED_ENV_KEYS.includes(k as EnvKey)) {
      lines.push(formatDotEnvLine(k, v));
    }
  }

  fs.writeFileSync(envPath, lines.join('\n') + '\n', { mode: 0o600 });
  try {
    fs.chmodSync(envPath, 0o600);
  } catch {
    // Ignore on filesystems that do not support chmod
  }

  return { updatedKeys, envPath };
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

export function getSanitizedEnvStatus(): SanitizedEnvStatus {
  const envPath = getEnvFilePath();
  let perms: string | null = null;
  const exists = fs.existsSync(envPath);
  if (exists) {
    try {
      const stat = fs.statSync(envPath);
      perms = (stat.mode & 0o777).toString(8);
    } catch {
      perms = null;
    }
  }

  const execMode = process.env.EXEC_MODE === 'ssh' ? 'ssh' : 'local';
  const pbHost = process.env.PB_HOST?.trim() || '127.0.0.1';
  const pbPort = process.env.PB_PORT?.trim() || '8091';
  const pbUrl = process.env.PB_URL?.trim() || `http://${pbHost}:${pbPort}`;

  return {
    PORT: process.env.PORT?.trim() || '3000',
    EXEC_MODE: execMode,
    SSH_HOST: process.env.SSH_HOST?.trim() || '',
    SSH_PORT: process.env.SSH_PORT?.trim() || '22',
    SSH_USER: process.env.SSH_USER?.trim() || 'ubuntu',
    SSH_KEY_PATH: process.env.SSH_KEY_PATH?.trim() || '',
    PB_HOST: pbHost,
    PB_PORT: pbPort,
    PB_URL: pbUrl,
    GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
    CUSTOM_AI_ENDPOINT: process.env.CUSTOM_AI_ENDPOINT?.trim() || '',
    CUSTOM_AI_MODEL: process.env.CUSTOM_AI_MODEL?.trim() || 'warcore-local-v1',
    GITHUB_DEFAULT_USER: process.env.GITHUB_DEFAULT_USER?.trim() || 'tairipascacio-design',
    KEYSTORE_PATH: resolveKeystorePath(),
    KEYSTORE_ALIAS: process.env.KEYSTORE_ALIAS?.trim() || 'tug777',
    WORKSPACE_DIR: process.env.WORKSPACE_DIR?.trim() || '/opt/tug777-standalone/projects',
    RESOLVED_WORKSPACE_DIR: resolveWorkspaceDir(),
    PUBLIC_DOMAIN: process.env.PUBLIC_DOMAIN?.trim() || process.env.APP_URL?.trim() || '',
    ADMIN_USER: process.env.ADMIN_USER?.trim() || 'admin',
    maskedGithubToken: maskSecret(process.env.GITHUB_TOKEN),
    maskedKeystorePass: maskSecret(process.env.KEYSTORE_PASS),
    maskedKeyPass: maskSecret(process.env.KEY_PASS),
    maskedAdminPassword: maskSecret(process.env.ADMIN_PASSWORD),
    maskedSessionSecret: maskSecret(process.env.SESSION_SECRET),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    hasGithubToken: Boolean(process.env.GITHUB_TOKEN?.trim()),
    hasKeystorePass: Boolean(process.env.KEYSTORE_PASS?.trim()),
    hasKeyPass: Boolean(process.env.KEY_PASS?.trim()),
    hasAdminPassword: Boolean(process.env.ADMIN_PASSWORD?.trim()),
    hasSessionSecret: Boolean(process.env.SESSION_SECRET?.trim()),
    envFileExists: exists,
    envFilePermissions: perms,
  };
}
