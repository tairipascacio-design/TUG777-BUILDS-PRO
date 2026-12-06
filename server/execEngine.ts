import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getSanitizedEnvStatus, resolveKeystorePath, resolveWorkspaceDir } from './envManager';

export interface LogEntry {
  id: string;
  jobId: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success' | 'cmd';
  message: string;
}

class LiveLogBus extends EventEmitter {
  private history: LogEntry[] = [];

  push(jobId: string, level: LogEntry['level'], message: string): LogEntry {
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      jobId,
      timestamp: new Date().toISOString(),
      level,
      message,
    };
    this.history.push(entry);
    if (this.history.length > 400) {
      this.history = this.history.slice(-400);
    }
    this.emit('log', entry);
    return entry;
  }

  getRecent(limit = 120): LogEntry[] {
    return this.history.slice(-limit);
  }
}

export const logBus = new LiveLogBus();

export function resolveSafeProjectDir(slug: string): string {
  const cleanSlug = slug.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
  if (!cleanSlug) {
    throw new Error('Nombre de proyecto inválido');
  }
  const baseDir = path.resolve(resolveWorkspaceDir());
  const targetDir = path.resolve(baseDir, cleanSlug);
  if (!targetDir.startsWith(baseDir + path.sep)) {
    throw new Error('Ruta fuera del workspace permitido');
  }
  return targetDir;
}

export function resolveSafeFileInsideProject(projectDir: string, relativePath: string): string {
  const baseDir = path.resolve(projectDir);
  const cleanRel = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleanRel);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    throw new Error(`Acceso denegado fuera del proyecto: ${relativePath}`);
  }
  return resolved;
}

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function runCommandStreamed(
  jobId: string,
  command: string,
  args: string[],
  cwd: string,
  extraEnv: Record<string, string> = {},
): Promise<CommandResult> {
  return new Promise((resolve) => {
    const envStatus = getSanitizedEnvStatus();
    logBus.push(jobId, 'cmd', `$ ${command} ${args.join(' ')}`);

    let proc;
    if (envStatus.EXEC_MODE === 'ssh' && envStatus.SSH_HOST) {
      const sshArgs: string[] = [
        '-p',
        String(Number(envStatus.SSH_PORT) || 22),
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=10',
        '-o',
        'StrictHostKeyChecking=accept-new',
      ];
      if (envStatus.SSH_KEY_PATH) {
        sshArgs.push('-i', envStatus.SSH_KEY_PATH);
      }
      const quotedCmd = [command, ...args].map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(' ');
      const remoteCmd = `cd '${cwd.replace(/'/g, "'\\''")}' && ${quotedCmd}`;
      sshArgs.push(`${envStatus.SSH_USER}@${envStatus.SSH_HOST}`, remoteCmd);
      proc = spawn('ssh', sshArgs, { shell: false, env: { ...process.env, ...extraEnv } });
    } else {
      proc = spawn(command, args, {
        cwd,
        shell: false,
        env: { ...process.env, ...extraEnv },
      });
    }

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      stdout += text;
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) logBus.push(jobId, 'info', line);
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      stderr += text;
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) logBus.push(jobId, 'warn', line);
      }
    });

    proc.on('error', (err) => {
      logBus.push(jobId, 'error', `Error ejecutando ${command}: ${err.message}`);
      resolve({ code: 1, stdout, stderr: `${stderr}\n${err.message}` });
    });

    proc.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function quickCommandExists(bin: string): Promise<string | null> {
  return new Promise((resolve) => {
    const p = spawn('which', [bin], { shell: false });
    let out = '';
    p.stdout.on('data', (d: Buffer) => {
      out += d.toString('utf-8');
    });
    p.on('close', (code) => {
      resolve(code === 0 && out.trim() ? out.trim() : null);
    });
    p.on('error', () => resolve(null));
  });
}

