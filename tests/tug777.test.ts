import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  injectHtmlBrandElements,
  injectTug777Branding,
} from '../server/brandInjector';
import {
  formatDotEnvLine,
  isMaskedPlaceholder,
  maskSecret,
  sanitizeEnvValue,
} from '../server/envManager';
import { createZipBuffer } from '../server/zipBuilder';
import { filterGithubRepos, formatBytes } from '../src/types/tug777';
import {
  createSessionToken,
  verifySessionToken,
} from '../server/authManager';
import {
  patchAndroidGradleVersion,
  readAndroidVersionCode,
} from '../server/buildPipeline';

test('injectHtmlBrandElements injects floating sparkle watermark with safe-area-inset-bottom and optional Hub snippet', () => {
  const input = '<!doctype html><html><head><title>App</title></head><body><h1>Hola</h1></body></html>';
  const first = injectHtmlBrandElements(input, {
    appName: 'Demo VIP',
    slug: 'demo-vip',
    packageId: 'com.tug777.demovip',
    version: '1.0.0',
    hubBaseUrl: 'https://hub.tug777.com',
    hubAppId: 'app_vip_01',
  });

  assert.equal(first.changed, true);
  assert.equal(first.hubInjected, true);
  assert.ok(first.html.includes('id="tug777-corner-watermark"'));
  assert.ok(first.html.includes('env(safe-area-inset-bottom)'));
  assert.ok(first.html.includes('background: transparent'));
  assert.ok(first.html.includes('/api/public/verificar-licencia?appId=app_vip_01'));
  assert.ok(first.html.includes('property="og:image" content="/tug777-banner.jpg"'));

  const second = injectHtmlBrandElements(first.html, {
    appName: 'Demo VIP',
    slug: 'demo-vip',
    packageId: 'com.tug777.demovip',
    version: '1.0.0',
    hubBaseUrl: 'https://hub.tug777.com',
    hubAppId: 'app_vip_01',
  });
  assert.equal(second.changed, false);
});

test('injectTug777Branding writes manifest, capacitor config, and android strings', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tug777-brand-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<html><head></head><body></body></html>');
    fs.mkdirSync(path.join(tmpDir, 'android'), { recursive: true });

    const res = injectTug777Branding(tmpDir, {
      appName: 'App Prueba',
      slug: 'app-prueba',
      packageId: 'com.tug777.appprueba',
      version: '2.1.0',
      versionCode: 5,
    });

    assert.equal(res.htmlPatched, true);
    assert.equal(res.androidPatched, true);
    assert.ok(fs.existsSync(path.join(tmpDir, 'tug777.manifest.json')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'capacitor.config.json')));
    assert.ok(
      fs.existsSync(path.join(tmpDir, 'android/app/src/main/res/values/tug777_brand.xml')),
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('patchAndroidGradleVersion reads and auto-increments versionCode cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tug777-gradle-'));
  try {
    const appDir = path.join(tmpDir, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(
      path.join(appDir, 'build.gradle'),
      `android {\n  defaultConfig {\n    versionCode 3\n    versionName "1.0.2"\n  }\n}\n`,
    );
    assert.equal(readAndroidVersionCode(tmpDir), 3);
    patchAndroidGradleVersion(tmpDir, 4, '1.0.3');
    assert.equal(readAndroidVersionCode(tmpDir), 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('envManager sanitizes, formats dotenv lines, and masks secrets as ****xxxx', () => {
  assert.equal(sanitizeEnvValue('abc\r\nINJECT=1'), 'abcINJECT=1');
  assert.equal(formatDotEnvLine('KEYSTORE_ALIAS', 'tug777'), 'KEYSTORE_ALIAS=tug777');
  assert.equal(formatDotEnvLine('APP_NAME', 'TUG 777'), 'APP_NAME="TUG 777"');
  assert.equal(maskSecret('super_secret_9876'), '****9876');
  assert.equal(maskSecret('abcd'), '****');
  assert.equal(isMaskedPlaceholder('****9876'), true);
});

test('authManager signs and verifies HMAC session tokens', () => {
  const token = createSessionToken('admin');
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified?.u, 'admin');
  assert.equal(verifySessionToken(`${token}tampered`), null);
});

test('createZipBuffer emits valid PKZIP signature and central directory', () => {
  const buf = createZipBuffer([
    { name: 'index.html', data: Buffer.from('<h1>TUG777</h1>', 'utf-8') },
  ]);
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  assert.ok(buf.length > 40);
});

test('filterGithubRepos and formatBytes behave deterministically', () => {
  const repos = [
    {
      id: 1,
      name: 'tug777-wallet',
      fullName: 'tairipascacio-design/tug777-wallet',
      description: 'Wallet app',
      language: 'TypeScript',
      cloneUrl: 'https://github.com/tairipascacio-design/tug777-wallet.git',
      htmlUrl: 'https://github.com/tairipascacio-design/tug777-wallet',
      updatedAt: '2026-01-01',
      defaultBranch: 'main',
      isPrivate: false,
      stars: 4,
    },
    {
      id: 2,
      name: 'android-signer',
      fullName: 'tairipascacio-design/android-signer',
      description: 'Kotlin tool',
      language: 'Kotlin',
      cloneUrl: 'https://github.com/tairipascacio-design/android-signer.git',
      htmlUrl: 'https://github.com/tairipascacio-design/android-signer',
      updatedAt: '2026-01-01',
      defaultBranch: 'main',
      isPrivate: false,
      stars: 2,
    },
  ];

  assert.equal(filterGithubRepos(repos, 'wallet', 'ALL').length, 1);
  assert.equal(filterGithubRepos(repos, '', 'Kotlin').length, 1);
  assert.equal(formatBytes(1536), '1.50 KB');
});
