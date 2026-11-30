'use client';
// Social sign-in (Google) through Supabase Auth.
// - Web: a normal redirect to Google and back to /app/me; supabase-js reads the session from the returned URL.
// - Android app with the social-login plugin (@capgo/capacitor-social-login, app 1.1+): Google's own account picker
//   (Credential Manager) inside the app, no browser. It returns a Google ID token for the Web client (its audience is
//   the Client ID set in Supabase → Google), which supabase-js exchanges for a session with signInWithIdToken. A nonce
//   protects against token replay: Google gets its SHA-256, Supabase the raw value and checks they match.
//   Google Cloud also needs an Android OAuth client for io.sisma.app with the SHA-1 of the key that signed the app.
//   If the picker fails (anything but a cancel), sign-in falls back to the browser flow below, and for the next 24
//   hours sign-ins on that phone go to the browser directly.
// - iOS app: native Sign in with Apple and (once its iOS client exists) Google, both as ID tokens with a nonce
//   (iosSignIn); email and password as on the web. The browser sign-in can't hand its result back to the iOS app.
// - Android app (Capacitor): Google refuses sign-in inside an embedded WebView, so the Google page opens in the
//   phone's browser (Custom Tab). When Supabase redirects back to https://sisma.io/app/me, Android hands that link to
//   the app (App Links: AndroidManifest intent filter + /.well-known/assetlinks.json) and we load it in the WebView,
//   where supabase-js picks up the session. Until App Links are verified, the browser simply stays signed in on the web.
import type { Provider, SupabaseClient } from '@supabase/supabase-js';
import { isAndroidApp, isIosApp } from './native';

interface CapPlugins {
  Browser?: { open: (o: { url: string; presentationStyle?: string }) => Promise<void>; close: () => Promise<void> };
  SocialLogin?: {
    initialize: (o: { google?: { webClientId?: string; iOSClientId?: string }; apple?: { useProperTokenExchange?: boolean } }) => Promise<void>;
    login: (o: { provider: 'google' | 'apple'; options: { nonce?: string } }) => Promise<{
      result: { idToken?: string | null; authorizationCode?: string; profile?: { givenName?: string | null; familyName?: string | null } };
    }>;
  };
  App?: { addListener: (e: 'appUrlOpen', cb: (d: { url: string }) => void) => Promise<{ remove: () => void }> | { remove: () => void } };
}
function capacitor(): CapPlugins | null {
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: CapPlugins } }).Capacitor;
  return cap?.isNativePlatform?.() ? cap.Plugins ?? {} : null;
}

export const OAUTH_RETURN_PATH = '/app/me';

/** True in the Android app (any native build): sign-in there is Google only (components/Account.tsx). */
export const isNativeApp = () => typeof window !== 'undefined' && capacitor() !== null;

/**
 * Sends a Google sign-in error from the app (the plugin's code and message only: no account details) to the server
 * log, so failures on phones can be diagnosed (POST /api/auth/client-error).
 */
