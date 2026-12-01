'use client';
// Account state for /app: Supabase session (emailed link, email + password, or Google when enabled in Supabase), the user's
// profile row and effective plan.
// Guest mode when Supabase isn't configured or nobody is signed in. Paid features are re-checked on the server
// (/api routes and public.effective_plan()); the plan here only drives the UI.
import { disablePush } from '@/lib/push-client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { enabledProviders, supabaseBrowser } from '@/lib/supabase-browser';
import { errorCode, finishEmailLinkOnLoad, iosSignIns, listenForOAuthReturn, reportOAuthError, startOAuth } from '@/lib/oauth';
import { justCreatedBySocial, markKept, wasKept } from '@/lib/new-account';
import { isAndroidApp, isIosApp } from '@/lib/native';
import { clearPendingUpgrade, peekPendingUpgrade } from '@/lib/pending-upgrade';
import { effectivePlan, type Billing, type Plan } from '@/lib/entitlements';
import { useT } from '@/i18n/I18nProvider';
import { Sheet } from './Sheet';
import styles from './account.module.css';

export interface Profile {
  display_name: string | null; locale: string; theme: 'system' | 'light' | 'dark'; plan: Plan;
  billing_interval: Billing | null; subscription_status: string | null; trial_ends_at: string | null; current_period_end: string | null;
  cancel_at_period_end: boolean; stripe_customer_id: string | null; stripe_subscription_id: string | null;
  play_purchase_token: string | null; billing_source: 'stripe' | 'play' | 'app_store' | null;
  /** sisma+ for life, set by an administrator (billing never changes it). */
  complimentary?: boolean;
  /** Tsunami alerts switch in Me (missing before the migration: treated as on). */
  tsunami_push?: boolean;
}
interface AccountCtx {
  configured: boolean; ready: boolean; user: User | null; profile: Profile | null; plan: Plan;
  /** Updates the user's own preference columns (display_name, locale, theme are the only ones RLS allows). */
  savePrefs: (p: Partial<Pick<Profile, 'display_name' | 'locale' | 'theme' | 'tsunami_push'>>) => Promise<boolean>;
  accessToken: () => Promise<string | null>;
  /** Reads the profile again (after a purchase: the plan is written by the server). */
  refreshProfile: () => Promise<Profile | null>;
  signOut: () => Promise<void>;
  /** Opens sign-in; `onCancel` runs if the user closes it without signing in. Only a sign-in started from the upgrade
   *  sheet (`upgrade: true`) carries on to checkout: any other sign-in drops a plan left from an earlier attempt. */
  openSignIn: (opts?: { onCancel?: () => void; upgrade?: boolean }) => void;
  /** Set or change the account password (also opened by the password-reset email link). */
  openPassword: () => void;
}
const Ctx = createContext<AccountCtx | null>(null);
const PROFILE_COLS = 'display_name, locale, theme, plan, billing_interval, subscription_status, trial_ends_at, current_period_end, cancel_at_period_end, stripe_customer_id, stripe_subscription_id, play_purchase_token, billing_source, tsunami_push, complimentary';

