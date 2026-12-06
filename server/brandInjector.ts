import fs from 'node:fs';
import path from 'node:path';

export interface BrandInjectionMeta {
  appName: string;
  slug: string;
  packageId: string;
  version: string;
  versionCode?: number;
  author?: string;
  hubBaseUrl?: string;
  hubAppId?: string;
}

export interface BrandInjectionResult {
  injectedFiles: string[];
  bannerCopied: boolean;
  htmlPatched: boolean;
  androidPatched: boolean;
  hubInjected: boolean;
}

export const TUG777_CORNER_WATERMARK_SNIPPET = `<!-- TUG777_MANDATORY_WATERMARK_START -->
<style>
  @keyframes tug777DustFloat {
    0%, 100% { transform: translate3d(0, 0, 0) scale(0.75); opacity: 0.25; }
    50% { transform: translate3d(var(--dx, 3px), var(--dy, -7px), 0) scale(1.2); opacity: 0.95; }
  }
  @keyframes tug777Twinkle {
    0%, 100% { opacity: 0.2; transform: scale(0.7) rotate(0deg); }
    50% { opacity: 1; transform: scale(1.25) rotate(45deg); }
  }
  #tug777-corner-watermark {
    position: fixed;
    bottom: calc(16px + env(safe-area-inset-bottom));
    right: 18px;
    z-index: 9998;
    pointer-events: none;
    user-select: none;
    background: transparent;
    border: none;
    padding: 4px 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  #tug777-corner-watermark .tug777-wm-text {
    position: relative;
    font-family: 'Outfit', system-ui, -apple-system, sans-serif;
    font-style: italic;
    font-weight: 900;
    font-size: 16px;
    letter-spacing: 0.14em;
    line-height: 1;
    background: linear-gradient(135deg, #fff7cc 0%, #e5c158 50%, #b8860b 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.72)) drop-shadow(0 0 10px rgba(229, 193, 88, 0.55));
  }
  #tug777-corner-watermark .tug777-dust {
    position: absolute;
    border-radius: 9999px;
    pointer-events: none;
    animation: tug777DustFloat var(--dur, 2.8s) ease-in-out infinite;
    animation-delay: var(--delay, 0s);
  }
  #tug777-corner-watermark .tug777-star {
    position: absolute;
    width: 6px;
    height: 6px;
    pointer-events: none;
    animation: tug777Twinkle var(--dur, 2.2s) ease-in-out infinite;
    animation-delay: var(--delay, 0s);
  }
</style>
<div id="tug777-corner-watermark" aria-hidden="true">
  <span class="tug777-dust" style="width:2.5px;height:2.5px;background:#fff7cc;box-shadow:0 0 6px #fff7cc;top:-4px;left:4px;--dx:-3px;--dy:-8px;--dur:2.6s;--delay:0s;"></span>
  <span class="tug777-dust" style="width:2px;height:2px;background:#e5c158;box-shadow:0 0 5px #e5c158;top:2px;right:-2px;--dx:4px;--dy:-6px;--dur:3.1s;--delay:0.5s;"></span>
  <span class="tug777-dust" style="width:2px;height:2px;background:#ffffff;box-shadow:0 0 6px #fff7cc;bottom:-2px;left:22px;--dx:2px;--dy:-7px;--dur:2.4s;--delay:1.1s;"></span>
  <span class="tug777-dust" style="width:2.5px;height:2.5px;background:#e5c158;box-shadow:0 0 6px #e5c158;top:-5px;right:18px;--dx:-2px;--dy:-9px;--dur:3.4s;--delay:0.8s;"></span>
  <span class="tug777-dust" style="width:1.5px;height:1.5px;background:#fff7cc;box-shadow:0 0 4px #ffffff;bottom:1px;right:8px;--dx:3px;--dy:-5px;--dur:2.9s;--delay:1.5s;"></span>
  <svg class="tug777-star" style="top:-6px;left:42%;--dur:2.3s;--delay:0.3s;" viewBox="0 0 12 12" fill="none"><path d="M6 0L7.2 4.8L12 6L7.2 7.2L6 12L4.8 7.2L0 6L4.8 4.8L6 0Z" fill="#fff7cc"/></svg>
  <svg class="tug777-star" style="bottom:-4px;right:2px;width:5px;height:5px;--dur:2.7s;--delay:1.2s;" viewBox="0 0 12 12" fill="none"><path d="M6 0L7.2 4.8L12 6L7.2 7.2L6 12L4.8 7.2L0 6L4.8 4.8L6 0Z" fill="#ffffff"/></svg>
  <span class="tug777-wm-text">TUG777</span>
</div>
<!-- TUG777_MANDATORY_WATERMARK_END -->`;