export function reportOAuthError(e: unknown) {
  const err = e as { code?: unknown; message?: unknown };
  const body = JSON.stringify({ code: String(err?.code ?? ''), message: String(err?.message ?? e ?? ''), native: isNativeApp() });
  void fetch('/api/auth/client-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => {});
}
/**
 * A short code to show with the error, or '': the plugin's code, else the number Google puts in brackets at the start
 * of its message ("Google Sign-In failed: [16] Account reauth failed…" → "16").
 */
export function errorCode(e: unknown): string {
  const err = e as { code?: unknown; message?: unknown };
  const code = String(err?.code ?? '').trim();
  if (code) return code.slice(0, 40);
  return /\[(\d{1,5})\]/.exec(String(err?.message ?? ''))?.[1] ?? '';
}

/** The Google OAuth client of type "iOS" for io.sisma.app (project io-sisma-app), or '' until it exists: Google
 *  sign-in in the iOS app stays off without it (the app's Info.plist must also list its reversed ID as a URL scheme,
 *  or Google's SDK stops the app; docs/ios-setup.md, step 2). Not secret. */
export const GOOGLE_IOS_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID || '';

/** iOS app: the native sign-ins available, in the order shown (Apple first). Email and password are offered too. */
export function iosSignIns(): ('apple' | 'google')[] {
  if (typeof window === 'undefined' || !isIosApp() || !capacitor()?.SocialLogin) return [];
  return GOOGLE_IOS_CLIENT_ID ? ['apple', 'google'] : ['apple'];
}

/**
 * Android app: use Google's in-app account picker (Credential Manager) only when NEXT_PUBLIC_ANDROID_NATIVE_GOOGLE is
 * "1". Off by default: the picker fails with "[16] Account reauth failed" on the Play Store build (most likely the
 * Android OAuth client's SHA-1 doesn't match the Play app-signing key), so Android signs in through Google's page in
 * the browser (Custom Tab), which works and returns to the app. Turn it on after fixing the SHA-1 (docs/android-setup.md).
 */
export const androidNativeGoogle = () => process.env.NEXT_PUBLIC_ANDROID_NATIVE_GOOGLE === '1';

/** The Google OAuth client of type "Web application" (project io-sisma-app). Not secret. */
export const GOOGLE_WEB_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID
  || '512767380789-psjt0a0ek4i4jp2btqkjqlas6vb3pgq8.apps.googleusercontent.com';

/** 'signed_in': done here (Android account picker); 'redirected': handed to Google, finishes on return; 'cancelled'. */
export type OAuthStart = 'signed_in' | 'redirected' | 'cancelled';

/** After the account picker fails once on this phone, later sign-ins go straight to the browser, so the user doesn't
 *  go through the failing picker (which the plugin also retries once) before every working sign-in. */
const PICKER_FAILED_KEY = 'sisma.googlePickerFailed';
/** How long the browser is used instead of the picker after it failed; then the picker is tried again, so a fix (for
 *  example to the app's Google Cloud setup) takes effect within a day without clearing the app's storage. */
export const PICKER_SKIP_MS = 24 * 3600_000;
/** Whether a stored failure time still means "skip the picker" (pure; tested). Older builds stored '1', no time: expired. */
export function pickerSkipActive(stored: string | null, now: number): boolean {
  const at = Number(stored);
  return !!stored && stored !== '1' && Number.isFinite(at) && at <= now && now - at < PICKER_SKIP_MS;
}
function pickerFailed(): boolean {
  try { return pickerSkipActive(localStorage.getItem(PICKER_FAILED_KEY), Date.now()); } catch { return false; }
}
function markPickerFailed() {
  try { localStorage.setItem(PICKER_FAILED_KEY, String(Date.now())); } catch { /* storage unavailable: the picker is tried again */ }
}

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
let socialReady: Promise<void> | null = null;
let iosReady: Promise<void> | null = null;

/** A nonce pair: Google or Apple gets the SHA-256 (it goes into the ID token), Supabase the raw value to check it. */
async function nonces() {
  const raw = hex(crypto.getRandomValues(new Uint8Array(32)));
  return { raw, hashed: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))) };
}

/**
 * iOS app: Sign in with Apple (AuthenticationServices) or Google (Google's iOS SDK), then signInWithIdToken. Apple
 * shares the person's name only the first time they sign in to the app, so it is saved as the account's name then
 * (Account.tsx copies full_name to the profile's display name).
 */
async function iosSignIn(sb: SupabaseClient, social: NonNullable<CapPlugins['SocialLogin']>, provider: 'apple' | 'google'): Promise<OAuthStart> {
  // useProperTokenExchange: Apple's one-time authorization code comes back as authorizationCode (the plugin sends it
  // nowhere itself, as no redirect URL is set); the server keeps the refresh token it yields to revoke on deletion.
  iosReady ??= social.initialize({ apple: { useProperTokenExchange: true }, ...(GOOGLE_IOS_CLIENT_ID ? { google: { iOSClientId: GOOGLE_IOS_CLIENT_ID } } : {}) })
    .catch(e => { iosReady = null; throw e; });
  await iosReady;
  const { raw, hashed } = await nonces();
  let result: { idToken?: string | null; authorizationCode?: string; profile?: { givenName?: string | null; familyName?: string | null } };
  try {
    ({ result } = await social.login({ provider, options: { nonce: hashed } }));
  } catch (e) {
    if ((e as { code?: string })?.code === 'USER_CANCELLED') return 'cancelled';
    throw e;
  }
  if (!result.idToken) throw new Error('no_id_token');
  const { data, error } = await sb.auth.signInWithIdToken({ provider, token: result.idToken, nonce: raw });
  if (error) throw error;
  // Sign in with Apple: hand the authorization code to the server (lib/apple-signin.ts), so deleting the account can
  // revoke Apple's tokens. Best effort: sign-in doesn't depend on it.
  if (provider === 'apple' && result.authorizationCode && data?.session) {
    await fetch('/api/auth/apple-token', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ code: result.authorizationCode }),
    }).catch(() => {});
  }
  const name = [result.profile?.givenName, result.profile?.familyName].filter(Boolean).join(' ').trim();
  if (provider === 'apple' && name) await sb.auth.updateUser({ data: { full_name: name } }).catch(() => {});
  return 'signed_in';
}

