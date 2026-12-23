import React, { useState } from 'react';
import { Layers, Moon, Sun } from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  formatGoogleAuthError,
  initAuthRuntime,
  signInWithGoogle,
} from '../lib/firebase.ts';
import type { UserProfile } from '../types/workspace.ts';

interface AuthViewProps {
  theme: 'light' | 'dark';
  initialError?: string | null;
  onToggleTheme: () => void;
  onAuthenticated: (user: UserProfile, localToken: string | null) => void;
}

export function AuthView({
  theme,
  initialError = null,
  onToggleTheme,
  onAuthenticated,
}: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await api.register({ name, email, password });
        onAuthenticated(res.user, res.token);
      } else {
        const res = await api.login({ email, password });
        onAuthenticated(res.user, res.token);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to authenticate right now.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setLoading(true);
    try {
      const runtime = await initAuthRuntime();
      if (runtime.googleOAuthEnabled) {
        if (window.self === window.top) {
          window.location.assign('/api/v1/auth/google');
          return;
        }

        const width = 520;
        const height = 640;
        const left = Math.max(
          0,
          window.screenX + (window.outerWidth - width) / 2,
        );
        const top = Math.max(
          0,
          window.screenY + (window.outerHeight - height) / 2,
        );
        const popup = window.open(
          '/api/v1/auth/google',
          'strata_google_oauth',
          `width=${width},height=${height},left=${left},top=${top}`,
        );

        if (!popup) {
          setLoading(false);
          setError(
            'Popup window was blocked by your browser. Please allow popups for this site and try again.',
          );
          return;
        }

        let finished = false;
        const cleanup = (
          handler: (event: MessageEvent) => void,
          timer: number,
        ) => {
          window.removeEventListener('message', handler);
          window.clearInterval(timer);
        };

        const messageHandler = async (event: MessageEvent) => {
          if (event.origin !== window.location.origin) return;
          if (event.source !== popup) return;
          const payload = event.data as { type?: string; error?: string } | null;
          if (!payload?.type) return;

          if (payload.type === 'STRATA_GOOGLE_AUTH_SUCCESS') {
            finished = true;
            cleanup(messageHandler, pollTimer);
            try {
              const session = await api.exchangeGoogleOAuthSession();
              onAuthenticated(session.user, session.token);
            } catch (exchangeErr) {
              setError(
                exchangeErr instanceof Error
                  ? exchangeErr.message
                  : 'Unable to finalize Google sign-in.',
              );
            } finally {
              setLoading(false);
            }
          } else if (payload.type === 'STRATA_GOOGLE_AUTH_ERROR') {
            finished = true;
            cleanup(messageHandler, pollTimer);
            setError(payload.error || 'Google sign-in failed.');
            setLoading(false);
          }
        };

        window.addEventListener('message', messageHandler);

        const pollTimer = window.setInterval(async () => {
          if (popup.closed && !finished) {
            finished = true;
            cleanup(messageHandler, pollTimer);
            try {
              const session = await api.exchangeGoogleOAuthSession();
              onAuthenticated(session.user, session.token);
            } catch {
              setError('Google sign-in window was closed before completing.');
            } finally {
              setLoading(false);
            }
          }
        }, 500);
        return;
      }

      const result = await signInWithGoogle();
      if (result === 'redirecting') {
        return;
      }
      const me = await api.getMe();
      onAuthenticated(me.user, null);
    } catch (err) {
      setError(formatGoogleAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <header className="h-16 px-6 lg:px-10 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Layers className="h-4 w-4" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight">
            Strata Workspace
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          aria-label="Toggle color theme"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-3.5 w-3.5" />
              <span>Light mode</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5" />
              <span>Dark mode</span>
            </>
          )}
        </button>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 max-w-[1360px] w-full mx-auto px-6 lg:px-10 py-10 lg:py-16 gap-12 items-center">
        <section className="lg:col-span-6 space-y-8">
          <div className="space-y-4 max-w-xl">
            <p className="text-xs font-medium tracking-wide text-blue-600 dark:text-blue-400">
              Engineering &amp; Product Operations
            </p>
            <h1 className="font-display text-3xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              One workspace for issues, workflows, and team velocity.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Strata unifies multi-workspace tenant isolation, human-readable
              issue tracking, configurable project workflows, and synchronized
              Kanban and List views backed by PostgreSQL.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="space-y-1.5">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                01. Multi-Workspace Isolation
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Separate organizations, teams, and permissions with role-based
                membership enforcement.
              </p>
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                02. Transactional Issue Keys
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Atomic project sequences generate clean keys such as CORE-101
                across concurrent updates.
              </p>
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                03. Synchronized Views
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Switch seamlessly between drag-and-drop Kanban columns and
                high-density tabular lists.
              </p>
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                04. Self-Hostable Core
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Deploy with Docker Compose, PostgreSQL, Redis, and MinIO or run
                directly on Cloud SQL.
              </p>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 flex justify-center lg:justify-end">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                {mode === 'login' ? 'Sign in to Strata' : 'Create your account'}
              </h2>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'login'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'register'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Register
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Work email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alex@company.com"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === 'register'
                      ? 'Minimum 8 characters'
                      : 'Enter your password'
                  }
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 px-4 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors"
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign in to workspace'
                    : 'Create account'}
              </button>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="px-3 text-xs text-slate-500 dark:text-slate-400">
                or
              </span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full h-10 px-4 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
