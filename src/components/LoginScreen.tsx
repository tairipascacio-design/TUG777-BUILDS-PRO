import { FormEvent, useState } from 'react';
import { Lock, LogIn, ShieldCheck } from 'lucide-react';
import { GoldParticlesCanvas } from './GoldParticlesCanvas';
import { TugBanner } from './TugBrandMarks';
import { setMemorySessionToken, tugFetch } from '../utils/api';

interface LoginScreenProps {
  needsSetup: boolean;
  onAuthenticated: (user: string) => void;
}

export function LoginScreen({ needsSetup, onAuthenticated }: LoginScreenProps) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const resp = await tugFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        setError(data.error || 'No se pudo iniciar sesión.');
      } else {
        if (data.sessionToken) {
          setMemorySessionToken(data.sessionToken);
        }
        onAuthenticated(data.user || username.trim());
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-black px-4 py-10 text-neutral-100">
      <GoldParticlesCanvas density={48} className="fixed inset-0 h-full w-full" />

      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-[#d4af37]/40 bg-[#070707] shadow-[0_0_50px_rgba(212,175,55,0.16)]">
        <TugBanner heightClass="h-36" alt="TUG777 Platform Apps" />

        <div className="p-6 sm:p-7">
          <div className="mb-6 flex flex-col items-center text-center">
            <span className="tug777-gold-text text-3xl leading-none tracking-[0.12em]">
              TUG777
            </span>
            <span className="mt-1.5 text-[10px] font-semibold tracking-[0.22em] text-[#d4af37]/85">
              PLATFORM APPS • ACCESO PROTEGIDO
            </span>
          </div>

          {needsSetup && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#d4af37]/40 bg-black/80 px-3.5 py-2.5 text-xs text-[#fff3b0]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#d4af37]" aria-hidden="true" />
              <span>
                Primer acceso detectado sin <code className="font-mono">ADMIN_PASSWORD</code> en <code className="font-mono">.env</code>. Define tus credenciales iniciales para bloquear el panel.
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="tug-login-user" className="mb-1.5 block text-xs font-medium text-neutral-300">
                Usuario administrador
              </label>
              <input
                id="tug-login-user"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full rounded-lg border border-neutral-800 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="tug-login-pass" className="mb-1.5 block text-xs font-medium text-neutral-300">
                Contraseña
              </label>
              <input
                id="tug-login-pass"
                type="password"
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={needsSetup ? 'Mínimo 6 caracteres' : '••••••••'}
                required
                className="w-full rounded-lg border border-neutral-800 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:border-[#d4af37] focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="tug777-gold-btn inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm disabled:opacity-50"
            >
              {needsSetup ? (
                <>
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>{loading ? 'Guardando acceso...' : 'Configurar Acceso y Entrar'}</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>{loading ? 'Verificando...' : 'Entrar al Panel TUG777'}</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
