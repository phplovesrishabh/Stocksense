import TeamChoice from './TeamChoice';
import TeamEnrollment from './TeamEnrollment';
import useAuthStore from '../../store/authStore';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';
import { Eye, EyeOff, Package, Loader2 } from 'lucide-react';

const minPasswordLength = 6;

export default function SignupPage() {
  const user = useAuthStore(state => state.user);
  const [choice,setChoice] = useState({ role:'manager', manager:'', code:'' });

  const [step, setStep]       = useState(1); // 1 = form, 2 = OTP verification
  const [form, setForm]       = useState({ full_name: '', email: '', password: '', confirm: '' });
  const [otp,  setOtp]        = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [passwordEdited, setPasswordEdited] = useState(false);
  const passwordTooShort = form.password.length < minPasswordLength;
  const showPasswordError = passwordEdited && passwordTooShort;

  const finishSignup = async session => {
    const { error } = await supabase.rpc('begin_membership', {
      choice: choice.role, manager_id: choice.manager || null, join_code: choice.code
    });
    if (error) toast.error(error.message);
    if (session) await useAuthStore.getState()._resolveSession(session, new AbortController().signal);
    setStep(3);
  };

  const handleChange = (e) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  /* ─── Step 1: Sign up ──────────────────────────────────── */
  const handleSignup = async (e) => {
    e.preventDefault();

    if (choice.role === 'staff' && (!choice.manager || !/^\d{4}$/.test(choice.code))) {
      toast.error('Choose your manager and enter a four-digit team code.'); return;
    }
    if (!form.full_name.trim()) { toast.error('Please enter your full name.'); return; }
    if (!form.email.trim())     { toast.error('Please enter your email.');     return; }
    if (passwordTooShort) { setPasswordEdited(true); return; }
    if (form.password !== form.confirm) { toast.error('Passwords do not match.'); return; }

    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email:    form.email.trim(),
      password: form.password,
      options: {
        data: {
          full_name: form.full_name.trim(),
        },
        emailRedirectTo: undefined, // Use OTP flow, not magic link
      },
    });
    setLoading(false);

    if (error) {
      toast.error(error.message || 'Signup failed. Please try again.');
    } else if (data?.session) {
      toast.success('Account created successfully! 🎉');
      await finishSignup(data.session);
    } else {
      toast.success('Check your email for the verification code!');
      setStep(2);
    }
  };

  /* ─── Step 2: Verify OTP ───────────────────────────────── */
  const handleVerify = async (e) => {
    e.preventDefault();
    if (otp.length < 6) { toast.error('Please enter the 6-digit code.'); return; }

    setLoading(true);
    const { data, error } = await supabase.auth.verifyOtp({
      email: form.email.trim(),
      token: otp.trim(),
      type:  'signup',
    });
    setLoading(false);

    if (error) {
      toast.error(error.message || 'Invalid or expired code. Try again.');
    } else {
      toast.success('Account verified! Welcome to StockSense 🎉');
      await finishSignup(data.session);
    }
  };

  /* ─── Resend OTP ───────────────────────────────────────── */
  const handleResend = async () => {
    setLoading(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email: form.email.trim() });
    setLoading(false);
    if (error) { toast.error(error.message); } else { toast.success('New code sent!'); }
  };

  if (user || step === 3) return <TeamEnrollment initial={choice} />;
  return (
    <div className="min-h-screen flex items-center justify-center board-auth px-4 py-12">
      {/* Background blobs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-white/[0.025] rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-white/5 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-md">
        <div className="glass-card border border-white/10 rounded-2xl p-8 shadow-2xl">
          {/* Logo */}
          <div className="flex flex-col items-center mb-8">
            <div className="w-12 h-12 rounded-xl board-tile flex items-center justify-center mb-3 shadow-lg shadow-black/30">
              <Package className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              {step === 1 ? 'Create your account' : 'Verify your email'}
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              {step === 1 ? 'Join StockSense and start managing inventory' : `We sent a 6-digit code to ${form.email}`}
            </p>
          </div>

          {/* ── Step 1: Registration form ── */}
          {step === 1 && (
            <form onSubmit={handleSignup} className="space-y-4" noValidate>
              <TeamChoice choice={choice} onChange={setChoice} />
              {/* Full name */}
              <div className="space-y-1.5">
                <label htmlFor="signup-name" className="block text-sm font-medium text-slate-300">Full name</label>
                <input
                  id="signup-name"
                  name="full_name"
                  type="text"
                  autoComplete="name"
                  required
                  value={form.full_name}
                  onChange={handleChange}
                  placeholder="Alex Johnson"
                  className="w-full rounded-lg bg-bg-base border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500
                             focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent transition"
                />
              </div>

              {/* Email */}
              <div className="space-y-1.5">
                <label htmlFor="signup-email" className="block text-sm font-medium text-slate-300">Email address</label>
                <input
                  id="signup-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={form.email}
                  onChange={handleChange}
                  placeholder="you@company.com"
                  className="w-full rounded-lg bg-bg-base border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500
                             focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent transition"
                />
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <label htmlFor="signup-password" className="block text-sm font-medium text-slate-300">Password</label>
                <div className="relative">
                  <input
                    id="signup-password"
                    name="password"
                    type={showPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={form.password}
                    onChange={e => { setPasswordEdited(true); handleChange(e); }}
                    minLength={minPasswordLength}
                    aria-invalid={showPasswordError}
                    aria-describedby={showPasswordError ? 'signup-password-error' : undefined}
                    placeholder={`Min. ${minPasswordLength} characters`}
                    className="w-full rounded-lg bg-bg-base border border-white/10 px-4 py-2.5 pr-11 text-sm text-white placeholder:text-neutral-500
                               focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent transition"
                  />
                  <button
                    type="button"
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition"
                  >
                    {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {showPasswordError && <p id="signup-password-error" role="alert" className="text-sm text-rose-400">
                Password must be at least {minPasswordLength} characters.
              </p>}

              {/* Confirm password */}
              <div className="space-y-1.5">
                <label htmlFor="signup-confirm" className="block text-sm font-medium text-slate-300">Confirm password</label>
                <input
                  id="signup-confirm"
                  name="confirm"
                  type={showPwd ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={form.confirm}
                  onChange={handleChange}
                  className="w-full rounded-lg bg-bg-base border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500
                             focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent transition"
                />
              </div>

              {/* Submit */}
              <button
                id="signup-submit"
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-lg
                           board-primary

                           disabled:opacity-60 disabled:cursor-not-allowed
                           px-4 py-2.5 text-sm font-semibold text-white shadow-lg 
                           transition-all duration-200 active:scale-[0.98]"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {loading ? 'Creating account…' : 'Create account'}
              </button>
            </form>
          )}

          {/* ── Step 2: OTP Verification ── */}
          {step === 2 && (
            <form onSubmit={handleVerify} className="space-y-5" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="otp-input" className="block text-sm font-medium text-slate-300">
                  Verification code
                </label>
                <input
                  id="otp-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full rounded-lg bg-bg-base border border-white/10 px-4 py-3 text-center text-2xl font-mono tracking-[0.5em] text-white placeholder-slate-700
                             focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent transition"
                />
                <p className="text-xs text-slate-500">
                  Code expires in 10 minutes. Check your spam folder if needed.
                </p>
              </div>

              <button
                id="otp-verify"
                type="submit"
                disabled={loading || otp.length < 6}
                className="w-full flex items-center justify-center gap-2 rounded-lg
                           board-primary

                           disabled:opacity-40 disabled:cursor-not-allowed
                           px-4 py-2.5 text-sm font-semibold text-white shadow-lg 
                           transition-all duration-200 active:scale-[0.98]"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {loading ? 'Verifying…' : 'Verify & continue'}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={loading}
                  className="text-sm text-brand-primary hover:text-brand-primary transition disabled:opacity-50"
                >
                  Didn't receive it? Resend code
                </button>
              </div>
            </form>
          )}

          {/* Footer */}
          <p className="mt-6 text-center text-sm text-slate-500">
            Already have an account?{' '}
            <Link to="/login" className="text-brand-primary hover:text-brand-primary font-medium transition">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