export function buildHubLicenseSnippet(hubBaseUrl?: string, hubAppId?: string): string | null {
  const rawBase = hubBaseUrl?.trim();
  const rawAppId = hubAppId?.trim();
  if (!rawBase || !rawAppId) return null;

  let normalizedBase = '';
  try {
    const parsed = new URL(rawBase);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    normalizedBase = parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }

  const endpoint = `${normalizedBase}/api/public/verificar-licencia?appId=${encodeURIComponent(rawAppId)}`;
  return `<!-- TUG777_HUB_LICENSE_START -->
<script>
(function () {
  var endpoint = ${JSON.stringify(endpoint)};
  var appId = ${JSON.stringify(rawAppId)};
  window.__TUG777_HUB_LICENSE__ = { status: 'checking', appId: appId };
  try {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, 5000) : null;
    fetch(endpoint, { method: 'GET', mode: 'cors', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (data) {
        if (timer) clearTimeout(timer);
        window.__TUG777_HUB_LICENSE__ = Object.assign({ status: 'verified', appId: appId }, data || {});
        window.dispatchEvent(new CustomEvent('tug777:license', { detail: window.__TUG777_HUB_LICENSE__ }));
      })
      .catch(function (err) {
        if (timer) clearTimeout(timer);
        window.__TUG777_HUB_LICENSE__ = { status: 'unverified', appId: appId, error: String(err && err.message || err) };
        window.dispatchEvent(new CustomEvent('tug777:license', { detail: window.__TUG777_HUB_LICENSE__ }));
      });
  } catch (_) {
    window.__TUG777_HUB_LICENSE__ = { status: 'unverified', appId: appId };
  }
})();
</script>
<!-- TUG777_HUB_LICENSE_END -->`;
}

