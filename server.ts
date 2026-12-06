import fs from 'node:fs';
import path from 'node:path';
import express, { Request, Response } from 'express';
import QRCode from 'qrcode';
import {
  getSanitizedEnvStatus,
  loadPersistentEnv,
  resolveArtifactsDir,
  saveEnvConfig,
  EnvKey,
  ALLOWED_ENV_KEYS,
} from './server/envManager';
import {
  logBus,
  probeTopology,
  resolveSafeFileInsideProject,
  runCommandStreamed,
} from './server/execEngine';
import {
  BuildRecord,
  getBuildById,
  getProjectById,
  listBuilds,
  listProjects,
  upsertProject,
} from './server/pocketbaseClient';
import { aiRouter } from './server/aiRouter';
import {
  cloneGithubRepoToWorkspace,
  createScratchProject,
  enqueueProjectBuild,
  getBuildQueueStatus,
} from './server/buildPipeline';
import {
  claimInitialAdminCredentials,
  clearSessionCookie,
  createSessionToken,
  extractRequestSession,
  needsInitialAdminSetup,
  requireAdminAuth,
  setSessionCookie,
  verifyAdminCredentials,
} from './server/authManager';

loadPersistentEnv();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Static public assets (serves public/tug777-banner.jpg directly)
const publicDir = path.resolve(process.cwd(), 'public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
}

// =============================================================================
// 1. Public Authentication Endpoints
// =============================================================================
app.get('/api/auth/status', (req: Request, res: Response) => {
  const { session, viaCookie } = extractRequestSession(req);
  res.json({
    ok: true,
    authenticated: Boolean(session),
    user: session?.u || null,
    viaCookie,
    needsSetup: needsInitialAdminSetup(),
  });
});

app.post('/api/auth/setup', (req: Request, res: Response) => {
  const { username, password } = req.body as { username?: string; password?: string };
  const result = claimInitialAdminCredentials(String(username || ''), String(password || ''));
  if (!result.ok) {
    res.status(403).json({ ok: false, error: result.error });
    return;
  }
  const cleanUser = String(username || '').trim();
  const token = createSessionToken(cleanUser);
  setSessionCookie(res, token);
  logBus.push('auth', 'success', `Credencial inicial de administrador configurada para "${cleanUser}".`);
  res.json({ ok: true, user: cleanUser, sessionToken: token });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const { username, password } = req.body as { username?: string; password?: string };
  if (needsInitialAdminSetup()) {
    res.status(400).json({
      ok: false,
      code: 'SETUP_REQUIRED',
      error: 'Configura primero el usuario y contraseña de administrador.',
    });
    return;
  }
  if (!verifyAdminCredentials(String(username || ''), String(password || ''))) {
    res.status(401).json({
      ok: false,
      code: 'INVALID_CREDENTIALS',
      error: 'Usuario o contraseña incorrectos.',
    });
    return;
  }
  const cleanUser = String(username || '').trim();
  const token = createSessionToken(cleanUser);
  setSessionCookie(res, token);
  logBus.push('auth', 'info', `Inicio de sesión administrativo: ${cleanUser}`);
  res.json({ ok: true, user: cleanUser, sessionToken: token });
});

