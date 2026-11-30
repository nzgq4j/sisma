// "Ask before creating": signing in with a Google or Apple account that has no sisma account makes Supabase create one
// on the spot. Right after such a sign-in the app asks whether to keep it (Account.tsx, NewAccountSheet); "Use a different
// account" removes it again (POST /api/account/discard-new) and reopens sign-in.

/** How long after creation an account still counts as just created (and may be discarded). */
export const NEW_ACCOUNT_MS = 15 * 60_000;

interface UserLike {
  created_at?: string | null; last_sign_in_at?: string | null;
  app_metadata?: { provider?: string; providers?: string[] } | null;
}

/** Google or Apple is the account's only sign-in method. */
export function socialOnly(u: UserLike): boolean {
  const providers = u.app_metadata?.providers ?? (u.app_metadata?.provider ? [u.app_metadata.provider] : []);
  return providers.length === 1 && (providers[0] === 'google' || providers[0] === 'apple');
}

/** True for an account that Google or Apple sign-in created moments ago and that has signed in only that once. */
export function justCreatedBySocial(u: UserLike, now: number): boolean {
  const created = Date.parse(u.created_at ?? ''), last = Date.parse(u.last_sign_in_at ?? '');
  if (!Number.isFinite(created) || !Number.isFinite(last)) return false;
  return socialOnly(u) && now - created >= 0 && now - created < NEW_ACCOUNT_MS && Math.abs(last - created) < 60_000;
}

const KEPT_KEY = 'sisma.newAccountKept';
/** The user chose to keep this new account (asked once per account on this device). */
export function wasKept(id: string): boolean {
  try { return (localStorage.getItem(KEPT_KEY) ?? '').split(',').includes(id); } catch { return false; }
}
export function markKept(id: string) {
  try {
    const ids = (localStorage.getItem(KEPT_KEY) ?? '').split(',').filter(Boolean);
    if (!ids.includes(id)) localStorage.setItem(KEPT_KEY, [...ids, id].slice(-10).join(','));
  } catch { /* storage unavailable: the question may be asked again within NEW_ACCOUNT_MS */ }
}
