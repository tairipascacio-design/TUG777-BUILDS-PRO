import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  getSanitizedEnvStatus,
  resolveArtifactsDir,
  resolveKeystorePath,
} from './envManager';
import {
  logBus,
  probeTopology,
  resolveSafeProjectDir,
  runCommandStreamed,
} from './execEngine';
import {
  BuildRecord,
  getBuildById,
  getProjectById,
  ProjectRecord,
  upsertBuild,
  upsertProject,
} from './pocketbaseClient';
import { injectTug777Branding } from './brandInjector';
import { writeDirectoryAsZip } from './zipBuilder';

// Strict single-concurrency build queue lock (prevents parallel Gradle runs on Ubuntu)
let activeBuildId: string | null = null;
let queueProcessing = false;
const pendingQueue: Array<() => Promise<void>> = [];

export function getBuildQueueStatus(): { activeBuildId: string | null; queuedCount: number } {
  return {
    activeBuildId,
    queuedCount: pendingQueue.length,
  };
}

export function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'tug777-app';
}

export function buildScratchTemplateHtml(name: string, description: string, packageId: string): string {
  const safeName = name.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeDesc = description.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName} — TUG777</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      background: #050505;
      color: #f5f5f5;
      font-family: system-ui, -apple-system, sans-serif;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    .shell {
      width: 100%;
      max-width: 720px;
      border: 1px solid rgba(212, 175, 55, 0.35);
      background: #0b0b0b;
      border-radius: 16px;
      overflow: hidden;
    }
    .banner { width: 100%; height: 220px; object-fit: cover; display: block; border-bottom: 1px solid rgba(212,175,55,0.25); }
    .body { padding: 28px; }
    h1 { font-size: 28px; margin-bottom: 10px; color: #fff3b0; }
    p { color: #b5b5b5; line-height: 1.6; margin-bottom: 18px; }
    .meta { font-family: monospace; font-size: 13px; color: #d4af37; }
  </style>
</head>
<body>
  <main class="shell">
    <img class="banner" src="/tug777-banner.jpg" alt="TUG777" />
    <div class="body">
      <h1>${safeName}</h1>
      <p>${safeDesc}</p>
      <div class="meta">Paquete: ${packageId} · Compilado en TUG777</div>
    </div>
  </main>
</body>
</html>
`;
}

export async function createScratchProject(input: {
  name: string;
  description: string;
  platform: 'web' | 'android' | 'hybrid';
  packageId?: string;
  version?: string;
}): Promise<ProjectRecord> {
  const slug = slugifyName(input.name);
  const projectDir = resolveSafeProjectDir(slug);
  fs.mkdirSync(projectDir, { recursive: true });

  const packageId = input.packageId?.trim() || `com.tug777.${slug.replace(/-/g, '')}`;
  const version = input.version?.trim() || '1.0.0';
  const id = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const indexHtmlPath = path.join(projectDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    fs.writeFileSync(
      indexHtmlPath,
      buildScratchTemplateHtml(input.name, input.description, packageId),
      'utf-8',
    );
  }

  const pkgPath = path.join(projectDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    fs.writeFileSync(
      pkgPath,
      JSON.stringify(
        {
          name: slug,
          version,
          private: true,
          description: input.description,
          scripts: {
            build: 'mkdir -p dist && cp -f index.html dist/index.html && (cp -rf public/* dist/ 2>/dev/null || true)',
          },
        },
        null,
        2,
      ),
      'utf-8',
    );
  }

  injectTug777Branding(projectDir, {
    appName: input.name,
    slug,
    packageId,
    version,
    versionCode: 1,
  });

  const now = new Date().toISOString();
  const project: ProjectRecord = {
    id,
    name: input.name.trim(),
    slug,
    packageId,
    platform: input.platform,
    source: 'scratch',
    description: input.description.trim(),
    workspacePath: projectDir,
    version,
    androidVersionCode: 0,
    status: 'ready',
    createdAt: now,
    updatedAt: now,
  };

  await upsertProject(project);
  logBus.push(project.id, 'success', `Proyecto creado en workspace ${projectDir} con sello TUG777.`);
  return project;
}

export async function cloneGithubRepoToWorkspace(input: {
  owner: string;
  repo: string;
  cloneUrl: string;
  language?: string;
  description?: string;
  platform?: 'web' | 'android' | 'hybrid';
}): Promise<ProjectRecord> {
  const slug = slugifyName(input.repo);
  const projectDir = resolveSafeProjectDir(slug);
  const id = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const env = getSanitizedEnvStatus();

  const parsed = new URL(input.cloneUrl);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') {
    throw new Error('Solo se permiten URLs HTTPS válidas de github.com');
  }

  if (fs.existsSync(path.join(projectDir, '.git'))) {
    logBus.push(id, 'info', `Actualizando repositorio existente en ${projectDir}...`);
    const pull = await runCommandStreamed(id, 'git', ['pull', '--ff-only'], projectDir);
    if (pull.code !== 0) {
      throw new Error(`Error actualizando repositorio: ${pull.stderr || pull.stdout}`);
    }
  } else {
    if (fs.existsSync(projectDir)) {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
    const authUrl = process.env.GITHUB_TOKEN?.trim()
      ? `https://x-access-token:${process.env.GITHUB_TOKEN.trim()}@github.com${parsed.pathname}`
      : input.cloneUrl;
    logBus.push(id, 'info', `Clonando ${input.owner}/${input.repo} hacia ${projectDir}...`);
    const parent = path.dirname(projectDir);
    fs.mkdirSync(parent, { recursive: true });
    const cloneRes = await runCommandStreamed(id, 'git', ['clone', '--depth', '1', authUrl, projectDir], parent);
    if (cloneRes.code !== 0) {
      const sanitizedErr = (cloneRes.stderr || cloneRes.stdout).replace(/x-access-token:[^@]+@/g, 'x-access-token:***@');
      throw new Error(`Fallo al clonar desde GitHub: ${sanitizedErr}`);
    }
  }

  const hasAndroid = fs.existsSync(path.join(projectDir, 'android', 'gradlew'));
  const detectedPlatform: 'web' | 'android' | 'hybrid' =
    input.platform || (hasAndroid ? 'hybrid' : 'web');

  const packageId = `com.tug777.${slug.replace(/-/g, '')}`;
  const version = '1.0.0';
  const existingGradleCode = hasAndroid ? readAndroidVersionCode(path.join(projectDir, 'android')) : 0;

  injectTug777Branding(projectDir, {
    appName: input.repo,
    slug,
    packageId,
    version,
    versionCode: existingGradleCode || 1,
  });

  const now = new Date().toISOString();
  const project: ProjectRecord = {
    id,
    name: input.repo,
    slug,
    packageId,
    platform: detectedPlatform,
    source: 'github',
    repoUrl: `https://github.com/${input.owner}/${input.repo}`,
    language: input.language || 'TypeScript',
    description: input.description || `Repositorio clonado de ${input.owner}/${input.repo} (usuario ${env.GITHUB_DEFAULT_USER})`,
    workspacePath: projectDir,
    version,
    androidVersionCode: existingGradleCode,
    status: 'ready',
    createdAt: now,
    updatedAt: now,
  };

  await upsertProject(project);
  logBus.push(project.id, 'success', `Repositorio ${input.owner}/${input.repo} clonado e inyectado con TUG777.`);
  return project;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function findCompiledBinary(dir: string, ext: '.apk' | '.aab'): string | null {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findCompiledBinary(full, ext);
      if (found) return found;
    } else if (entry.isFile() && entry.name.endsWith(ext) && !entry.name.includes('unsigned')) {
      return full;
    }
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.endsWith(ext)) return full;
  }
  return null;
}

