import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emailLinkToken, errorCode, finishOAuthReturn, pickerSkipActive, PICKER_SKIP_MS, startOAuth } from './oauth';

describe('errorCode', () => {
  it('uses the plugin code, else the bracketed number in Google\'s message', () => {
    expect(errorCode({ code: '10', message: 'Developer console is not set up correctly.' })).toBe('10');
    expect(errorCode({ code: '', message: 'Google Sign-In failed: [16] Account reauth failed. The plugin cleared…' })).toBe('16');
    expect(errorCode({ message: 'No credentials available' })).toBe('');
    expect(errorCode(null)).toBe('');
  });
});

describe('startOAuth in the Android app', () => {
  it('uses Google\'s page in the browser by default, without the in-app picker', async () => {
    let tries = 0;
    const g = globalThis as Record<string, unknown>;
    g.window = g; g.location = { origin: 'https://sisma.io' };
    const opened: string[] = [];
    g.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
      SocialLogin: { initialize: async () => {}, login: async () => { tries++; return { result: { idToken: 'x' } }; } },
      Browser: { open: async (o: { url: string }) => { opened.push(o.url); }, close: async () => {} },
    } };
    const sb = { auth: { signInWithOAuth: async () => ({ data: { url: 'https://example.supabase.co/auth/v1/authorize?provider=google' }, error: null }) } } as unknown as Parameters<typeof startOAuth>[0];
    expect(await startOAuth(sb, 'google')).toBe('redirected');
    expect(tries).toBe(0);
    expect(opened).toHaveLength(1);
  });
  describe('with the in-app picker switched on (NEXT_PUBLIC_ANDROID_NATIVE_GOOGLE=1)', () => {
  beforeEach(() => { process.env.NEXT_PUBLIC_ANDROID_NATIVE_GOOGLE = '1'; });
  afterEach(() => { delete process.env.NEXT_PUBLIC_ANDROID_NATIVE_GOOGLE; });
  const setup = (login: () => Promise<unknown>) => {
    const opened: string[] = [];
    const g = globalThis as Record<string, unknown>;
    g.window = g;
    const store = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    g.location = { origin: 'https://sisma.io' };
    g.fetch = async () => new Response(null, { status: 204 });
    g.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
      SocialLogin: { initialize: async () => {}, login },
      Browser: { open: async (o: { url: string }) => { opened.push(o.url); }, close: async () => {} },
    } };
    const sb = { auth: { signInWithOAuth: async () => ({ data: { url: 'https://example.supabase.co/auth/v1/authorize?provider=google' }, error: null }) } };
    return { opened, sb: sb as unknown as Parameters<typeof startOAuth>[0] };
  };

  it('falls back to the browser when the account picker fails', async () => {
    let tries = 0;
    const { opened, sb } = setup(async () => { tries++; throw new Error('Google Sign-In failed: [16] Account reauth failed.'); });
    expect(await startOAuth(sb, 'google')).toBe('redirected');
    expect(opened).toHaveLength(1);
    // Next time on this phone: straight to the browser, without the failing picker.
    expect(await startOAuth(sb, 'google')).toBe('redirected');
    expect(tries).toBe(1);
    expect(opened).toHaveLength(2);
  });
  it('does not open the browser when the user cancels', async () => {
    const { opened, sb } = setup(async () => { throw Object.assign(new Error('cancelled'), { code: 'USER_CANCELLED' }); });
    expect(await startOAuth(sb, 'google')).toBe('cancelled');
    expect(opened).toHaveLength(0);
  });
  });
});

