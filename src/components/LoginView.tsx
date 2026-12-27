import React, { useState } from 'react';
import { Lock, Mail, ShieldCheck, ArrowRight, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { signInWithGoogle } from '../lib/firebase';
import type { AuthUser } from '../shared/types';

interface LoginViewProps {
  requiresBootstrap: boolean;
  defaultAdminEmail: string;
  onAuthenticated: (user: AuthUser) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  requiresBootstrap,
  defaultAdminEmail,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'setup' | 'login'>(requiresBootstrap ? 'setup' : 'login');
  const [name, setName] = useState('Andaru');
  const [email, setEmail] = useState(defaultAdminEmail || 'andaru@lunapos.id');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'setup') {
      if (password.length < 8) {
        setError('Please choose a password with at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Password confirmation does not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'setup' ? '/api/auth/bootstrap' : '/api/auth/login';
      const body =
        mode === 'setup' ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password };
      const data = await apiRequest<{ user: AuthUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onAuthenticated(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleBusy(true);
    try {
      const credential = await signInWithGoogle();
      const idToken = await credential.user.getIdToken();
      const data = await apiRequest<{ user: AuthUser }>('/api/auth/google', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      onAuthenticated(data.user);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or failed. Please try again.',
      );
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div className="luna-canvas min-h-screen flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-5xl grid lg:grid-cols-12 gap-8 items-stretch">
        {/* Left brand showcase panel */}
        <div className="hidden lg:flex lg:col-span-6 glass-panel rounded-[28px] p-10 flex-col justify-between relative overflow-hidden anim-card-stagger [animation-delay:0ms]">
          <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-purple-400/25 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-sky-400/20 blur-3xl pointer-events-none" />

          <div className="relative">
            <div className="flex items-center gap-3 mb-10">
              <img
                src="/assets/aistudio/logo_luna_4fbff2a3.png?v=2"
                alt="LUNAHD logo"
                className="w-11 h-11 object-contain drop-shadow-[0_8px_18px_rgba(88,28,135,0.28)] shrink-0"
              />
              <div>
                <div className="text-xl font-bold tracking-tight text-[#4C1D95]">LUNAHD</div>
                <div className="text-xs text-[#4C476B]">HubData · PT Luna Aplikasi Indonesia</div>
              </div>
            </div>

            <h1 className="text-3xl font-bold leading-tight text-[#1E1B4B] mb-4" style={{ textWrap: 'balance' }}>
              Centralized merchant operations & multi-MID QRIS analytics.
            </h1>
            <p className="text-sm text-[#4C476B] leading-relaxed max-w-md">
              Built to replace legacy spreadsheets with structured outlet onboarding, live MRR billing calculations, DGP multi-PJP tracking, and one-click Excel & Google Sheets backup.
            </p>
          </div>

          <div className="relative grid grid-cols-3 gap-4 pt-8 border-t border-purple-900/10">
            <div>
              <div className="text-2xl font-bold text-[#4C1D95] tabular-nums">3-Tab</div>
              <div className="text-xs text-[#4C476B] mt-1">Structured entry</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-[#4C1D95] tabular-nums">Multi-PJP</div>
              <div className="text-xs text-[#4C476B] mt-1">DANA, Netzme & more</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-[#4C1D95] tabular-nums">RBAC</div>
              <div className="text-xs text-[#4C476B] mt-1">5 role profiles</div>
            </div>
          </div>
        </div>

        {/* Right glass authentication card */}
        <div className="lg:col-span-6 glass-panel-solid rounded-[28px] p-8 sm:p-10 flex flex-col justify-center anim-card-stagger [animation-delay:70ms]">
          <div className="lg:hidden flex items-center gap-3 mb-6">
            <img
              src="/assets/aistudio/logo_luna_4fbff2a3.png?v=2"
              alt="LUNAHD logo"
              className="w-9 h-9 object-contain drop-shadow-[0_6px_14px_rgba(88,28,135,0.25)] shrink-0"
            />
            <div>
              <div className="text-lg font-bold text-[#4C1D95]">LUNAHD</div>
              <div className="text-xs text-[#4C476B]">LUNAPOS HubData</div>
            </div>
          </div>

          <div className="mb-6">
            <div className="text-xs font-semibold text-[#6D28D9] mb-1.5 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              {mode === 'setup' ? 'First-Run Admin Setup' : 'Workspace Sign-In'}
            </div>
            <h2 className="text-2xl font-bold text-[#1E1B4B] tracking-tight">
              {mode === 'setup' ? 'Claim your admin account' : 'Welcome back'}
            </h2>
            <p className="text-sm text-[#4C476B] mt-1.5">
              {mode === 'setup'
                ? 'Set a secure administrator password to unlock LUNAHD and configure your team.'
                : 'Sign in with your LUNAPOS credentials or Google account to continue.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl bg-rose-50/90 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700 anim-dropdown-in"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'setup' && (
              <div>
                <label htmlFor="setup-name" className="block text-xs font-semibold text-[#1E1B4B] mb-1.5">
                  Admin Display Name
                </label>
                <input
                  id="setup-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  placeholder="System Administrator"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-[#1E1B4B] mb-1.5">
                Work Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#4C476B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="glass-input w-full rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                  placeholder="andaru@lunapos.id"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-[#1E1B4B] mb-1.5">
                {mode === 'setup' ? 'Create Password (min. 8 chars)' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#4C476B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="glass-input w-full rounded-xl pl-10 pr-10 py-2.5 text-sm"
                  placeholder="Enter password"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#4C476B] hover:text-[#4C1D95] p-1 z-10"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'setup' && (
              <div>
                <label htmlFor="auth-confirm" className="block text-xs font-semibold text-[#1E1B4B] mb-1.5">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#4C476B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                  <input
                    id="auth-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="glass-input w-full rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                    placeholder="Re-enter password"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || googleBusy}
              className="glass-btn-primary w-full flex items-center justify-center gap-2 rounded-xl disabled:opacity-60 font-semibold text-sm py-2.5 px-4 cursor-pointer"
            >
              <span>
                {submitting
                  ? mode === 'setup'
                    ? 'Setting up admin...'
                    : 'Signing in...'
                  : mode === 'setup'
                    ? 'Activate Admin Account'
                    : 'Sign In'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="flex-1 h-px bg-[#6D28D9]/12" />
            <span className="text-xs text-[#4C476B]">or</span>
            <div className="flex-1 h-px bg-[#6D28D9]/12" />
          </div>

          <button
            type="button"
            disabled={googleBusy || submitting}
            onClick={handleGoogleSignIn}
            className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-[#FAF8FF]/55 hover:bg-[#FAF8FF]/75 border border-purple-900/10 text-[#1E1B4B] font-semibold text-sm py-2.5 px-4 shadow-[0_2px_10px_rgba(76,29,149,0.05)] cursor-pointer disabled:opacity-60"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
              <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z" />
              <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z" />
              <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
            </svg>
            <span>{googleBusy ? 'Connecting to Google...' : 'Continue with Google'}</span>
          </button>

          {requiresBootstrap && (
            <div className="mt-5 text-center">
              <button
                type="button"
                onClick={() => setMode((m) => (m === 'setup' ? 'login' : 'setup'))}
                className="text-xs font-medium text-[#6D28D9] hover:text-[#4C1D95] cursor-pointer"
              >
                {mode === 'setup' ? 'Already have credentials? Sign in instead' : 'Back to first-run admin setup'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
