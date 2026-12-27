import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Factory,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { UserRole } from '../types';
import { ThemeToggle } from '../theme/ThemeProvider';
import { BrandMark, BRAND_SERIF, brandCase } from './BrandMark';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Entry screen for real Supabase authentication. The Admin / Staff choice is only an entry
// point: authenticateLogin() verifies the actual role from staff_profiles and rejects mismatches.
export const LoginPreviewScreen: React.FC = () => {
  const { authenticateLogin, authError, settings } = useApp();

  const [loginType, setLoginType] = useState<UserRole | null>(null);
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const selectLoginType = (type: UserRole | null) => {
    setLoginType(type);
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setErrorMsg('');
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginType || submitting) return;
    setErrorMsg('');

    if (!email.trim() || !password) {
      setErrorMsg('Please enter both your email and password.');
      return;
    }
    if (!EMAIL_PATTERN.test(email.trim())) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    const result = await authenticateLogin(email, password, loginType);
    setSubmitting(false);

    if (!result.ok) {
      setErrorMsg(result.error || 'Invalid login email or password.');
      setPassword('');
    }
  };

  const bannerMsg = errorMsg || (!loginType ? authError || '' : '');
  const loginLabel =
    loginType === 'admin'
      ? 'Admin'
      : loginType === 'factory_manager'
      ? 'Factory Manager'
      : 'Staff';

  const inputClass =
    'w-full rounded-xl border border-outline bg-surface-container-low pl-10 py-3 text-[14px] text-on-surface placeholder:text-subtle transition-colors hover:border-subtle focus:bg-surface disabled:opacity-60';

  return (
    // Two-column layout driven by plain CSS (see <style> below) so it never depends on Tailwind
    // generating arbitrary grid classes. Both columns always stretch to the same height, so the
    // dark brand panel can never stop short of the bottom of the window.
    <div className="cf-login bg-background" style={{ minHeight: '100dvh' }}>
      <style>{`
        .cf-login { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; min-height: 100vh; }
        @media (min-width: 1024px) {
          .cf-login { grid-template-columns: minmax(0, 46fr) minmax(0, 54fr); grid-template-rows: minmax(0, 1fr); }
        }
      `}</style>
      {/* Brand panel — always deep charcoal so the bronze reads as a signature in both themes.
          Desktop: brand lockup above a centred sofa illustration (no overlap), panel always full
          height. Small screens: slim brand bar. */}
      <aside className="relative isolate overflow-hidden bg-[#16130F] text-[#F1ECE0] flex flex-col px-6 py-5 sm:px-10 sm:py-6 lg:px-12 lg:py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              'radial-gradient(60% 50% at 50% 55%, rgba(212,168,108,0.14), rgba(212,168,108,0) 70%)',
          }}
        />

        <div className="flex flex-1 items-center justify-center">
          <div className="flex w-full flex-col items-center lg:gap-10">
            {/* Brand lockup — logo mark on the left of the shop name */}
            <div className="flex w-full flex-col items-center lg:gap-6">
              <div className="flex w-full items-center gap-3.5 lg:w-auto lg:gap-5">
                <span className="lg:hidden"><BrandMark size="lg" /></span>
                <span className="hidden lg:inline-flex"><BrandMark size="xl" /></span>
                <div className="min-w-0">
                  <p
                    className="text-[17px] font-semibold tracking-tight leading-tight text-[#F6F1E6] lg:text-[29px] lg:font-medium lg:whitespace-nowrap"
                    style={{ fontFamily: BRAND_SERIF }}
                  >
                    {brandCase(settings.companyName)}
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-[#A89F8D] lg:mt-1.5 lg:text-[14px] lg:tracking-[0.04em]">
                    Showroom sales, orders and warranty
                  </p>
                </div>
              </div>
              <div
                aria-hidden="true"
                className="hidden lg:block h-px w-full max-w-[420px]"
                style={{ background: 'linear-gradient(90deg, rgba(201,162,91,0), rgba(201,162,91,0.7), rgba(201,162,91,0))' }}
              />
            </div>

            {/* Sofa illustration — its own block below the text, so nothing sits on top of it */}
            <svg
              aria-hidden="true"
              viewBox="40 52 440 260"
              className="hidden lg:block [@media(max-height:660px)]:!hidden"
              style={{ width: 'min(100%, 460px)', height: 'auto', color: '#D4A86C', opacity: 0.55 }}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M92 150c0-34 20-58 54-58h228c34 0 54 24 54 58v58H92z" />
              <path d="M60 176c0-18 14-30 30-30s30 12 30 30v76c0 8-6 14-14 14H74c-8 0-14-6-14-14z" />
              <path d="M400 176c0-18 14-30 30-30s30 12 30 30v76c0 8-6 14-14 14h-32c-8 0-14-6-14-14z" />
              <path d="M120 208h280c10 0 18 8 18 18v40H102v-40c0-10 8-18 18-18z" />
              <path d="M142 92c0-14 10-24 24-24h188c14 0 24 10 24 24" />
              <path d="M130 266v28M390 266v28" />
              <path d="M260 92v116" strokeDasharray="2 7" />
            </svg>
          </div>
        </div>

        <p className="hidden items-center justify-center gap-2 text-[12px] text-[#7C7466] lg:flex">
          <ShieldCheck className="w-3.5 h-3.5 text-[#D4A86C]/70" />
          Internal portal · Authorised staff only
        </p>
      </aside>

      {/* Sign-in — theme toggle has its own row so it never overlaps the form; the page scrolls
          naturally on short windows */}
      <main className="relative flex flex-col lg:border-l lg:border-outline-variant">
        <div className="flex justify-end px-5 pt-5 sm:px-8 sm:pt-7">
          <ThemeToggle variant="segmented" />
        </div>

        <div className="flex-1 flex items-center justify-center px-6 py-8 sm:px-10">
          <div className="w-full max-w-[420px]">
          <div className="mb-7">
            <h2 className="text-[26px] font-semibold tracking-[-0.025em] text-on-surface">
              {loginType ? `${loginLabel} sign-in` : 'Welcome back'}
            </h2>
            <p className="mt-1.5 text-[14px] text-on-surface-variant">
              {loginType
                ? 'Use the credentials issued to you by Central Admin.'
                : 'Choose how you want to sign in.'}
            </p>
          </div>

          {bannerMsg && (
            <div
              role="alert"
              className="mb-5 rounded-xl bg-error-container border border-error-border px-3.5 py-3 flex items-start gap-2.5 text-[13px] text-on-error-container"
            >
              <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
              <span>{bannerMsg}</span>
            </div>
          )}

          {!loginType ? (
            <div className="space-y-3">
              {[
                { type: 'admin' as const, icon: ShieldCheck, title: 'Admin', desc: 'Central console for all showrooms' },
                { type: 'staff' as const, icon: UserCheck, title: 'Staff', desc: 'Your assigned showroom dashboard (or Demo account)' },
                { type: 'factory_manager' as const, icon: Factory, title: 'Factory Manager', desc: 'Production tracking & SO reference specifications' },
              ].map(({ type, icon: Icon, title, desc }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => selectLoginType(type)}
                  className="group w-full flex items-center gap-4 rounded-2xl border border-outline-variant bg-surface px-4 py-4 text-left shadow-[var(--shadow-sm)] hover:border-primary-border hover:shadow-[var(--shadow-md)] transition-all"
                >
                  <span className="w-11 h-11 rounded-xl bg-primary-container border border-primary-border text-primary flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-semibold text-on-surface">{title} login</span>
                    <span className="block text-[12.5px] text-on-surface-variant mt-0.5">{desc}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-subtle shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </button>
              ))}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => selectLoginType(null)}
                disabled={submitting}
                className="mb-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-on-surface-variant hover:text-primary transition-colors disabled:opacity-60"
              >
                <ArrowLeft className="w-4 h-4" />
                Change sign-in type
              </button>

              <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-[12.5px] font-medium text-on-surface mb-1.5">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@comfortfurniture.com.bd"
                      disabled={submitting}
                      className={`${inputClass} pr-3.5`}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-[12.5px] font-medium text-on-surface mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      disabled={submitting}
                      className={`${inputClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-subtle hover:text-on-surface transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full mt-2 py-3 px-4 rounded-xl bg-primary hover:bg-primary-hover text-on-primary font-semibold text-[14px] shadow-[var(--shadow-md)] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-70"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{submitting ? 'Authenticating...' : `Sign in as ${loginLabel}`}</span>
                </button>

                {loginType === 'staff' && (
                  <div className="rounded-xl border border-primary-border/60 bg-primary-container/30 px-4 py-3 text-[12px] text-on-surface-variant flex items-start gap-2.5">
                    <GraduationCap className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-on-surface">Staff Training / Practice Mode</p>
                      <p className="mt-0.5">
                        Sign in here with your designated demo credentials (e.g.{' '}
                        <span className="font-mono text-on-surface">demo@comfortfurniture.com.bd</span>) to enter the isolated training sandbox without affecting live showroom records.
                      </p>
                    </div>
                  </div>
                )}
              </form>
            </>
          )}

          <div className="mt-6 flex items-start gap-3 rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3.5">
            <KeyRound className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <p className="text-[12.5px] leading-relaxed text-on-surface-variant">
              <span className="font-semibold text-on-surface">Forgot your password?</span> Staff can't
              reset passwords themselves. Ask Central Admin to issue a new temporary credential.
            </p>
          </div>
          </div>
        </div>
      </main>
    </div>
  );
};