export function AccountProvider({ children }: { children: ReactNode }) {
  const sb = supabaseBrowser();
  const { locale } = useT();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState(!sb);
  const [signIn, setSignIn] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  /** Called when the sign-in sheet is closed without signing in (e.g. drop a pending upgrade). */
  const cancelRef = useRef<(() => void) | null>(null);
  const localeSynced = useRef('');

  useEffect(() => {
    if (!sb) return;
    let alive = true;
    const load = async (u: User | null) => {
      if (!alive) return;
      setUser(u);
      if (!u) { setProfile(null); setReady(true); return; }
      const { data } = await sb.from('profiles').select(PROFILE_COLS).eq('id', u.id).maybeSingle();
      let prof = (data as Profile | null) ?? null;
      // First Google sign-in: start with the name from the Google profile (editable in Me → Account).
      const given = String(u.user_metadata?.full_name || u.user_metadata?.name || '').trim().replace(/\s+/g, ' ').slice(0, 50).trim();
      if (prof && !prof.display_name && given && u.app_metadata?.provider !== 'email') {
        const { error } = await sb.from('profiles').update({ display_name: given }).eq('id', u.id);
        if (!error) prof = { ...prof, display_name: given };
      }
      if (alive) { setProfile(prof); setReady(true); }
    };
    sb.auth.getSession().then(({ data }) => load(data.session?.user ?? null));
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      void load(session?.user ?? null);
      // Arrived from the "Reset your password" email: ask for the new password straight away.
      if (event === 'PASSWORD_RECOVERY') setPwOpen(true);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [sb]);

  // Google or Apple sign-in that just created an account: ask whether to keep it (lib/new-account.ts).
  const [newAcct, setNewAcct] = useState<User | null>(null);
  useEffect(() => {
    const ask = !!user && justCreatedBySocial(user, Date.now()) && !wasKept(user.id);
    void Promise.resolve().then(() => setNewAcct(ask ? user : null));
  }, [user]);

  // Android app: finish a Google sign-in that returned from the phone's browser, or the confirmation email's link.
  useEffect(() => listenForOAuthReturn(sb), [sb]);
  // The confirmation email's link opened this page (?token_hash=…): sign in with it.
  useEffect(() => finishEmailLinkOnLoad(sb), [sb]);

  // Signed in elsewhere (e.g. the confirmation link opened in another tab): the sign-in sheet left open here, waiting
  // on the email, has nothing left to do.
  useEffect(() => { if (user) { cancelRef.current = null; void Promise.resolve().then(() => setSignIn(false)); } }, [user]);

  // Keep the language used for auth emails ({{ .Data.locale }}) and the profile in step with the app language.
  useEffect(() => {
    if (!sb || !user) return;
    // Once per account + language: updateUser fires USER_UPDATED, which reloads `user` and re-runs this effect.
    const key = `${user.id}:${locale}`;
    if (user.user_metadata?.locale !== locale && localeSynced.current !== key) { localeSynced.current = key; void sb.auth.updateUser({ data: { locale } }); }
    if (profile && profile.locale !== locale) {
      void sb.from('profiles').update({ locale }).eq('id', user.id).then(({ error }) => { if (!error) setProfile(p => (p ? { ...p, locale } : p)); });
    }
  }, [sb, user, profile, locale]);

  const savePrefs = useCallback<AccountCtx['savePrefs']>(async prefs => {
    if (!sb || !user) return false;
    const { error } = await sb.from('profiles').update(prefs).eq('id', user.id);
    if (!error) setProfile(p => (p ? { ...p, ...prefs } : p));
    return !error;
  }, [sb, user]);

  const refreshProfile = useCallback(async () => {
    if (!sb || !user) return null;
    const { data } = await sb.from('profiles').select(PROFILE_COLS).eq('id', user.id).maybeSingle();
    const prof = (data as Profile | null) ?? null;
    if (prof) setProfile(prof);
    return prof;
  }, [sb, user]);

  const value = useMemo<AccountCtx>(() => ({
    configured: !!sb, ready, user, profile,
    plan: effectivePlan(profile ? { plan: profile.plan, subscription_status: profile.subscription_status, trial_ends_at: profile.trial_ends_at, complimentary: profile.complimentary } : null),
    savePrefs, refreshProfile,
    accessToken: async () => (sb ? (await sb.auth.getSession()).data.session?.access_token ?? null : null),
    // Remove this device from the account's alert devices first (needs the session), then sign out.
    signOut: async () => { await disablePush(sb ? (await sb.auth.getSession()).data.session?.access_token ?? null : null); await sb?.auth.signOut(); },
    openSignIn: opts => { if (!opts?.upgrade) clearPendingUpgrade(); cancelRef.current = opts?.onCancel ?? null; setSignIn(true); },
    openPassword: () => setPwOpen(true),
  }), [sb, ready, user, profile, savePrefs, refreshProfile]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <SignInSheet open={signIn} onClose={() => setSignIn(false)} onCancel={() => { cancelRef.current?.(); cancelRef.current = null; }} />
      {pwOpen && <PasswordSheet onClose={() => setPwOpen(false)} />}
      {newAcct && (
        <NewAccountSheet user={newAcct} onClose={() => setNewAcct(null)}
          onKeep={() => { markKept(newAcct.id); setNewAcct(null); }}
          onDiscarded={() => { setNewAcct(null); clearPendingUpgrade(); setSignIn(true); }} />
      )}
    </Ctx.Provider>
  );
}

export const useAccount = () => { const v = useContext(Ctx); if (!v) throw new Error('useAccount outside AccountProvider'); return v; };

type Mode = 'password' | 'signup';
type Status = 'idle' | 'busy' | 'signup_sent' | 'reset_sent' | 'oauth';

/** `reasons`: Supabase's weak-password reasons; 'pwned' means the password appears in known data breaches
 *  (leaked password protection, HaveIBeenPwned), whatever its length. */
const authError = (code: string | undefined, a: Record<string, string>, reasons?: string[]) =>
  code === 'invalid_credentials' ? a.err_credentials
    : code === 'email_not_confirmed' ? a.err_unconfirmed
      : code === 'weak_password' ? (reasons?.includes('pwned') ? a.err_pwned : a.err_weak)
        : code === 'user_already_exists' || code === 'email_exists' ? a.err_exists
          : code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' ? a.rate_limited
            : a.error;

/** Sign in: Google (when enabled) or email + password; new users create an account (email + password); password reset.
 *  In the Android app: Google only. */
function SignInSheet({ open, onClose, onCancel }: { open: boolean; onClose: () => void; onCancel: () => void }) {
  const { t, m, locale } = useT();
  const a = m.acct as unknown as Record<string, string>;
  const sb = supabaseBrowser();
  const [mode, setMode] = useState<Mode>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [err, setErr] = useState<string | null>(null);
  // null until the enabled providers are known. The Android app assumes Google from the start, so the email form
  // never flashes before the Google-first sheet; it shows straight away only if Supabase reports Google switched off.
  const [providers, setProviders] = useState<string[] | null>(null);
  useEffect(() => { if (open) void enabledProviders().then(setProviders); }, [open]);
  const androidGoogle = isAndroidApp() && (providers === null || providers.includes('google'));
  // Android app: Google first, with email and password one tap away ("Use email instead"), for accounts made with an
  // email on the web and for people who'd rather not use their Google account.
  const [emailOpen, setEmailOpen] = useState(false);
  const googleOnly = androidGoogle && !emailOpen;
  const emailRef = useRef<HTMLInputElement>(null);
  const openEmail = () => { setEmailOpen(true); setErr(null); requestAnimationFrame(() => emailRef.current?.focus()); };
  // iOS app: Sign in with Apple, Google once its iOS client exists (lib/oauth.ts iosSignIns), and email and password.
  // The browser sign-in can't hand its result back to the iOS app, so Google is shown there only natively.
  const ios = isIosApp() ? iosSignIns() : [];
  const showApple = ios.includes('apple') && (providers === null || providers.includes('apple'));
  const showGoogle = isIosApp() ? ios.includes('google') && !!providers?.includes('google') : androidGoogle || !!providers?.includes('google');
  // Closed from outside while waiting on an email (signed in from another tab): start afresh next time, as close() does.
  useEffect(() => { if (!open && (status === 'signup_sent' || status === 'reset_sent')) void Promise.resolve().then(() => { setStatus('idle'); setPassword(''); }); }, [open, status]);
  // Read on click (`location` doesn't exist while prerendering). A plan chosen before signing up travels in the
  // link, so checkout continues even when the confirmation email is opened in another browser.
  const redirect = () => { const up = peekPendingUpgrade(); return `${location.origin}/app/me${up ? `?upgrade=${up}` : ''}`; };
  const reset = (to: Mode = mode) => { setMode(to); setStatus('idle'); setErr(null); };
  // Closed by the user. Waiting on an email (account confirmation, password reset) or Google still counts as signing in.
  const close = () => {
    if (status === 'idle') onCancel();
    onClose(); if (status !== 'busy') { setStatus('idle'); setErr(null); setPassword(''); }
  };

  const run = async (fn: () => Promise<{ error: { code?: string; reasons?: string[] } | null }>, ok: Status | 'close') => {
    if (!sb) return;
    setStatus('busy'); setErr(null);
    const { error } = await fn();
    if (error) { setStatus('idle'); setErr(authError(error.code, a, (error as { reasons?: string[] }).reasons)); return; }
    if (ok === 'close') { setPassword(''); setStatus('idle'); onClose(); } else setStatus(ok);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sb) return;
    const mail = email.trim();
    if (mode === 'password') void run(() => sb.auth.signInWithPassword({ email: mail, password }), 'close');
    else void run(async () => {
      // `upgrade` puts a plan chosen before signing up into the confirmation link (supabase/templates, ?upgrade=), so
      // checkout continues even when the link is opened on another device.
      const up = peekPendingUpgrade();
      const r = await sb.auth.signUp({ email: mail, password, options: { emailRedirectTo: redirect(), data: { locale, ...(up ? { upgrade: up } : {}) } } });
      if (!r.error && r.data.session) { setPassword(''); onClose(); return { error: null }; } // email confirmation is off
      return r;
    }, 'signup_sent');
  };
  const forgot = () => {
    if (!sb) return;
    if (!email.trim()) { setErr(a.enter_email); return; }
    void run(() => sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirect() }), 'reset_sent');
  };
  const social = async (provider: 'google' | 'apple') => {
    if (!sb) return;
    setStatus('oauth'); setErr(null);
    try {
      const r = await startOAuth(sb, provider);
      if (r === 'cancelled') setStatus('idle');
      else if (r === 'signed_in') { setStatus('idle'); onClose(); }
    } catch (e) {
      reportOAuthError(e);
      const code = errorCode(e);
      setStatus('idle'); setErr(code ? `${a.oauth_error} (${code})` : a.oauth_error);
    }
  };

  const sentBody = status === 'signup_sent' ? a.signup_sent_p : a.reset_sent_p;
  return (
    <Sheet open={open} onClose={close} title={mode === 'signup' ? a.create_account : t('sign_in')}>
      <div className={styles.signIn}>
        {!sb ? <p className={styles.note}>{a.unavailable}</p>
          : status === 'signup_sent' || status === 'reset_sent' ? (
            <>
              <span className={`ms ${styles.bigIcon}`} aria-hidden="true">mark_email_read</span>
              <h3 className={styles.h}>{a.sent_h}</h3>
              <p className={styles.p}>{sentBody.replace('{email}', email.trim())}</p>
              <p className={styles.hint}>{a.check_spam}</p>
              <button type="button" className={styles.linkBtn} onClick={() => reset('password')}>{a.back_to_sign_in}</button>
            </>
          ) : (
            <form onSubmit={submit} className={styles.form}>
              {/* Google first, also when creating an account (it creates one on first use); email and password below.
                  In the Android app, Google with a "Use email instead" link that opens the email form (when Google is
                  switched on in Supabase; otherwise email and password straight away). */}
              {showApple && (
                <button type="button" className={styles.apple} onClick={() => void social('apple')} disabled={status === 'oauth'}>
                  <AppleMark />{a.continue_apple}
                </button>
              )}
              {!showGoogle && showApple && <div className={styles.or} aria-hidden="true"><span>{a.or_email}</span></div>}
              {showGoogle && (
                <>
                  <button type="button" className={styles.google} onClick={() => void social('google')} disabled={status === 'oauth'}>
                    <GoogleMark />{a.continue_google}
                  </button>
                  {googleOnly ? (<>
                    {err && <p className={styles.err} role="alert">{err}</p>}
                    <button type="button" className={`${styles.linkBtn} ${styles.useEmail}`} onClick={openEmail}>{a.use_email}</button>
                  </>) : <div className={styles.or} aria-hidden="true"><span>{a.or_email}</span></div>}
                </>
              )}
              {!googleOnly && <>
              <p className={styles.p}>{mode === 'password' ? a.password_p : a.signup_p}</p>
              <label className={styles.label} htmlFor="sisma-email">{a.email}</label>
              <input ref={emailRef} id="sisma-email" className={styles.input} type="email" inputMode="email" autoComplete="email" required
                placeholder={a.email_ph} value={email} onChange={e => setEmail(e.target.value)} />
              <label className={styles.label} htmlFor="sisma-password">{a.password}</label>
              <div className={styles.pwWrap}>
                <input id="sisma-password" className={styles.input} type={show ? 'text' : 'password'} required minLength={mode === 'signup' ? 8 : undefined}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} />
                <button type="button" className={styles.eye} onClick={() => setShow(v => !v)} aria-label={a.show_password} aria-pressed={show}>
                  <span className="ms" aria-hidden="true">{show ? 'visibility_off' : 'visibility'}</span>
                </button>
              </div>
              {mode === 'signup' && <p className={styles.hint}>{a.password_rules}</p>}
              {err && <p className={styles.err} role="alert">{err}</p>}
              <button type="submit" className={styles.primary} disabled={status === 'busy'}>
                {mode === 'password' ? t('sign_in') : a.create_account}
              </button>
              {mode === 'password' && (
                <div className={styles.links}>
                  <button type="button" className={styles.linkBtn} onClick={forgot}>{a.forgot}</button>
                  <button type="button" className={styles.linkBtn} onClick={() => reset('signup')}>{a.no_account}</button>
                </div>
              )}
              {mode === 'signup' && <button type="button" className={styles.linkBtn} onClick={() => reset('password')}>{a.have_account}</button>}
              </>}
            </form>
          )}
      </div>
    </Sheet>
  );
}

