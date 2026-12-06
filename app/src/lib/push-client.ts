// Device registration for earthquake alerts (browser only). Android app: @capacitor/push-notifications (FCM), only in
// app builds at or above NEXT_PUBLIC_FCM_MIN_BUILD (older builds have no Firebase config and would crash on register).
// iOS app: the same plugin returns the APNs device token (kind 'apns', sent by lib/alerts/apns.ts).
// Browsers: Web Push through /sw.js with the VAPID public key. The token is kept in localStorage so this device can be
// tested, refreshed (language, units) and removed on sign-out; the server keeps the list per account.

export type PushState = 'checking' | 'on' | 'off' | 'blocked' | 'unsupported' | 'ios' | 'app_update' | 'error';
type Perm = 'granted' | 'denied' | 'prompt';

import { isIosApp } from './native';

const TOKEN_KEY = 'sisma.pushToken';
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';
const FCM_MIN_BUILD = Number(process.env.NEXT_PUBLIC_FCM_MIN_BUILD ?? '0');

interface NativePush {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  createChannel(c: object): Promise<void>;
  /** A handle, or a promise of one: Capacitor builds differ (the Android app returns the handle itself). */
  addListener(ev: string, cb: (v: { value?: string; notification?: { data?: { url?: string } } }) => void): Listener | Promise<Listener>;
}
type Listener = { remove(): void | Promise<void> };
/** Removes a listener whichever form addListener returned, never throwing (a throw here once swallowed the token). */
const removeListener = (h: Listener | Promise<Listener>) => { Promise.resolve(h).then(x => x?.remove?.()).catch(() => {}); };
interface Cap { isNativePlatform?: () => boolean; Plugins?: { PushNotifications?: NativePush; App?: { getInfo(): Promise<{ build: string }> } } }
const cap = (): Cap | null => {
  const c = typeof window !== 'undefined' ? (window as { Capacitor?: Cap }).Capacitor : undefined;
  return c?.isNativePlatform?.() ? c : null;
};

export const storedToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
const storeToken = (t: string | null) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ } };

async function nativeReady(): Promise<NativePush | 'app_update' | null> {
  const c = cap(); if (!c) return null;
  if (isIosApp()) return c.Plugins?.PushNotifications ?? 'app_update'; // every iOS build has the plugin
  const push = c.Plugins?.PushNotifications;
  const build = Number((await c.Plugins?.App?.getInfo().catch(() => null))?.build ?? 0);
  if (!push || !FCM_MIN_BUILD || build < FCM_MIN_BUILD) return 'app_update';
  return push;
}

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const webSupported = () => !!VAPID && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Android/iOS app: notifications are allowed in the phone's settings but this device isn't registered yet, so it can
 *  be registered without asking (no prompt is shown when permission is already granted). */
export async function nativeAllowedNotRegistered(): Promise<boolean> {
  try {
    const native = await step('ready', nativeReady(), 8000);
    if (!native || native === 'app_update' || storedToken()) return false;
    return (await step('check', native.checkPermissions(), 8000)).receive === 'granted';
  } catch { return false; }
}

/** What this device can do right now, without prompting. Gives up after 8 s (the switch then offers to try). */
export function pushState(): Promise<PushState> {
  return Promise.race([readPushState(), new Promise<PushState>(r => setTimeout(() => r('error'), 8000))]);
}
async function readPushState(): Promise<PushState> {
  const native = await nativeReady();
  if (native === 'app_update') return native;
  if (native) {
    const p = (await native.checkPermissions()).receive as Perm;
    return p === 'denied' ? 'blocked' : p === 'granted' && storedToken() ? 'on' : 'off';
  }
  if (!webSupported()) return isIos() && !standalone() ? 'ios' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  return Notification.permission === 'granted' && sub && storedToken() ? 'on' : 'off';
}

function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}

/** How long Firebase (Android) or APNs (iOS) gets to hand over this device's token. */
const REGISTER_TIMEOUT_MS = 20_000;

/** A failure with the stage it happened in, for the server log (reportPushError). */
class PushError extends Error { constructor(public stage: string, message: string) { super(message); } }

/** Waits for one step of turning on, failing with the step's name if it gives no answer in time. */
function step<T>(stage: string, p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new PushError(stage, `no answer after ${ms / 1000} s`)), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e instanceof PushError ? e : new PushError(stage, String((e as Error)?.message ?? e))); });
  });
}

/** After the time limit, how long a late answer from Firebase/APNs is still listened for (and then saved or reported). */
const LATE_MS = 5 * 60_000;
type Late = { token: string } | { error: string };

/** Told when registration finishes after the switch gave up (see onLateRegistration). */
let lateListener: ((s: PushState) => void) | null = null;
/** The switch's state store listens here, so a registration that completes late still shows as on. */
export function onLateRegistration(f: ((s: PushState) => void) | null) { lateListener = f; }

