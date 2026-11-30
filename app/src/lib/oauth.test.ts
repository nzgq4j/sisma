import { describe, expect, it } from 'vitest';
import { errorCode, startOAuth } from './oauth';

describe('errorCode', () => {
  it('uses the plugin code, else the bracketed number in Google\'s message', () => {
    expect(errorCode({ code: '10', message: 'Developer console is not set up correctly.' })).toBe('10');
    expect(errorCode({ code: '', message: 'Google Sign-In failed: [16] Account reauth failed. The plugin cleared…' })).toBe('16');
    expect(errorCode({ message: 'No credentials available' })).toBe('');
    expect(errorCode(null)).toBe('');
  });
});

describe('startOAuth in the Android app', () => {
  const setup = (login: () => Promise<unknown>) => {
    const opened: string[] = [];
    const g = globalThis as Record<string, unknown>;
    g.window = g;
    g.location = { origin: 'https://sisma.io' };
    g.fetch = async () => new Response(null, { status: 204 });
    g.Capacitor = { isNativePlatform: () => true, Plugins: {
      SocialLogin: { initialize: async () => {}, login },
      Browser: { open: async (o: { url: string }) => { opened.push(o.url); }, close: async () => {} },
    } };
    const sb = { auth: { signInWithOAuth: async () => ({ data: { url: 'https://example.supabase.co/auth/v1/authorize?provider=google' }, error: null }) } };
    return { opened, sb: sb as unknown as Parameters<typeof startOAuth>[0] };
  };

  it('falls back to the browser when the account picker fails', async () => {
    const { opened, sb } = setup(async () => { throw new Error('Google Sign-In failed: [16] Account reauth failed.'); });
    expect(await startOAuth(sb, 'google')).toBe('redirected');
    expect(opened).toHaveLength(1);
  });
  it('does not open the browser when the user cancels', async () => {
    const { opened, sb } = setup(async () => { throw Object.assign(new Error('cancelled'), { code: 'USER_CANCELLED' }); });
    expect(await startOAuth(sb, 'google')).toBe('cancelled');
    expect(opened).toHaveLength(0);
  });
});