export function readAndroidVersionCode(androidDir: string): number {
  for (const rel of ['app/build.gradle', 'app/build.gradle.kts']) {
    const full = path.join(androidDir, rel);
    if (!fs.existsSync(full)) continue;
    const raw = fs.readFileSync(full, 'utf-8');
    const match = raw.match(/\bversionCode\s*(?:=|\s)\s*(\d+)/);
    if (match) {
      return Number(match[1]) || 0;
    }
  }
  return 0;
}

export function patchAndroidGradleVersion(
  androidDir: string,
  versionCode: number,
  versionName: string,
): string | null {
  for (const rel of ['app/build.gradle', 'app/build.gradle.kts']) {
    const full = path.join(androidDir, rel);
    if (!fs.existsSync(full)) continue;
    let raw = fs.readFileSync(full, 'utf-8');
    const isKts = rel.endsWith('.kts');
    let updated = raw;

    if (/\bversionCode\s*(?:=|\s)\s*\d+/.test(updated)) {
      updated = updated.replace(
        /\bversionCode\s*(?:=|\s)\s*\d+/,
        isKts ? `versionCode = ${versionCode}` : `versionCode ${versionCode}`,
      );
    }
    if (/\bversionName\s*(?:=|\s)\s*["'][^"']*["']/.test(updated)) {
      updated = updated.replace(
        /\bversionName\s*(?:=|\s)\s*["'][^"']*["']/,
        isKts ? `versionName = "${versionName}"` : `versionName "${versionName}"`,
      );
    }

    if (updated !== raw) {
      fs.writeFileSync(full, updated, 'utf-8');
      return rel;
    }
  }
  return null;
}