export function injectHtmlBrandElements(
  htmlContent: string,
  meta: BrandInjectionMeta,
): { html: string; changed: boolean; hubInjected: boolean } {
  let updated = htmlContent;
  let changed = false;
  let hubInjected = false;

  const wmBlockRegex = /<!-- TUG777_MANDATORY_WATERMARK_START -->[\s\S]*?<!-- TUG777_MANDATORY_WATERMARK_END -->/;
  if (wmBlockRegex.test(updated)) {
    const replaced = updated.replace(wmBlockRegex, TUG777_CORNER_WATERMARK_SNIPPET);
    if (replaced !== updated) {
      updated = replaced;
      changed = true;
    }
  } else {
    if (updated.includes('</body>')) {
      updated = updated.replace('</body>', `  ${TUG777_CORNER_WATERMARK_SNIPPET}\n</body>`);
    } else {
      updated = `${updated}\n${TUG777_CORNER_WATERMARK_SNIPPET}`;
    }
    changed = true;
  }

  const hubBlockRegex = /<!-- TUG777_HUB_LICENSE_START -->[\s\S]*?<!-- TUG777_HUB_LICENSE_END -->/;
  const hubRemoveRegex = /\s*<!-- TUG777_HUB_LICENSE_START -->[\s\S]*?<!-- TUG777_HUB_LICENSE_END -->/;
  const hubSnippet = buildHubLicenseSnippet(meta.hubBaseUrl, meta.hubAppId);
  if (hubSnippet) {
    hubInjected = true;
    if (hubBlockRegex.test(updated)) {
      const replaced = updated.replace(hubBlockRegex, hubSnippet);
      if (replaced !== updated) {
        updated = replaced;
        changed = true;
      }
    } else if (updated.includes('</head>')) {
      updated = updated.replace('</head>', `  ${hubSnippet}\n</head>`);
      changed = true;
    } else if (updated.includes('</body>')) {
      updated = updated.replace('</body>', `  ${hubSnippet}\n</body>`);
      changed = true;
    } else {
      updated = `${updated}\n${hubSnippet}`;
      changed = true;
    }
  } else if (hubRemoveRegex.test(updated)) {
    updated = updated.replace(hubRemoveRegex, '');
    changed = true;
  }

  if (!updated.includes('property="og:image"')) {
    const ogBlock = [
      `  <meta name="author" content="TUG777" />`,
      `  <meta property="og:title" content="${escapeHtmlAttr(meta.appName)} — TUG777" />`,
      `  <meta property="og:image" content="/tug777-banner.jpg" />`,
      `  <meta name="twitter:card" content="summary_large_image" />`,
      `  <meta name="twitter:image" content="/tug777-banner.jpg" />`,
    ].join('\n');

    if (updated.includes('</head>')) {
      updated = updated.replace('</head>', `${ogBlock}\n</head>`);
    } else {
      updated = `${ogBlock}\n${updated}`;
    }
    changed = true;
  }

  return { html: updated, changed, hubInjected };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function findOfficialBannerSource(rootDir: string): string | null {
  const directBanner = path.resolve(rootDir, 'public', 'tug777-banner.jpg');
  if (fs.existsSync(directBanner)) return directBanner;

  const assetsImages = path.resolve(rootDir, 'src', 'assets', 'images');
  if (fs.existsSync(assetsImages)) {
    const files = fs.readdirSync(assetsImages).filter((f) => f.startsWith('tug777_banner') && f.endsWith('.jpg'));
    if (files.length > 0) {
      return path.resolve(assetsImages, files[0]);
    }
  }
  return null;
}

export function injectTug777Branding(
  projectDir: string,
  meta: BrandInjectionMeta,
  appRootDir: string = process.cwd(),
): BrandInjectionResult {
  const injectedFiles: string[] = [];
  let bannerCopied = false;
  let htmlPatched = false;
  let androidPatched = false;
  let hubInjected = false;

  // 1. Write TUG777 manifest metadata
  const manifestPath = path.join(projectDir, 'tug777.manifest.json');
  const manifestPayload = {
    brand: 'TUG777',
    author: meta.author || 'TUG777',
    appName: meta.appName,
    slug: meta.slug,
    packageId: meta.packageId,
    version: meta.version,
    versionCode: meta.versionCode ?? 1,
    watermarkInjected: true,
    hubBaseUrl: meta.hubBaseUrl?.trim() || undefined,
    hubAppId: meta.hubAppId?.trim() || undefined,
    bannerAsset: 'tug777-banner.jpg',
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifestPayload, null, 2), 'utf-8');
  injectedFiles.push('tug777.manifest.json');

  // 2. Ensure Capacitor config carries TUG777 appId & appName if web/capacitor project
  const capConfigPath = path.join(projectDir, 'capacitor.config.json');
  if (fs.existsSync(capConfigPath)) {
    try {
      const existingCap = JSON.parse(fs.readFileSync(capConfigPath, 'utf-8')) as Record<string, unknown>;
      existingCap.appId = meta.packageId;
      existingCap.appName = meta.appName;
      fs.writeFileSync(capConfigPath, JSON.stringify(existingCap, null, 2), 'utf-8');
      injectedFiles.push('capacitor.config.json');
    } catch {
      // Leave malformed external config untouched
    }
  } else {
    const capPayload = {
      appId: meta.packageId,
      appName: meta.appName,
      webDir: fs.existsSync(path.join(projectDir, 'dist')) ? 'dist' : 'public',
      bundledWebRuntime: false,
    };
    fs.writeFileSync(capConfigPath, JSON.stringify(capPayload, null, 2), 'utf-8');
    injectedFiles.push('capacitor.config.json');
  }

  // 3. Copy official tug777-banner.jpg into project public/ and dist/
  const bannerSrc = findOfficialBannerSource(appRootDir);
  if (bannerSrc) {
    const targetPublicDir = path.join(projectDir, 'public');
    fs.mkdirSync(targetPublicDir, { recursive: true });
    fs.copyFileSync(bannerSrc, path.join(targetPublicDir, 'tug777-banner.jpg'));
    injectedFiles.push('public/tug777-banner.jpg');

    const targetDistDir = path.join(projectDir, 'dist');
    if (fs.existsSync(targetDistDir)) {
      fs.copyFileSync(bannerSrc, path.join(targetDistDir, 'tug777-banner.jpg'));
      injectedFiles.push('dist/tug777-banner.jpg');
    }
    bannerCopied = true;
  }

  // 4. Patch index.html (and dist/index.html if present) with mandatory floating sparkle watermark, optional Hub check & OG tags
  for (const relHtml of ['index.html', 'public/index.html', 'dist/index.html']) {
    const fullHtml = path.join(projectDir, relHtml);
    if (fs.existsSync(fullHtml)) {
      const raw = fs.readFileSync(fullHtml, 'utf-8');
      const patched = injectHtmlBrandElements(raw, meta);
      if (patched.hubInjected) hubInjected = true;
      if (patched.changed) {
        fs.writeFileSync(fullHtml, patched.html, 'utf-8');
        injectedFiles.push(relHtml);
        htmlPatched = true;
      }
    }
  }

  // 5. Patch Android native resources if android/ directory exists
  const androidResDir = path.join(projectDir, 'android', 'app', 'src', 'main', 'res');
  if (fs.existsSync(path.join(projectDir, 'android'))) {
    const drawableDir = path.join(androidResDir, 'drawable');
    fs.mkdirSync(drawableDir, { recursive: true });
    if (bannerSrc) {
      fs.copyFileSync(bannerSrc, path.join(drawableDir, 'tug777_banner.jpg'));
      injectedFiles.push('android/app/src/main/res/drawable/tug777_banner.jpg');
      androidPatched = true;
    }

    const valuesDir = path.join(androidResDir, 'values');
    fs.mkdirSync(valuesDir, { recursive: true });
    const stringsPath = path.join(valuesDir, 'tug777_brand.xml');
    const stringsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <string name="tug777_brand">TUG777</string>
  <string name="tug777_package">${escapeHtmlAttr(meta.packageId)}</string>
  <string name="tug777_version">${escapeHtmlAttr(meta.version)}</string>
  <integer name="tug777_version_code">${meta.versionCode ?? 1}</integer>
</resources>
`;
    fs.writeFileSync(stringsPath, stringsXml, 'utf-8');
    injectedFiles.push('android/app/src/main/res/values/tug777_brand.xml');
    androidPatched = true;
  }

  return {
    injectedFiles,
    bannerCopied,
    htmlPatched,
    androidPatched,
    hubInjected,
  };
}