async function nativeToken(push: NativePush, onLate: (l: Late) => void): Promise<string> {
  // The alerts channel exists only on Android (iOS has none and answers UNIMPLEMENTED); best effort: a failure or no
  // answer doesn't stop registration.
  if (!isIosApp()) await step('channel', push.createChannel({ id: 'alerts', name: 'Earthquake alerts', importance: 5, visibility: 1, vibration: true }), 5000)
    .then(() => trace('channel_ok'), e => trace('channel_failed', String((e as Error)?.message ?? e)));
  trace('register_called');
  return new Promise((resolve, reject) => {
    const subs: (Listener | Promise<Listener>)[] = [];
    let settled = false, late = false, lateTimer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { clearTimeout(lateTimer); subs.forEach(removeListener); };
    // The answer is passed on first, so a problem tidying up can never lose it.
    const done = (f: () => void) => { if (settled) return; settled = true; clearTimeout(timer); f(); try { stop(); } catch { /* ignore */ } };
    const errText = (e: unknown) => String((e as { error?: unknown })?.error ?? (e as Error)?.message ?? JSON.stringify(e));
    // Without an answer the switch would wait for ever (Firebase can fail without calling registrationError). After the
    // limit the switch is freed, but the answer is still listened for a while: a late token is saved, a late error logged.
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true; late = true;
      lateTimer = setTimeout(() => { if (late) { late = false; stop(); onLate({ error: `no answer after ${(REGISTER_TIMEOUT_MS + LATE_MS) / 1000} s` }); } }, LATE_MS);
      reject(new PushError('timeout', `no token after ${REGISTER_TIMEOUT_MS / 1000} s`));
    }, REGISTER_TIMEOUT_MS);
    const lateAnswer = (l: Late) => { if (!late) return; late = false; onLate(l); try { stop(); } catch { /* ignore */ } };
    subs.push(push.addListener('registration', v => { lateAnswer({ token: String(v.value) }); done(() => resolve(String(v.value))); }));
    subs.push(push.addListener('registrationError', e => { lateAnswer({ error: errText(e) }); done(() => reject(new PushError('registration_error', errText(e)))); }));
    Promise.resolve(push.register()).catch(e => { lateAnswer({ error: errText(e) }); done(() => reject(new PushError('register', errText(e)))); });
  });
}

const platform = () => (isIosApp() ? 'ios' : cap() ? 'android' : 'web');

/** Writes one line about turning on notifications (a step reached, or why it failed) to the server log. The lines
 *  for steps that succeed are temporary: remove them once iOS push is confirmed (issue #227); keep the failures. Only the step,
 *  a short message, the platform and the app release are sent; no tokens or account details. */
function trace(stage: string, message = '') {
  const body = JSON.stringify({ stage, message, platform: platform(), release: process.env.NEXT_PUBLIC_RELEASE ?? '' });
  void fetch('/api/push/client-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

/** Sends why turning on notifications failed (stage and message only) to the server log. */
function reportPushError(e: unknown) {
  trace(e instanceof PushError ? e.stage : 'enable', String((e as Error)?.message ?? e));
}

async function save(accessToken: string, kind: 'fcm' | 'apns' | 'webpush', token: string, locale: string, units: string) {
  const r = await fetch('/api/push/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ kind, token, locale, units }),
  });
  if (!r.ok) throw new Error('register_' + r.status);
  storeToken(token);
}

/** Asks for permission (call from a tap) and registers this device for the signed-in user. */
export async function enablePush(accessToken: string, locale: string, units: string): Promise<PushState> {
  try {
    const native = await step('ready', nativeReady(), 8000);
    if (native === 'app_update') return native;
    if (native) {
      // Every step has a time limit, so the switch never waits for ever; the permission prompt waits for the person.
      // Each step reached is written to the server log (trace) while native registration is being diagnosed.
      trace('start');
      const p = (await step('permission', native.requestPermissions(), 30_000)).receive as Perm;
      trace('permission_answer', p);
      if (p !== 'granted') return 'blocked';
      const kind = isIosApp() ? 'apns' : 'fcm';
      const token = await nativeToken(native, l => {
        if ('error' in l) { trace('late_error', l.error); return; }
        trace('late_token');
        save(accessToken, kind, l.token, locale, units)
          .then(() => { trace('late_saved'); lateListener?.('on'); }, e => trace('late_save_failed', String((e as Error)?.message ?? e)));
      });
      trace('token_received');
      await step('save', save(accessToken, kind, token, locale, units), 15_000);
      trace('saved');
      return 'on';
    }
    if (!webSupported()) return isIos() && !standalone() ? 'ios' : 'unsupported';
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) }));
    await save(accessToken, 'webpush', JSON.stringify(sub.toJSON()), locale, units);
    return 'on';
  } catch (e) { reportPushError(e); return 'error'; }
}

/** Re-sends this device's token with the current language and units (no prompt). */
export async function refreshPush(accessToken: string, locale: string, units: string) {
  const token = storedToken(); if (!token) return;
  const kind = token.startsWith('{') ? 'webpush' : isIosApp() ? 'apns' : 'fcm';
  await save(accessToken, kind, token, locale, units).catch(() => {});
}

/** Removes this device from the account (before signing out). */
export async function disablePush(accessToken: string | null) {
  const token = storedToken(); if (!token) return;
  storeToken(null);
  if (accessToken) await fetch('/api/push/register', { method: 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ token }) }).catch(() => {});
}

export async function sendTestPush(accessToken: string): Promise<boolean> {
  const token = storedToken(); if (!token) return false;
  const r = await fetch('/api/push/test', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ token }) }).catch(() => null);
  return !!r?.ok;
}

/** Android and iOS apps: open the event when a notification is tapped (the link is in the payload's data / url). */
export function listenForPushTaps(go: (url: string) => void): () => void {
  const push = cap()?.Plugins?.PushNotifications;
  if (!push || (!FCM_MIN_BUILD && !isIosApp())) return () => {};
  const h = push.addListener('pushNotificationActionPerformed', v => { const url = v.notification?.data?.url; if (url?.startsWith('/')) go(url); });
  return () => removeListener(h);
}
