import { FormEvent, useEffect, useState } from 'react';
import { KeyRound, Lock, Save, ShieldCheck } from 'lucide-react';
import { SanitizedEnvStatus, TopologyStatus } from '../types/tug777';
import { tugFetch } from '../utils/api';

interface InfraConfigPanelProps {
  env: SanitizedEnvStatus | null;
  topology: TopologyStatus | null;
  onSaved: (env: SanitizedEnvStatus, topology: TopologyStatus) => void;
}

export function InfraConfigPanel({
  env,
  topology,
  onSaved,
}: InfraConfigPanelProps) {
  const [form, setForm] = useState({
    PORT: '3000',
    EXEC_MODE: 'local',
    SSH_HOST: '',
    SSH_PORT: '22',
    SSH_USER: 'ubuntu',
    SSH_KEY_PATH: '',
    PB_HOST: '127.0.0.1',
    PB_PORT: '8091',
    PB_URL: 'http://127.0.0.1:8091',
    GEMINI_MODEL: 'gemini-2.5-flash',
    CUSTOM_AI_ENDPOINT: '',
    CUSTOM_AI_MODEL: 'warcore-local-v1',
    GITHUB_DEFAULT_USER: 'tairipascacio-design',
    GITHUB_TOKEN: '',
    KEYSTORE_PATH: '/opt/tug777-standalone/keys/tug777.keystore',
    KEYSTORE_ALIAS: 'tug777',
    KEYSTORE_PASS: '',
    KEY_PASS: '',
    WORKSPACE_DIR: '/opt/tug777-standalone/projects',
    PUBLIC_DOMAIN: '',
    ADMIN_USER: 'admin',
    ADMIN_PASSWORD: '',
    SESSION_SECRET: '',
  });
  const [saving, setSaving] = useState(false);
  const [generatingKs, setGeneratingKs] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!env) return;
    setForm((prev) => ({
      ...prev,
      PORT: env.PORT,
      EXEC_MODE: env.EXEC_MODE,
      SSH_HOST: env.SSH_HOST,
      SSH_PORT: env.SSH_PORT,
      SSH_USER: env.SSH_USER,
      SSH_KEY_PATH: env.SSH_KEY_PATH,
      PB_HOST: env.PB_HOST,
      PB_PORT: env.PB_PORT,
      PB_URL: env.PB_URL,
      GEMINI_MODEL: env.GEMINI_MODEL || 'gemini-2.5-flash',
      CUSTOM_AI_ENDPOINT: env.CUSTOM_AI_ENDPOINT,
      CUSTOM_AI_MODEL: env.CUSTOM_AI_MODEL,
      GITHUB_DEFAULT_USER: env.GITHUB_DEFAULT_USER,
      GITHUB_TOKEN: env.maskedGithubToken || '',
      KEYSTORE_PATH: env.KEYSTORE_PATH,
      KEYSTORE_ALIAS: env.KEYSTORE_ALIAS,
      KEYSTORE_PASS: env.maskedKeystorePass || '',
      KEY_PASS: env.maskedKeyPass || '',
      WORKSPACE_DIR: env.WORKSPACE_DIR,
      PUBLIC_DOMAIN: env.PUBLIC_DOMAIN,
      ADMIN_USER: env.ADMIN_USER || 'admin',
      ADMIN_PASSWORD: env.maskedAdminPassword || '',
      SESSION_SECRET: env.maskedSessionSecret || '',
    }));
  }, [env]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const resp = await tugFetch('/api/infra/env', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await resp.json();
      if (!data.ok) {
        setFeedback({ ok: false, text: data.error || 'Error guardando .env en disco.' });
      } else {
        onSaved(data.env, data.topology);
        setFeedback({
          ok: true,
          text: `Archivo .env guardado en disco con permisos ${data.env.envFilePermissions || '600'}.`,
        });
      }
    } catch (err) {
      setFeedback({ ok: false, text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateKeystore = async () => {
    setGeneratingKs(true);
    setFeedback(null);
    try {
      const resp = await tugFetch('/api/infra/keystore/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await resp.json();
      if (!data.ok) {
        setFeedback({ ok: false, text: data.error || 'No se pudo generar el keystore.' });
      } else if (env) {
        onSaved(env, data.topology);
        setFeedback({ ok: true, text: 'Keystore tug777 generado (chmod 400) y verificado en disco.' });
      }
    } catch (err) {
      setFeedback({ ok: false, text: (err as Error).message });
    } finally {
      setGeneratingKs(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="rounded-xl border border-neutral-800 bg-[#070707] p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 pb-4">
          <div>
            <h2 className="text-base font-bold text-[#fff3b0]">
              Persistencia de Infraestructura y Credenciales (.env · 600)
            </h2>
            <p className="mt-1 text-xs text-neutral-400">
              Los secretos se muestran enmascarados (****xxxx) y solo se sobrescriben si ingresas un valor nuevo.
            </p>
          </div>
          <div className="flex items-center gap-2 font-mono text-xs text-neutral-300">
            <Lock className="h-3.5 w-3.5 text-[#d4af37]" aria-hidden="true" />
            <span>
              {env?.envFileExists
                ? `.env activo (chmod ${env.envFilePermissions || '600'})`
                : 'Se creará .env al guardar'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="env-exec-mode" className="mb-1.5 block text-xs font-medium text-neutral-300">
              EXEC_MODE (Servidor Ubuntu)
            </label>
            <select
              id="env-exec-mode"
              value={form.EXEC_MODE}
              onChange={(e) => setForm({ ...form, EXEC_MODE: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 text-sm text-white focus:border-[#d4af37] focus:outline-none"
            >
              <option value="local">local (Ubuntu directo)</option>
              <option value="ssh">ssh (Ubuntu remoto)</option>
            </select>
          </div>

          <div>
            <label htmlFor="env-workspace" className="mb-1.5 block text-xs font-medium text-neutral-300">
              WORKSPACE_DIR
            </label>
            <input
              id="env-workspace"
              type="text"
              value={form.WORKSPACE_DIR}
              onChange={(e) => setForm({ ...form, WORKSPACE_DIR: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="env-domain" className="mb-1.5 block text-xs font-medium text-neutral-300">
              PUBLIC_DOMAIN (QR y enlaces)
            </label>
            <input
              id="env-domain"
              type="text"
              value={form.PUBLIC_DOMAIN}
              onChange={(e) => setForm({ ...form, PUBLIC_DOMAIN: e.target.value })}
              placeholder="https://apps.tudominio.com"
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="env-pb-host" className="mb-1.5 block text-xs font-medium text-neutral-300">
              PB_HOST (Solo localhost)
            </label>
            <input
              id="env-pb-host"
              type="text"
              value={form.PB_HOST}
              onChange={(e) => setForm({ ...form, PB_HOST: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="env-pb-port" className="mb-1.5 block text-xs font-medium text-neutral-300">
              PB_PORT (PocketBase)
            </label>
            <input
              id="env-pb-port"
              type="text"
              value={form.PB_PORT}
              onChange={(e) => setForm({ ...form, PB_PORT: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="env-pb-url" className="mb-1.5 block text-xs font-medium text-neutral-300">
              PB_URL
            </label>
            <input
              id="env-pb-url"
              type="text"
              value={form.PB_URL}
              onChange={(e) => setForm({ ...form, PB_URL: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="env-gemini-model" className="mb-1.5 block text-xs font-medium text-neutral-300">
              GEMINI_MODEL (Router /v1/ai)
            </label>
            <input
              id="env-gemini-model"
              type="text"
              list="gemini-model-presets"
              value={form.GEMINI_MODEL}
              onChange={(e) => setForm({ ...form, GEMINI_MODEL: e.target.value })}
              placeholder="gemini-2.5-flash"
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
            <datalist id="gemini-model-presets">
              <option value="gemini-2.5-flash" />
              <option value="gemini-2.5-pro" />
            </datalist>
          </div>

          <div>
            <label htmlFor="env-ai-endpoint" className="mb-1.5 block text-xs font-medium text-neutral-300">
              CUSTOM_AI_ENDPOINT (ej. warcore-local-v1)
            </label>
            <input
              id="env-ai-endpoint"
              type="text"
              value={form.CUSTOM_AI_ENDPOINT}
              onChange={(e) => setForm({ ...form, CUSTOM_AI_ENDPOINT: e.target.value })}
              placeholder="http://127.0.0.1:11434/v1/chat/completions"
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="env-ai-model" className="mb-1.5 block text-xs font-medium text-neutral-300">
              CUSTOM_AI_MODEL
            </label>
            <input
              id="env-ai-model"
              type="text"
              value={form.CUSTOM_AI_MODEL}
              onChange={(e) => setForm({ ...form, CUSTOM_AI_MODEL: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="env-gh-user" className="mb-1.5 block text-xs font-medium text-neutral-300">
              GITHUB_DEFAULT_USER
            </label>
            <input
              id="env-gh-user"
              type="text"
              value={form.GITHUB_DEFAULT_USER}
              onChange={(e) => setForm({ ...form, GITHUB_DEFAULT_USER: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="env-gh-token" className="mb-1.5 block text-xs font-medium text-neutral-300">
              GITHUB_TOKEN (repos privados / cuota)
            </label>
            <input
              id="env-gh-token"
              type="password"
              value={form.GITHUB_TOKEN}
              onChange={(e) => setForm({ ...form, GITHUB_TOKEN: e.target.value })}
              placeholder={env?.maskedGithubToken || 'ghp_...'}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
            />
          </div>
        </div>

        {/* Security / Panel Auth Section */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-neutral-800 pt-5 md:grid-cols-3">
          <div>
            <label htmlFor="env-admin-user" className="mb-1.5 block text-xs font-medium text-neutral-300">
              ADMIN_USER
            </label>
            <input
              id="env-admin-user"
              type="text"
              value={form.ADMIN_USER}
              onChange={(e) => setForm({ ...form, ADMIN_USER: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="env-admin-pass" className="mb-1.5 block text-xs font-medium text-neutral-300">
              ADMIN_PASSWORD
            </label>
            <input
              id="env-admin-pass"
              type="password"
              value={form.ADMIN_PASSWORD}
              onChange={(e) => setForm({ ...form, ADMIN_PASSWORD: e.target.value })}
              placeholder={env?.maskedAdminPassword || 'Nueva contraseña admin'}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="env-session-secret" className="mb-1.5 block text-xs font-medium text-neutral-300">
              SESSION_SECRET
            </label>
            <input
              id="env-session-secret"
              type="password"
              value={form.SESSION_SECRET}
              onChange={(e) => setForm({ ...form, SESSION_SECRET: e.target.value })}
              placeholder={env?.maskedSessionSecret || 'Secreto HMAC de sesión'}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
            />
          </div>
        </div>

        {form.EXEC_MODE === 'ssh' && (
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-neutral-800 pt-5 md:grid-cols-4">
            <div>
              <label htmlFor="env-ssh-host" className="mb-1.5 block text-xs font-medium text-neutral-300">
                SSH_HOST
              </label>
              <input
                id="env-ssh-host"
                type="text"
                value={form.SSH_HOST}
                onChange={(e) => setForm({ ...form, SSH_HOST: e.target.value })}
                placeholder="192.168.1.50"
                className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="env-ssh-port" className="mb-1.5 block text-xs font-medium text-neutral-300">
                SSH_PORT
              </label>
              <input
                id="env-ssh-port"
                type="text"
                value={form.SSH_PORT}
                onChange={(e) => setForm({ ...form, SSH_PORT: e.target.value })}
                className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs tabular-nums text-white focus:border-[#d4af37] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="env-ssh-user" className="mb-1.5 block text-xs font-medium text-neutral-300">
                SSH_USER
              </label>
              <input
                id="env-ssh-user"
                type="text"
                value={form.SSH_USER}
                onChange={(e) => setForm({ ...form, SSH_USER: e.target.value })}
                className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="env-ssh-key" className="mb-1.5 block text-xs font-medium text-neutral-300">
                SSH_KEY_PATH
              </label>
              <input
                id="env-ssh-key"
                type="text"
                value={form.SSH_KEY_PATH}
                onChange={(e) => setForm({ ...form, SSH_KEY_PATH: e.target.value })}
                placeholder="/root/.ssh/id_ed25519"
                className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Keystore Section */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-neutral-800 pt-5 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="env-ks-path" className="mb-1.5 block text-xs font-medium text-neutral-300">
              KEYSTORE_PATH
            </label>
            <input
              id="env-ks-path"
              type="text"
              value={form.KEYSTORE_PATH}
              onChange={(e) => setForm({ ...form, KEYSTORE_PATH: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="env-ks-alias" className="mb-1.5 block text-xs font-medium text-neutral-300">
              KEYSTORE_ALIAS
            </label>
            <input
              id="env-ks-alias"
              type="text"
              value={form.KEYSTORE_ALIAS}
              onChange={(e) => setForm({ ...form, KEYSTORE_ALIAS: e.target.value })}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="env-ks-pass" className="mb-1.5 block text-xs font-medium text-neutral-300">
              KEYSTORE_PASS
            </label>
            <input
              id="env-ks-pass"
              type="password"
              value={form.KEYSTORE_PASS}
              onChange={(e) => setForm({ ...form, KEYSTORE_PASS: e.target.value })}
              placeholder={env?.maskedKeystorePass || 'Contraseña keystore'}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="env-k-pass" className="mb-1.5 block text-xs font-medium text-neutral-300">
              KEY_PASS
            </label>
            <input
              id="env-k-pass"
              type="password"
              value={form.KEY_PASS}
              onChange={(e) => setForm({ ...form, KEY_PASS: e.target.value })}
              placeholder={env?.maskedKeyPass || 'Contraseña alias'}
              className="w-full rounded-lg border border-neutral-800 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
            />
          </div>
        </div>

        {/* Read-only Gemini status */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-black/80 px-4 py-3 text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className={`h-4 w-4 ${env?.hasGeminiKey ? 'text-emerald-400' : 'text-amber-300'}`}
              aria-hidden="true"
            />
            <span className="text-neutral-300">
              Gemini API (servidor):{' '}
              <strong className="text-white">
                {env?.hasGeminiKey
                  ? `Configurada · Modelo ${env.GEMINI_MODEL}`
                  : 'Pendiente en entorno del servidor'}
              </strong>
            </span>
          </div>
          <span className="font-mono text-neutral-500">
            Workspace efectivo: {env?.RESOLVED_WORKSPACE_DIR}
          </span>
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-lg border px-4 py-2.5 text-xs ${
              feedback.ok
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void handleGenerateKeystore()}
            disabled={generatingKs}
            className="inline-flex items-center gap-2 rounded-lg border border-[#d4af37]/45 bg-black px-4 py-2.5 text-xs font-semibold text-[#d4af37] hover:bg-neutral-900 disabled:opacity-40 whitespace-nowrap"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {generatingKs
                ? 'Generando Keystore...'
                : topology?.keystore.existsOnDisk
                  ? 'Regenerar Keystore tug777'
                  : 'Generar Keystore tug777 en Disco'}
            </span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="tug777-gold-btn inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm whitespace-nowrap disabled:opacity-40"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? 'Guardando...' : 'Guardar en .env (600)'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