async function executeBuildJob(buildId: string): Promise<BuildRecord> {
  const existingBuild = await getBuildById(buildId);
  if (!existingBuild) {
    throw new Error(`Compilación ${buildId} no encontrada en cola.`);
  }
  const project = await getProjectById(existingBuild.projectId);
  if (!project) {
    existingBuild.status = 'failed';
    existingBuild.signatureLabel = 'Proyecto eliminado antes de ejecutar compilación';
    existingBuild.finishedAt = new Date().toISOString();
    await upsertBuild(existingBuild);
    return existingBuild;
  }

  activeBuildId = buildId;
  const env = getSanitizedEnvStatus();
  const buildLogs: string[] = [...existingBuild.logs];
  const version = existingBuild.version;

  const pushBuildLog = (level: 'info' | 'warn' | 'error' | 'success' | 'cmd', msg: string) => {
    buildLogs.push(`[${new Date().toISOString()}] [${level.toUpperCase()}] ${msg}`);
    logBus.push(buildId, level, msg);
  };

  // Auto-increment Android versionCode for .apk / .aab builds
  const androidDir = path.join(project.workspacePath, 'android');
  let nextVersionCode = project.androidVersionCode || 1;
  if (existingBuild.target === 'apk' || existingBuild.target === 'aab') {
    const gradleCode = fs.existsSync(androidDir) ? readAndroidVersionCode(androidDir) : 0;
    nextVersionCode = Math.max(project.androidVersionCode || 0, gradleCode, 0) + 1;
    project.androidVersionCode = nextVersionCode;
    existingBuild.versionCode = nextVersionCode;
  }

  existingBuild.status = 'running';
  existingBuild.signatureLabel = 'Compilando e inyectando sello TUG777...';
  existingBuild.logs = buildLogs;
  project.status = 'building';
  project.version = version;
  await upsertProject(project);
  await upsertBuild(existingBuild);

  try {
    pushBuildLog(
      'info',
      `Iniciando pipeline TUG777 para ${project.name} (${existingBuild.target.toUpperCase()} v${version}${existingBuild.versionCode ? ` · versionCode ${existingBuild.versionCode}` : ''})...`,
    );

    if ((existingBuild.target === 'apk' || existingBuild.target === 'aab') && fs.existsSync(androidDir)) {
      const patchedGradle = patchAndroidGradleVersion(androidDir, nextVersionCode, version);
      if (patchedGradle) {
        pushBuildLog('info', `Auto-incrementado versionCode=${nextVersionCode} en ${patchedGradle}`);
      }
    }

    // Step 1: Mandatory TUG777 Brand Injection (+ optional Hub check)
    const injection = injectTug777Branding(project.workspacePath, {
      appName: project.name,
      slug: project.slug,
      packageId: project.packageId,
      version,
      versionCode: nextVersionCode,
      hubBaseUrl: project.hubBaseUrl,
      hubAppId: project.hubAppId,
    });
    pushBuildLog(
      'success',
      `Inyección TUG777 completada (${injection.injectedFiles.length} archivos${injection.hubInjected ? ' + verificación Hub' : ''}): ${injection.injectedFiles.join(', ')}`,
    );

    // Step 2: Run web build if package.json exists
    const pkgPath = path.join(project.workspacePath, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
      };
      if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0 && !fs.existsSync(path.join(project.workspacePath, 'node_modules'))) {
        pushBuildLog('info', 'Instalando dependencias npm del proyecto...');
        const installRes = await runCommandStreamed(buildId, 'npm', ['install', '--no-audit', '--no-fund'], project.workspacePath);
        if (installRes.code !== 0) {
          throw new Error('Fallo en npm install dentro del workspace');
        }
      }
      if (pkg.scripts?.build) {
        pushBuildLog('info', 'Ejecutando npm run build...');
        const buildRes = await runCommandStreamed(buildId, 'npm', ['run', 'build'], project.workspacePath);
        if (buildRes.code !== 0) {
          throw new Error('Fallo en npm run build');
        }
      }
      // Re-inject watermark + Hub snippet into dist/ after Vite/web build
      injectTug777Branding(project.workspacePath, {
        appName: project.name,
        slug: project.slug,
        packageId: project.packageId,
        version,
        versionCode: nextVersionCode,
        hubBaseUrl: project.hubBaseUrl,
        hubAppId: project.hubAppId,
      });
    }

    const artifactsDir = path.join(resolveArtifactsDir(), buildId);
    fs.mkdirSync(artifactsDir, { recursive: true });

    const topology = await probeTopology();
    const keystorePath = resolveKeystorePath();

    if (existingBuild.target === 'web') {
      const distDir = fs.existsSync(path.join(project.workspacePath, 'dist'))
        ? path.join(project.workspacePath, 'dist')
        : project.workspacePath;
      const artifactName = `${project.slug}-v${version}-tug777-web.zip`;
      const outPath = path.join(artifactsDir, artifactName);
      const zipStats = writeDirectoryAsZip(distDir, outPath);
      const hash = sha256File(outPath);

      existingBuild.status = 'completed';
      existingBuild.signed = topology.keystore.status === 'verified';
      existingBuild.signatureLabel = existingBuild.signed
        ? `Sello TUG777 + Keystore (${env.KEYSTORE_ALIAS}) verificado`
        : 'Empaquetado Web con Sello TUG777';
      existingBuild.artifactName = artifactName;
      existingBuild.artifactPath = outPath;
      existingBuild.downloadUrl = `/downloads/${buildId}/${artifactName}`;
      existingBuild.shareUrl = `/descarga/${buildId}`;
      existingBuild.sha256 = hash;
      existingBuild.fileSizeBytes = zipStats.size;
      existingBuild.finishedAt = new Date().toISOString();

      pushBuildLog('success', `Artefacto Web generado (${zipStats.fileCount} archivos, ${zipStats.size} bytes). SHA-256: ${hash.slice(0, 16)}...`);
    } else {
      // Android .APK or .AAB build pipeline
      const gradlewPath = path.join(androidDir, 'gradlew');
      const hasGradleWrapper = fs.existsSync(gradlewPath);
      const hasNativeEngine = topology.androidEngine.status === 'ready' && (hasGradleWrapper || Boolean(topology.androidEngine.gradlePath));

      if (!hasNativeEngine) {
        pushBuildLog(
          'warn',
          `Motor Gradle/Android SDK no detectado en este host (${topology.ubuntuHost.platform}). Ejecuta deploy/ubuntu-setup.sh o configura EXEC_MODE=ssh hacia tu servidor Ubuntu con Android SDK.`,
        );
        const artifactName = `${project.slug}-v${version}-c${nextVersionCode}-tug777-android-bundle.zip`;
        const outPath = path.join(artifactsDir, artifactName);
        const zipStats = writeDirectoryAsZip(project.workspacePath, outPath);
        const hash = sha256File(outPath);

        existingBuild.status = 'requires_sdk';
        existingBuild.signed = false;
        existingBuild.signatureLabel = 'Requiere Android SDK / Gradle en host Ubuntu para compilar binario firmado';
        existingBuild.artifactName = artifactName;
        existingBuild.artifactPath = outPath;
        existingBuild.downloadUrl = `/downloads/${buildId}/${artifactName}`;
        existingBuild.shareUrl = `/descarga/${buildId}`;
        existingBuild.sha256 = hash;
        existingBuild.fileSizeBytes = zipStats.size;
        existingBuild.finishedAt = new Date().toISOString();

        pushBuildLog(
          'info',
          `Paquete fuente listo para Gradle + TUG777 exportado (versionCode ${nextVersionCode}): ${artifactName} (${zipStats.size} bytes).`,
        );
      } else {
        // Real Gradle compilation on Ubuntu host
        if (!hasGradleWrapper && fs.existsSync(path.join(project.workspacePath, 'capacitor.config.json'))) {
          pushBuildLog('info', 'Sincronizando Capacitor Android (npx cap sync android)...');
          await runCommandStreamed(buildId, 'npx', ['cap', 'sync', 'android'], project.workspacePath);
          patchAndroidGradleVersion(androidDir, nextVersionCode, version);
        }

        const ksPass = process.env.KEYSTORE_PASS?.trim();
        const kPass = process.env.KEY_PASS?.trim() || ksPass;
        const hasSigningMaterial = fs.existsSync(keystorePath) && Boolean(ksPass);

        const gradleBin = hasGradleWrapper ? './gradlew' : 'gradle';
        const gradleTask = existingBuild.target === 'apk' ? 'assembleRelease' : 'bundleRelease';
        const gradleArgs = [gradleTask, '--no-daemon'];
        if (existingBuild.target === 'aab' && hasSigningMaterial && ksPass) {
          gradleArgs.push(
            `-Pandroid.injected.signing.store.file=${keystorePath}`,
            `-Pandroid.injected.signing.store.password=${ksPass}`,
            `-Pandroid.injected.signing.key.alias=${env.KEYSTORE_ALIAS}`,
            `-Pandroid.injected.signing.key.password=${kPass || ksPass}`,
          );
        }

        pushBuildLog('info', `Compilando ${existingBuild.target.toUpperCase()} (versionCode ${nextVersionCode}) con ${gradleBin} ${gradleTask}...`);
        const gradleRes = await runCommandStreamed(buildId, gradleBin, gradleArgs, androidDir);
        if (gradleRes.code !== 0) {
          throw new Error(`Gradle ${gradleTask} falló con código ${gradleRes.code}`);
        }

        const ext = existingBuild.target === 'apk' ? '.apk' : '.aab';
        const builtFile = findCompiledBinary(path.join(androidDir, 'app', 'build', 'outputs'), ext);
        if (!builtFile) {
          throw new Error(`No se encontró artefacto ${ext} después de Gradle ${gradleTask}`);
        }

        const artifactName = `${project.slug}-v${version}-c${nextVersionCode}-tug777-signed${ext}`;
        const outPath = path.join(artifactsDir, artifactName);

        if (ext === '.apk') {
          if (!hasSigningMaterial || !ksPass) {
            throw new Error('Falta keystore o KEYSTORE_PASS en .env para firmar el .APK (zipalign + apksigner v2/v3).');
          }
          const zipalignBin = topology.androidEngine.zipalignPath || 'zipalign';
          const apksignerBin = topology.androidEngine.apksignerPath || 'apksigner';

          const rawApk = path.join(artifactsDir, `${project.slug}-raw.apk`);
          const alignedApk = path.join(artifactsDir, `${project.slug}-aligned.apk`);
          fs.copyFileSync(builtFile, rawApk);

          pushBuildLog('info', 'Ejecutando zipalign (-p 4) sobre APK...');
          const alignRes = await runCommandStreamed(
            buildId,
            zipalignBin,
            ['-f', '-p', '4', rawApk, alignedApk],
            artifactsDir,
          );
          if (alignRes.code !== 0) {
            throw new Error(`zipalign falló con código ${alignRes.code}`);
          }

          pushBuildLog('info', `Firmando APK con apksigner v1/v2/v3 (alias ${env.KEYSTORE_ALIAS})...`);
          const signRes = await runCommandStreamed(
            buildId,
            apksignerBin,
            [
              'sign',
              '--ks',
              keystorePath,
              '--ks-key-alias',
              env.KEYSTORE_ALIAS,
              '--ks-pass',
              `pass:${ksPass}`,
              '--key-pass',
              `pass:${kPass || ksPass}`,
              '--v1-signing-enabled',
              'true',
              '--v2-signing-enabled',
              'true',
              '--v3-signing-enabled',
              'true',
              '--out',
              outPath,
              alignedApk,
            ],
            artifactsDir,
          );
          if (signRes.code !== 0) {
            throw new Error(`apksigner falló con código ${signRes.code}`);
          }

          const verifyRes = await runCommandStreamed(buildId, apksignerBin, ['verify', outPath], artifactsDir);
          if (verifyRes.code !== 0) {
            throw new Error('La verificación apksigner verify del .APK falló.');
          }
          existingBuild.signed = true;

          // Clean intermediate APK files
          fs.rmSync(rawApk, { force: true });
          fs.rmSync(alignedApk, { force: true });
        } else {
          // .AAB package for Google Play Console
          fs.copyFileSync(builtFile, outPath);
          if (hasSigningMaterial && ksPass) {
            pushBuildLog('info', `Verificando/firmando .AAB con jarsigner (alias ${env.KEYSTORE_ALIAS})...`);
            const verifyFirst = await runCommandStreamed(buildId, 'jarsigner', ['-verify', outPath], artifactsDir);
            if (verifyFirst.code !== 0) {
              const signRes = await runCommandStreamed(
                buildId,
                'jarsigner',
                [
                  '-verbose',
                  '-sigalg',
                  'SHA256withRSA',
                  '-digestalg',
                  'SHA-256',
                  '-keystore',
                  keystorePath,
                  '-storepass',
                  ksPass,
                  '-keypass',
                  kPass || ksPass,
                  outPath,
                  env.KEYSTORE_ALIAS,
                ],
                artifactsDir,
              );
              if (signRes.code !== 0) {
                throw new Error(`jarsigner falló al firmar .AAB (código ${signRes.code})`);
              }
            }
            existingBuild.signed = true;
          } else {
            existingBuild.signed = false;
          }
        }

        const hash = sha256File(outPath);
        const stat = fs.statSync(outPath);
        existingBuild.status = 'completed';
        existingBuild.signatureLabel = existingBuild.signed
          ? ext === '.apk'
            ? `Firmado zipalign + apksigner v2/v3 (${env.KEYSTORE_ALIAS})`
            : `Firmado para Google Play Console (${env.KEYSTORE_ALIAS})`
          : 'Compilado sin firma (falta keystore o contraseña en .env)';
        existingBuild.artifactName = artifactName;
        existingBuild.artifactPath = outPath;
        existingBuild.downloadUrl = `/downloads/${buildId}/${artifactName}`;
        existingBuild.shareUrl = `/descarga/${buildId}`;
        existingBuild.sha256 = hash;
        existingBuild.fileSizeBytes = stat.size;
        existingBuild.finishedAt = new Date().toISOString();

        pushBuildLog('success', `${ext.toUpperCase()} publicado en ${existingBuild.downloadUrl} (${stat.size} bytes).`);
      }
    }

    project.status = 'built';
    project.lastBuildId = existingBuild.id;
    project.updatedAt = new Date().toISOString();
    existingBuild.logs = buildLogs;
    await upsertBuild(existingBuild);
    await upsertProject(project);
    return existingBuild;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    pushBuildLog('error', `Compilación abortada: ${message}`);
    existingBuild.status = 'failed';
    existingBuild.signatureLabel = message;
    existingBuild.finishedAt = new Date().toISOString();
    existingBuild.logs = buildLogs;
    project.status = 'error';
    project.updatedAt = new Date().toISOString();
    await upsertBuild(existingBuild);
    await upsertProject(project);
    return existingBuild;
  } finally {
    activeBuildId = null;
  }
}