describe('finishOAuthReturn', () => {
  const setup = () => {
    const calls: string[] = [];
    const g = globalThis as Record<string, unknown>;
    g.window = g;
    g.location = { origin: 'https://sisma.io', href: '' };
    g.history = { replaceState: (_: unknown, __: string, url: string) => calls.push(`replace ${url}`) };
    g.fetch = async () => { calls.push('report'); return new Response(null, { status: 204 }); };
    const store = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    const sb = { auth: {
      setSession: async (s: { access_token: string; refresh_token: string }) => { calls.push(`set ${s.access_token} ${s.refresh_token}`); return { error: null }; },
      exchangeCodeForSession: async (c: string) => { calls.push(`code ${c}`); return { error: null }; },
      verifyOtp: async (o: { token_hash: string; type: string }) => { calls.push(`otp ${o.token_hash} ${o.type}`); return { error: o.token_hash === 'BAD' ? { message: 'expired' } : null }; },
    } } as unknown as Parameters<typeof finishOAuthReturn>[0];
    return { calls, sb };
  };

  it('sets the session from the fragment, even when the app is already on /app/me', async () => {
    const { calls, sb } = setup();
    expect(await finishOAuthReturn(sb, new URL('https://sisma.io/app/me#access_token=AT&refresh_token=RT&expires_in=3600'))).toBe('signed_in');
    expect(calls).toEqual(['set AT RT', 'replace /app/me']);
  });
  it('exchanges a PKCE code', async () => {
    const { calls, sb } = setup();
    expect(await finishOAuthReturn(sb, new URL('https://sisma.io/app/me?code=C1'))).toBe('signed_in');
    expect(calls[0]).toBe('code C1');
  });
  it('logs an error returned by Supabase, and loads other links normally', async () => {
    const { calls, sb } = setup();
    expect(await finishOAuthReturn(sb, new URL('https://sisma.io/app/me#error=access_denied&error_description=denied'))).toBe('error');
    expect(calls).toEqual(['report']);
    expect(await finishOAuthReturn(sb, new URL('https://sisma.io/app/me?upgrade=year'))).toBe('loaded');
    expect((globalThis as unknown as { location: { href: string } }).location.href).toBe('https://sisma.io/app/me?upgrade=year');
  });
  it('verifies the confirmation email link once, keeping ?upgrade on the page the link opened', async () => {
    const { calls, sb } = setup();
    const link = 'https://sisma.io/app/me?token_hash=TH1&type=email&upgrade=yearly';
    (globalThis as unknown as { location: { href: string } }).location.href = link;
    expect(await finishOAuthReturn(sb, new URL(link))).toBe('signed_in');
    expect(calls).toEqual(['otp TH1 email', 'replace /app/me?upgrade=yearly']);
    // The same link again (the app's launch URL, a reload): not sent to Supabase a second time.
    expect(await finishOAuthReturn(sb, new URL(link))).toBe('loaded');
    expect(calls.filter(c => c.startsWith('otp'))).toHaveLength(1);
  });
  it('in the app (open on another page), signs in from the link and leaves just /app/me', async () => {
    const { calls, sb } = setup();
    (globalThis as unknown as { location: { href: string } }).location.href = 'https://sisma.io/app/map';
    expect(await finishOAuthReturn(sb, new URL('https://sisma.io/app/me?token_hash=TH2&type=email&upgrade=yearly'))).toBe('signed_in');
    expect(calls).toEqual(['otp TH2 email', 'replace /app/me']);
  });
  it('reports a used or expired email link and takes it off the address', async () => {
    const { calls, sb } = setup();
    expect(await finishOAuthReturn(sb, new URL('https://sisma.io/app/me?token_hash=BAD&type=email'))).toBe('error');
    expect(calls).toEqual(['otp BAD email', 'report', 'replace /app/me']);
  });
});

describe('startOAuth in the iOS app', () => {
  it('signs in with Apple natively: hashed nonce to Apple, raw nonce to Supabase, and keeps the name Apple shares', async () => {
    const calls: Record<string, unknown>[] = [];
    const g = globalThis as Record<string, unknown>;
    g.window = g;
    g.location = { origin: 'https://sisma.io' };
    g.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { SocialLogin: {
      initialize: async (o: Record<string, unknown>) => { calls.push({ initialize: o }); },
      login: async (o: { provider: string; options: { nonce: string } }) => {
        calls.push({ login: o });
        return { result: { idToken: 'apple-id-token', profile: { givenName: 'Ada', familyName: 'Lovelace' } } };
      },
    } } };
    const sb = { auth: {
      signInWithIdToken: async (o: Record<string, unknown>) => { calls.push({ idToken: o }); return { error: null }; },
      updateUser: async (o: Record<string, unknown>) => { calls.push({ updateUser: o }); return { error: null }; },
    } } as unknown as Parameters<typeof startOAuth>[0];

    expect(await startOAuth(sb, 'apple')).toBe('signed_in');
    const login = calls.find(c => c.login)!.login as { provider: string; options: { nonce: string } };
    const signIn = calls.find(c => c.idToken)!.idToken as { provider: string; token: string; nonce: string };
    expect(login.provider).toBe('apple');
    expect(signIn).toMatchObject({ provider: 'apple', token: 'apple-id-token' });
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signIn.nonce)))].map(b => b.toString(16).padStart(2, '0')).join('');
    expect(login.options.nonce).toBe(sha);
    expect(calls.find(c => c.updateUser)!.updateUser).toEqual({ data: { full_name: 'Ada Lovelace' } });
    expect((calls[0].initialize as Record<string, unknown>).google).toBeUndefined(); // no iOS Google client configured
  });
});

describe('pickerSkipActive', () => {
  it('skips the picker for a day after it failed, then tries it again; the old "1" counts as expired', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(pickerSkipActive(String(now - 3600_000), now)).toBe(true);
    expect(pickerSkipActive(String(now - PICKER_SKIP_MS), now)).toBe(false);
    expect(pickerSkipActive('1', now)).toBe(false);
    expect(pickerSkipActive(null, now)).toBe(false);
    expect(pickerSkipActive('garbage', now)).toBe(false);
    expect(pickerSkipActive(String(now + 3600_000), now)).toBe(false); // a clock that went back: try the picker
  });

});

describe('emailLinkToken', () => {
  it('reads sign-up confirmation and password reset links, nothing else', () => {
    expect(emailLinkToken(new URL('https://sisma.io/app/me?token_hash=X&type=email'))).toEqual({ token_hash: 'X', type: 'email' });
    expect(emailLinkToken(new URL('https://sisma.io/app/me?token_hash=X&type=recovery'))).toEqual({ token_hash: 'X', type: 'recovery' });
    expect(emailLinkToken(new URL('https://sisma.io/app/me?token_hash=X&type=invite'))).toBeNull();
    expect(emailLinkToken(new URL('https://sisma.io/app/me?type=email'))).toBeNull();
  });
});