/** Starts sign-in with a provider (rejects on an error). */
export async function startOAuth(sb: SupabaseClient, provider: Provider): Promise<OAuthStart> {
  const redirectTo = `${location.origin}${OAUTH_RETURN_PATH}`;
  const native = capacitor();
  const queryParams = provider === 'google' ? { prompt: 'select_account' } : undefined;
  if (native?.SocialLogin && (provider === 'apple' || provider === 'google') && iosSignIns().includes(provider)) {
    return iosSignIn(sb, native.SocialLogin, provider);
  }
  if (provider === 'google' && native?.SocialLogin && isAndroidApp() && (androidNativeGoogle() || !native.Browser) && !(native.Browser && pickerFailed())) {
    const social = native.SocialLogin;
    socialReady ??= social.initialize({ google: { webClientId: GOOGLE_WEB_CLIENT_ID } }).catch(e => { socialReady = null; throw e; });
    await socialReady;
    const { raw, hashed } = await nonces();
    let idToken: string | null | undefined;
    try {
      idToken = (await social.login({ provider: 'google', options: { nonce: hashed } })).result.idToken;
    } catch (e) {
      if ((e as { code?: string })?.code === 'USER_CANCELLED') return 'cancelled';
      // The account picker can fail on some phones (seen: "[16] Account reauth failed" on a Play Store install). Log
      // it, then sign in through Google's page in the phone's browser instead, which does not use the picker.
      if (!native.Browser) throw e;
      reportOAuthError(e);
      markPickerFailed();
      return browserOAuth(sb, native.Browser, provider, redirectTo, queryParams);
    }
    if (!idToken) throw new Error('no_id_token');
    const { error } = await sb.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce: raw });
    if (error) throw error;
    return 'signed_in';
  }
  // Older app versions without the plugin: Google in the phone's browser, back through an app link.
  if (native?.Browser) return browserOAuth(sb, native.Browser, provider, redirectTo, queryParams);
  const { error } = await sb.auth.signInWithOAuth({ provider, options: { redirectTo, queryParams } });
  if (error) throw error;
  return 'redirected';
}

/** Google's page in a Custom Tab; the return link comes back to the app (listenForOAuthReturn). */
async function browserOAuth(sb: SupabaseClient, browser: NonNullable<CapPlugins['Browser']>, provider: Provider,
  redirectTo: string, queryParams?: Record<string, string>): Promise<OAuthStart> {
  const { data, error } = await sb.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true, queryParams } });
  if (error || !data.url) throw error ?? new Error('no_url');
  await browser.open({ url: data.url, presentationStyle: 'popover' });
  return 'redirected';
}

/**
 * Android app: finishes a sign-in whose return link (https://sisma.io/app/me…) Android handed to the app. Supabase puts
 * the session in the fragment (#access_token=…&refresh_token=…) or, for PKCE, a ?code; the app is usually already on
 * /app/me, so loading the link would only change the fragment and never reach supabase-js. The session is set here
 * instead. Errors go to the server log (no tokens). Other links on that path are simply loaded.
 */
export async function finishOAuthReturn(sb: SupabaseClient, u: URL): Promise<'signed_in' | 'error' | 'loaded'> {
  const h = new URLSearchParams(u.hash.replace(/^#/, '')), q = u.searchParams;
  const problem = h.get('error_description') ?? q.get('error_description') ?? h.get('error') ?? q.get('error');
  const at = h.get('access_token'), rt = h.get('refresh_token'), code = q.get('code');
  if (!problem && !(at && rt) && !code) { location.href = u.toString(); return 'loaded'; }
  let error: { message: string } | null = problem ? { message: problem } : null;
  if (!error) ({ error } = at && rt ? await sb.auth.setSession({ access_token: at, refresh_token: rt }) : await sb.auth.exchangeCodeForSession(code!));
  if (error) { reportOAuthError({ code: 'return', message: error.message }); return 'error'; }
  history.replaceState(null, '', OAUTH_RETURN_PATH); // the tokens leave the address
  return 'signed_in';
}

/** Android app: when sign-in finishes in the browser and Android opens our return link in the app, finish it here. */
export function listenForOAuthReturn(sb: SupabaseClient | null): () => void {
  const native = capacitor();
  if (!native?.App || !sb) return () => {};
  let handle: { remove: () => void } | undefined;
  void Promise.resolve(native.App.addListener('appUrlOpen', ({ url }) => {
    let u: URL;
    try { u = new URL(url); } catch { return; } // not a URL we handle
    if (u.origin !== location.origin || !u.pathname.startsWith(OAUTH_RETURN_PATH)) return;
    void native.Browser?.close().catch(() => {});
    void finishOAuthReturn(sb, u).catch(e => reportOAuthError(e));
  })).then(h => { handle = h; });
  return () => handle?.remove();
}