async function drainBuildQueue(): Promise<void> {
  if (queueProcessing) return;
  queueProcessing = true;
  try {
    while (pendingQueue.length > 0) {
      const task = pendingQueue.shift();
      if (task) {
        await task();
      }
    }
  } finally {
    queueProcessing = false;
  }
}

export async function enqueueProjectBuild(input: {
  projectId: string;
  target: 'web' | 'apk' | 'aab';
  version?: string;
}): Promise<{ build: BuildRecord; queued: boolean }> {
  const project = await getProjectById(input.projectId);
  if (!project) {
    throw new Error('Proyecto no encontrado');
  }

  const buildId = `bld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const version = input.version?.trim() || project.version || '1.0.0';
  const isBusy = Boolean(activeBuildId) || queueProcessing || pendingQueue.length > 0;

  const initialLog = isBusy
    ? `[${new Date().toISOString()}] [INFO] En cola: esperando finalización de compilación activa (${activeBuildId || 'en progreso'})...`
    : `[${new Date().toISOString()}] [INFO] Compilación programada para ejecución inmediata.`;

  const build: BuildRecord = {
    id: buildId,
    projectId: project.id,
    projectName: project.name,
    slug: project.slug,
    packageId: project.packageId,
    version,
    target: input.target,
    status: isBusy ? 'queued' : 'running',
    signed: false,
    signatureLabel: isBusy
      ? 'En cola — esperando compilación activa'
      : 'Preparando entorno TUG777...',
    logs: [initialLog],
    createdAt: new Date().toISOString(),
  };

  await upsertBuild(build);
  logBus.push(buildId, 'info', isBusy ? `Build ${buildId} añadido a la cola de compilación.` : `Build ${buildId} iniciado.`);

  pendingQueue.push(async () => {
    await executeBuildJob(buildId);
  });
  void drainBuildQueue();

  return { build, queued: isBusy };
}