/** Asked right after Google or Apple sign-in created an account: keep it, or remove it and sign in with another account.
 *  Closing it keeps the account for now; it is asked again on the next load while the account is still new. */
function NewAccountSheet({ user, onClose, onKeep, onDiscarded }: { user: User; onClose: () => void; onKeep: () => void; onDiscarded: () => void }) {
  const { m } = useT();
  const a = m.acct as unknown as Record<string, string>;
  const sb = supabaseBrowser();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const other = async () => {
    if (!sb) return;
    setBusy(true); setErr(null);
    const token = (await sb.auth.getSession()).data.session?.access_token;
    const r = token ? await fetch('/api/account/discard-new', { method: 'POST', headers: { authorization: `Bearer ${token}` } }).catch(() => null) : null;
    if (!r?.ok) { setBusy(false); setErr(a.new_err); return; }
    await sb.auth.signOut({ scope: 'local' }); // the account is gone; just forget the session here
    onDiscarded();
  };
  return (
    <Sheet open onClose={onClose} title={a.new_h}>
      <div className={styles.signIn}>
        <span className={`ms ${styles.bigIcon}`} aria-hidden="true">person_add</span>
        <p className={styles.p}>{a.new_p.replace('{email}', user.email ?? '')}</p>
        {err && <p className={styles.err} role="alert">{err}</p>}
        <button type="button" className={styles.primary} onClick={onKeep} disabled={busy}>{a.new_keep}</button>
        <button type="button" className={styles.secondary} onClick={other} disabled={busy}>{a.new_other}</button>
      </div>
    </Sheet>
  );
}