async function findAndroidBuildTool(bin: string, androidHome: string | null): Promise<string | null> {
  const fromPath = await quickCommandExists(bin);
  if (fromPath) return fromPath;

  const candidateRoots = [
    androidHome,
    '/opt/android-sdk',
    '/usr/lib/android-sdk',
  ].filter(Boolean) as string[];

  for (const root of candidateRoots) {
    const btDir = path.join(root, 'build-tools');
    if (!fs.existsSync(btDir)) continue;
    try {
      const versions = fs.readdirSync(btDir).sort().reverse();
      for (const ver of versions) {
        const candidate = path.join(btDir, ver, bin);
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    } catch {
      // Ignore unreadable build-tools dir
    }
  }
  return null;
}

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

export async function probeTopology(): Promise<TopologyStatus> {
  const env = getSanitizedEnvStatus();

  // 1. Ubuntu Host probe
  let hostStatus: 'online' | 'degraded' | 'offline' = 'online';
  let hostDetail = `${os.hostname()} (${os.arch()})`;
  if (env.EXEC_MODE === 'ssh') {
    if (!env.SSH_HOST) {
      hostStatus = 'degraded';
      hostDetail = 'Modo SSH seleccionado sin SSH_HOST configurado';
    } else {
      const sshRes = await new Promise<boolean>((resolve) => {
        const sshArgs = [
          '-p',
          String(Number(env.SSH_PORT) || 22),
          '-o',
          'BatchMode=yes',
          '-o',
          'ConnectTimeout=3',
          ...(env.SSH_KEY_PATH ? ['-i', env.SSH_KEY_PATH] : []),
          `${env.SSH_USER}@${env.SSH_HOST}`,
          'uname -srm',
        ];
        const p = spawn('ssh', sshArgs, { shell: false });
        let out = '';
        p.stdout.on('data', (d: Buffer) => (out += d.toString('utf-8')));
        p.on('close', (c) => {
          if (c === 0 && out.trim()) hostDetail = `SSH ${env.SSH_HOST} · ${out.trim()}`;
          resolve(c === 0);
        });
        p.on('error', () => resolve(false));
      });
      hostStatus = sshRes ? 'online' : 'offline';
      if (!sshRes) hostDetail = `Sin conexión SSH a ${env.SSH_USER}@${env.SSH_HOST}`;
    }
  }

  // 2. PocketBase probe
  let pbOnline = false;
  let pbDetail = `Sin respuesta en ${env.PB_URL}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    const resp = await fetch(`${env.PB_URL.replace(/\/+$/, '')}/api/health`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      pbOnline = true;
      pbDetail = `PocketBase activo en ${env.PB_HOST}:${env.PB_PORT}`;
    } else {
      pbDetail = `PocketBase HTTP ${resp.status}`;
    }
  } catch {
    pbOnline = false;
  }

  // 3. AI Router probe
  let customReachable = false;
  if (env.CUSTOM_AI_ENDPOINT) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const base = env.CUSTOM_AI_ENDPOINT.replace(/\/chat\/completions\/?$/, '');
      const resp = await fetch(base, { signal: controller.signal });
      clearTimeout(timer);
      customReachable = resp.status < 500;
    } catch {
      customReachable = false;
    }
  }

  const aiStatus: 'online' | 'degraded' | 'offline' =
    env.hasGeminiKey || customReachable
      ? 'online'
      : env.CUSTOM_AI_ENDPOINT
        ? 'degraded'
        : 'offline';

  const aiDetail = env.hasGeminiKey
    ? customReachable
      ? `${env.GEMINI_MODEL} + ${env.CUSTOM_AI_MODEL} listos`
      : `Router /v1/ai activo (${env.GEMINI_MODEL})`
    : customReachable
      ? `Endpoint local ${env.CUSTOM_AI_MODEL} activo`
      : 'Requiere GEMINI_API_KEY o CUSTOM_AI_ENDPOINT';

  // 4. Android Build Engine probe
  const androidHome =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    (fs.existsSync('/opt/android-sdk') ? '/opt/android-sdk' : null);

  const [javaPath, gradlePath, zipalignPath, apksignerPath, keytoolPath] = await Promise.all([
    quickCommandExists('java'),
    quickCommandExists('gradle'),
    findAndroidBuildTool('zipalign', androidHome),
    findAndroidBuildTool('apksigner', androidHome),
    quickCommandExists('keytool'),
  ]);

  const androidReady = Boolean(javaPath && (gradlePath || androidHome));
  const androidStatus = androidReady ? 'ready' : 'web_only';
  const androidDetail = androidReady
    ? `JDK + ${gradlePath ? 'Gradle' : 'Android SDK'}${zipalignPath && apksignerPath ? ' + zipalign/apksigner' : ''} disponibles`
    : 'Build Web/Source activo · Instala Android SDK en Ubuntu para .APK/.AAB';

  // 5. Keystore check on disk
  const keystorePath = resolveKeystorePath();
  let keystoreExists = false;
  try {
    keystoreExists = fs.existsSync(keystorePath) && fs.statSync(keystorePath).size > 0;
  } catch {
    keystoreExists = false;
  }

  const keystoreStatus = keystoreExists && env.hasKeystorePass ? 'verified' : 'pending';
  const keystoreDetail = keystoreExists
    ? env.hasKeystorePass
      ? `Keystore ${env.KEYSTORE_ALIAS} verificado en disco`
      : `Archivo detectado · falta KEYSTORE_PASS en .env`
    : `Pendiente en ${keystorePath}`;

  return {
    checkedAt: new Date().toISOString(),
    ubuntuHost: {
      status: hostStatus,
      mode: env.EXEC_MODE,
      detail: hostDetail,
      platform: `${os.type()} ${os.release()}`,
      nodeVersion: process.version,
      workspaceDir: env.RESOLVED_WORKSPACE_DIR,
    },
    pocketbase: {
      status: pbOnline ? 'online' : 'offline',
      url: env.PB_URL,
      port: env.PB_PORT,
      detail: pbDetail,
    },
    aiRouter: {
      status: aiStatus,
      geminiReady: env.hasGeminiKey,
      geminiModel: env.GEMINI_MODEL,
      customEndpoint: env.CUSTOM_AI_ENDPOINT,
      customModel: env.CUSTOM_AI_MODEL,
      customReachable,
      detail: aiDetail,
    },
    androidEngine: {
      status: androidStatus,
      javaPath,
      gradlePath,
      zipalignPath,
      apksignerPath,
      keytoolPath,
      androidHome,
      detail: androidDetail,
    },
    keystore: {
      status: keystoreStatus,
      path: keystorePath,
      alias: env.KEYSTORE_ALIAS,
      existsOnDisk: keystoreExists,
      hasPassword: env.hasKeystorePass,
      detail: keystoreDetail,
    },
  };
}