app.post('/api/auth/logout', (_req: Request, res: Response) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

// =============================================================================
// 2. Public Distribution & Direct Binary Download Routes (No Login Required)
// =============================================================================
function toPublicBuildView(build: BuildRecord) {
  return {
    id: build.id,
    projectId: build.projectId,
    projectName: build.projectName,
    slug: build.slug,
    packageId: build.packageId,
    version: build.version,
    versionCode: build.versionCode,
    target: build.target,
    status: build.status,
    signed: build.signed,
    signatureLabel: build.signatureLabel,
    artifactName: build.artifactName,
    downloadUrl: build.downloadUrl,
    shareUrl: `/descarga/${build.id}`,
    sha256: build.sha256,
    fileSizeBytes: build.fileSizeBytes,
    createdAt: build.createdAt,
    finishedAt: build.finishedAt,
  };
}

app.get('/api/public/builds/:id', async (req: Request, res: Response) => {
  const build = await getBuildById(String(req.params.id));
  if (!build) {
    res.status(404).json({ ok: false, error: 'Compilación no encontrada.' });
    return;
  }
  res.json({ ok: true, build: toPublicBuildView(build) });
});

app.get('/api/public/builds/:id/qr', async (req: Request, res: Response) => {
  const build = await getBuildById(String(req.params.id));
  if (!build || !build.downloadUrl) {
    res.status(404).json({ ok: false, error: 'Artefacto sin enlace de descarga.' });
    return;
  }
  const env = getSanitizedEnvStatus();
  const origin =
    env.PUBLIC_DOMAIN?.replace(/\/+$/, '') ||
    `${req.protocol}://${req.get('host')}`;
  const fullDownloadUrl = `${origin}${build.downloadUrl}`;
  const shareUrl = `${origin}/descarga/${build.id}`;

  // Generate direct install QR code ONLY for .APK artifacts
  const isApkFile = build.target === 'apk' && Boolean(build.artifactName?.endsWith('.apk'));
  if (!isApkFile) {
    res.json({
      ok: true,
      qrDataUrl: null,
      qrAllowed: false,
      downloadUrl: fullDownloadUrl,
      shareUrl,
    });
    return;
  }

  const dataUrl = await QRCode.toDataURL(fullDownloadUrl, {
    width: 320,
    margin: 2,
    color: {
      dark: '#d4af37',
      light: '#050505',
    },
  });
  res.json({ ok: true, qrDataUrl: dataUrl, qrAllowed: true, downloadUrl: fullDownloadUrl, shareUrl });
});

app.get('/downloads/:buildId/:filename', async (req: Request, res: Response) => {
  const buildId = String(req.params.buildId).replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = path.basename(String(req.params.filename));
  const artifactsRoot = path.resolve(resolveArtifactsDir());
  const filePath = path.resolve(artifactsRoot, buildId, filename);
  if (!filePath.startsWith(artifactsRoot + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).send('Artefacto no encontrado en TUG777.');
    return;
  }

  const safeDownloadName = filename.replace(/["\r\n]/g, '');
  if (filename.toLowerCase().endsWith('.apk')) {
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  } else if (filename.toLowerCase().endsWith('.aab')) {
    res.setHeader('Content-Type', 'application/octet-stream');
  } else if (filename.toLowerCase().endsWith('.zip')) {
    res.setHeader('Content-Type', 'application/zip');
  }
  res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  res.sendFile(filePath);
});

// =============================================================================
// 3. Protected Admin APIs & /v1/ai Router (Require Session Auth)
// =============================================================================
app.use('/v1/ai', requireAdminAuth, aiRouter);

app.get('/api/logs/stream', requireAdminAuth, (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const recent = logBus.getRecent(80);
  res.write(`data: ${JSON.stringify({ type: 'history', entries: recent })}\n\n`);

  const onLog = (entry: unknown) => {
    res.write(`data: ${JSON.stringify({ type: 'log', entry })}\n\n`);
  };
  logBus.on('log', onLog);

  const heartbeat = setInterval(() => {
    res.write(': keep-alive\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    logBus.off('log', onLog);
  });
});

app.get('/api/infra/topology', requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    const topology = await probeTopology();
    res.json({ ok: true, topology, env: getSanitizedEnvStatus() });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.get('/api/infra/env', requireAdminAuth, (_req: Request, res: Response) => {
  res.json({ ok: true, env: getSanitizedEnvStatus() });
});

app.post('/api/infra/env', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const body = req.body as Record<string, unknown>;
    const updates: Partial<Record<EnvKey, string>> = {};
    for (const key of ALLOWED_ENV_KEYS) {
      if (key === 'GEMINI_API_KEY') continue; // Managed exclusively via server secrets
      if (typeof body[key] === 'string') {
        updates[key] = body[key] as string;
      }
    }
    const result = saveEnvConfig(updates);
    const topology = await probeTopology();
    logBus.push('system', 'success', `Configuración .env guardada en disco (600): ${result.updatedKeys.join(', ') || 'sin cambios'}`);
    res.json({ ok: true, updatedKeys: result.updatedKeys, env: getSanitizedEnvStatus(), topology });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.post('/api/infra/keystore/generate', requireAdminAuth, async (req: Request, res: Response) => {
  const { dname = 'CN=TUG777, OU=Platform Apps, O=TUG777, L=Miami, ST=FL, C=US' } = req.body as {
    dname?: string;
  };
  const env = getSanitizedEnvStatus();
  const ksPass = process.env.KEYSTORE_PASS?.trim();
  if (!ksPass || ksPass.length < 6) {
    res.status(400).json({
      ok: false,
      error: 'Configura y guarda primero KEYSTORE_PASS (mínimo 6 caracteres) en .env antes de generar el keystore.',
    });
    return;
  }

  const topology = await probeTopology();
  if (!topology.androidEngine.keytoolPath) {
    res.status(400).json({
      ok: false,
      error: 'keytool (OpenJDK 17) no está instalado en este host. Ejecuta deploy/ubuntu-setup.sh en tu servidor Ubuntu.',
    });
    return;
  }

  try {
    fs.mkdirSync(path.dirname(env.KEYSTORE_PATH), { recursive: true });
    const kPass = process.env.KEY_PASS?.trim() || ksPass;
    const cmdRes = await runCommandStreamed(
      'keystore',
      'keytool',
      [
        '-genkeypair',
        '-v',
        '-keystore',
        env.KEYSTORE_PATH,
        '-alias',
        env.KEYSTORE_ALIAS || 'tug777',
        '-keyalg',
        'RSA',
        '-keysize',
        '2048',
        '-validity',
        '10000',
        '-storepass',
        ksPass,
        '-keypass',
        kPass,
        '-dname',
        dname,
      ],
      process.cwd(),
    );
    if (cmdRes.code !== 0) {
      res.status(500).json({ ok: false, error: cmdRes.stderr || 'Error generando keystore' });
      return;
    }
    try {
      fs.chmodSync(env.KEYSTORE_PATH, 0o400);
    } catch {
      // Ignore on filesystems without chmod support
    }
    const updatedTopo = await probeTopology();
    res.json({ ok: true, topology: updatedTopo });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

// GitHub Explorer
app.get('/api/github/repos', requireAdminAuth, async (req: Request, res: Response) => {
  const env = getSanitizedEnvStatus();
  const username = String(req.query.user || env.GITHUB_DEFAULT_USER || 'tairipascacio-design')
    .replace(/[^a-zA-Z0-9-]/g, '');

  if (!username) {
    res.status(400).json({ ok: false, error: 'Usuario de GitHub inválido.' });
    return;
  }

  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'TUG777-Platform-Apps',
    };
    const token = process.env.GITHUB_TOKEN?.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const ghResp = await fetch(
      `https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=updated&per_page=50`,
      { headers, signal: controller.signal },
    );
    clearTimeout(timer);

    if (!ghResp.ok) {
      const text = await ghResp.text().catch(() => '');
      res.status(ghResp.status).json({
        ok: false,
        error: `GitHub API (${ghResp.status}): ${text.slice(0, 180)}`,
      });
      return;
    }

    const repos = (await ghResp.json()) as Array<{
      id: number;
      name: string;
      full_name: string;
      description: string | null;
      language: string | null;
      clone_url: string;
      html_url: string;
      updated_at: string;
      default_branch: string;
      private: boolean;
      stargazers_count: number;
    }>;

    res.json({
      ok: true,
      user: username,
      repos: repos.map((r) => ({
        id: r.id,
        name: r.name,
        fullName: r.full_name,
        description: r.description || '',
        language: r.language || 'Otro',
        cloneUrl: r.clone_url,
        htmlUrl: r.html_url,
        updatedAt: r.updated_at,
        defaultBranch: r.default_branch,
        isPrivate: r.private,
        stars: r.stargazers_count,
      })),
    });
  } catch (err) {
    res.status(502).json({ ok: false, error: `Error consultando GitHub: ${(err as Error).message}` });
  }
});

app.post('/api/github/clone', requireAdminAuth, async (req: Request, res: Response) => {
  const { owner, repo, cloneUrl, language, description, platform } = req.body as {
    owner?: string;
    repo?: string;
    cloneUrl?: string;
    language?: string;
    description?: string;
    platform?: 'web' | 'android' | 'hybrid';
  };

  if (!owner || !repo || !cloneUrl) {
    res.status(400).json({ ok: false, error: 'Faltan datos del repositorio a clonar.' });
    return;
  }

  try {
    const project = await cloneGithubRepoToWorkspace({
      owner,
      repo,
      cloneUrl,
      language,
      description,
      platform,
    });
    res.json({ ok: true, project });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

// Projects & Optional Hub Connection
app.get('/api/projects', requireAdminAuth, async (_req: Request, res: Response) => {
  const projects = await listProjects();
  res.json({ ok: true, projects });
});

app.post('/api/projects', requireAdminAuth, async (req: Request, res: Response) => {
  const { name, description, platform = 'hybrid', packageId, version } = req.body as {
    name?: string;
    description?: string;
    platform?: 'web' | 'android' | 'hybrid';
    packageId?: string;
    version?: string;
  };

  if (!name?.trim()) {
    res.status(400).json({ ok: false, error: 'El nombre del proyecto es obligatorio.' });
    return;
  }

  try {
    const project = await createScratchProject({
      name: name.trim(),
      description: description?.trim() || 'Aplicación generada en TUG777 Platform Apps.',
      platform,
      packageId,
      version,
    });
    res.json({ ok: true, project });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.post('/api/projects/:id/hub', requireAdminAuth, async (req: Request, res: Response) => {
  const project = await getProjectById(String(req.params.id));
  if (!project) {
    res.status(404).json({ ok: false, error: 'Proyecto no encontrado.' });
    return;
  }
  const { hubBaseUrl = '', hubAppId = '' } = req.body as {
    hubBaseUrl?: string;
    hubAppId?: string;
  };
  const cleanBase = String(hubBaseUrl).trim();
  const cleanAppId = String(hubAppId).trim();

  if (cleanBase) {
    try {
      const parsed = new URL(cleanBase);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ ok: false, error: 'HUB_BASE_URL debe iniciar con http:// o https://' });
        return;
      }
    } catch {
      res.status(400).json({ ok: false, error: 'HUB_BASE_URL inválida.' });
      return;
    }
  }

  project.hubBaseUrl = cleanBase || undefined;
  project.hubAppId = cleanAppId || undefined;
  project.updatedAt = new Date().toISOString();
  await upsertProject(project);

  logBus.push(
    project.id,
    'info',
    cleanBase && cleanAppId
      ? `Conexión al Hub configurada (${cleanBase} · appId=${cleanAppId}).`
      : 'Conexión opcional al Hub desactivada para este proyecto.',
  );
  res.json({ ok: true, project });
});

app.get('/api/projects/:id/files', requireAdminAuth, async (req: Request, res: Response) => {
  const project = await getProjectById(String(req.params.id));
  if (!project) {
    res.status(404).json({ ok: false, error: 'Proyecto no encontrado.' });
    return;
  }

  const walk = (dir: string, rel = ''): string[] => {
    if (!fs.existsSync(dir)) return [];
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        out.push(...walk(full, nextRel));
      } else {
        out.push(nextRel);
      }
    }
    return out;
  };

  res.json({ ok: true, files: walk(project.workspacePath) });
});

app.get('/api/projects/:id/file', requireAdminAuth, async (req: Request, res: Response) => {
  const project = await getProjectById(String(req.params.id));
  const relPath = String(req.query.path || '');
  if (!project || !relPath) {
    res.status(400).json({ ok: false, error: 'Proyecto o ruta inválida.' });
    return;
  }

  try {
    const full = resolveSafeFileInsideProject(project.workspacePath, relPath);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.status(404).json({ ok: false, error: 'Archivo no encontrado.' });
      return;
    }
    const content = fs.readFileSync(full, 'utf-8');
    res.json({ ok: true, path: relPath, content });
  } catch (err) {
    res.status(403).json({ ok: false, error: (err as Error).message });
  }
});

// Builds & Queue Lock
app.get('/api/builds', requireAdminAuth, async (req: Request, res: Response) => {
  const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
  const builds = await listBuilds(projectId);
  res.json({ ok: true, builds, queue: getBuildQueueStatus() });
});

app.post('/api/builds', requireAdminAuth, async (req: Request, res: Response) => {
  const { projectId, target = 'web', version } = req.body as {
    projectId?: string;
    target?: 'web' | 'apk' | 'aab';
    version?: string;
  };

  if (!projectId) {
    res.status(400).json({ ok: false, error: 'Se requiere projectId.' });
    return;
  }
  if (!['web', 'apk', 'aab'].includes(target)) {
    res.status(400).json({ ok: false, error: 'Target inválido. Usa web, apk o aab.' });
    return;
  }

  try {
    const result = await enqueueProjectBuild({ projectId, target, version });
    res.json({ ok: true, build: result.build, queued: result.queued, queue: getBuildQueueStatus() });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.get('/api/builds/:id', requireAdminAuth, async (req: Request, res: Response) => {
  const build = await getBuildById(String(req.params.id));
  if (!build) {
    res.status(404).json({ ok: false, error: 'Compilación no encontrada.' });
    return;
  }
  res.json({ ok: true, build });
});

app.get('/api/builds/:id/qr', requireAdminAuth, async (req: Request, res: Response) => {
  const build = await getBuildById(String(req.params.id));
  if (!build || !build.downloadUrl) {
    res.status(404).json({ ok: false, error: 'Artefacto sin enlace de descarga.' });
    return;
  }
  const env = getSanitizedEnvStatus();
  const origin =
    env.PUBLIC_DOMAIN?.replace(/\/+$/, '') ||
    `${req.protocol}://${req.get('host')}`;
  const fullDownloadUrl = `${origin}${build.downloadUrl}`;
  const shareUrl = `${origin}/descarga/${build.id}`;

  const isApkFile = build.target === 'apk' && Boolean(build.artifactName?.endsWith('.apk'));
  if (!isApkFile) {
    res.json({
      ok: true,
      qrDataUrl: null,
      qrAllowed: false,
      downloadUrl: fullDownloadUrl,
      shareUrl,
    });
    return;
  }

  const dataUrl = await QRCode.toDataURL(fullDownloadUrl, {
    width: 320,
    margin: 2,
    color: {
      dark: '#d4af37',
      light: '#050505',
    },
  });
  res.json({ ok: true, qrDataUrl: dataUrl, qrAllowed: true, downloadUrl: fullDownloadUrl, shareUrl });
});

// =============================================================================
// 4. Vite Dev Middleware / Production SPA & Public /descarga/:buildId OpenGraph
// =============================================================================
function extractPublicBuildId(urlPath: string): string | null {
  if (urlPath.startsWith('/descarga/')) {
    return urlPath.replace('/descarga/', '').split('/')[0] || null;
  }
  if (urlPath.startsWith('/share/')) {
    return urlPath.replace('/share/', '').split('/')[0] || null;
  }
  return null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get(['/descarga/:buildId', '/share/:buildId'], async (req: Request, res: Response, next) => {
      try {
        const build = await getBuildById(String(req.params.buildId));
        const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        if (build) {
          const safeTitle = `${escapeHtml(build.projectName)} v${escapeHtml(build.version)} — TUG777`;
          res.status(200).set({ 'Content-Type': 'text/html' }).end(
            transformed.replace(/<title>.*?<\/title>/, `<title>${safeTitle}</title>`),
          );
          return;
        }
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
      } catch (e) {
        next(e);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', async (req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      const publicBuildId = extractPublicBuildId(req.path);
      if (publicBuildId) {
        const build = await getBuildById(publicBuildId);
        if (build && fs.existsSync(indexFile)) {
          const safeTitle = `${escapeHtml(build.projectName)} v${escapeHtml(build.version)} — TUG777`;
          const html = fs.readFileSync(indexFile, 'utf-8').replace(
            /<title>.*?<\/title>/,
            `<title>${safeTitle}</title>`,
          );
          res.status(200).set({ 'Content-Type': 'text/html' }).send(html);
          return;
        }
      }
      res.sendFile(indexFile);
    });
  }

  app.listen(port, '0.0.0.0', () => {
    logBus.push('system', 'success', `TUG777 Platform Apps escuchando en http://0.0.0.0:${port}`);
    console.log(`TUG777 listening on http://0.0.0.0:${port}`);
  });
}

startServer();