/** Set or change the password of the signed-in account (also after following a password-reset link). */
function PasswordSheet({ onClose }: { onClose: () => void }) {
  const { m } = useT();
  const a = m.acct as unknown as Record<string, string>;
  const sb = supabaseBrowser();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sb) return;
    if (pw !== pw2) { setErr(a.password_mismatch); return; }
    setStatus('busy'); setErr(null);
    const { error } = await sb.auth.updateUser({ password: pw });
    if (!error) { setStatus('done'); return; }
    setStatus('idle');
    setErr(error.code === 'reauthentication_needed' ? a.err_reauth : error.code === 'same_password' ? a.err_same : authError(error.code, a, (error as { reasons?: string[] }).reasons));
  };
  return (
    <Sheet open onClose={onClose} title={a.change_password}>
      <div className={styles.signIn}>
        {status === 'done' ? (
          <>
            <span className={`ms ${styles.bigIcon}`} aria-hidden="true">check_circle</span>
            <h3 className={styles.h}>{a.password_saved}</h3>
            <button type="button" className={styles.primary} onClick={onClose}>{a.done_btn}</button>
          </>
        ) : (
          <form className={styles.form} onSubmit={save}>
            <label className={styles.label} htmlFor="pw-new">{a.new_password}</label>
            <div className={styles.pwWrap}>
              <input id="pw-new" className={styles.input} type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8} value={pw} onChange={e => setPw(e.target.value)} />
              <button type="button" className={styles.eye} onClick={() => setShow(v => !v)} aria-label={a.show_password} aria-pressed={show}>
                <span className="ms" aria-hidden="true">{show ? 'visibility_off' : 'visibility'}</span>
              </button>
            </div>
            <label className={styles.label} htmlFor="pw-confirm">{a.confirm_password}</label>
            <input id="pw-confirm" className={styles.input} type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8} value={pw2} onChange={e => setPw2(e.target.value)} />
            <p className={styles.hint}>{a.password_rules}</p>
            {err && <p className={styles.err} role="alert">{err}</p>}
            <button type="submit" className={styles.primary} disabled={status === 'busy'}>{a.save}</button>
          </form>
        )}
      </div>
    </Sheet>
  );
}

/** Google's "G" mark, in Google's brand colours (required as-is by Google's sign-in branding guidelines). */
/** Apple logo for the Sign in with Apple button (Apple's guidelines: logo and title, black or white button). */
function AppleMark() {
  return (
    <svg width="17" height="20" viewBox="0 0 384 512" aria-hidden="true" style={{ flex: 'none', marginTop: -2 }} fill="currentColor">
      {/* Font Awesome Free "apple" icon, CC BY 4.0 (fontawesome.com/license/free) */}
      <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" style={{ flex: 'none' }}>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
