'use client';
// Reloads the app when a new release is live, at a quiet moment, so the phone app (which loads the live site and can
// stay open for days) does not keep running old code. It compares the release built into this code
// (NEXT_PUBLIC_RELEASE, the git commit, next.config.ts) with /api/version: when the app comes back into view, and
// every CHECK_EVERY_MS while it is in view. A new release found on coming back is loaded straight away; one found
// while the app is in use waits for the next screen change or the next return to the app.
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { CHECK_EVERY_MS, RECHECK_AFTER_MS, isNewRelease, quietMoment } from '@/lib/update-check';

const KEY = 'sisma.reloadedFor';
const read = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };

export function UpdateCheck() {
  const path = usePathname();
  const pending = useRef<string | null>(null);
  const lastCheck = useRef(0);

  const reload = (live: string) => {
    if (!quietMoment(document)) { pending.current = live; return; }
    try { sessionStorage.setItem(KEY, live); } catch { /* storage unavailable: still reload once */ }
    window.location.reload();
  };

  useEffect(() => {
    const running = process.env.NEXT_PUBLIC_RELEASE || null;
    if (!running) return; // a build without a commit
    const check = async (reloadNow: boolean) => {
      lastCheck.current = Date.now();
      try {
        const r = await fetch('/api/version', { cache: 'no-store' });
        if (!r.ok) return;
        const { id } = (await r.json()) as { id: string | null };
        if (!isNewRelease(running, id, read())) return;
        if (reloadNow) reload(id!); else pending.current = id;
      } catch { /* offline: try again later */ }
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (pending.current) { reload(pending.current); return; }
      if (Date.now() - lastCheck.current > RECHECK_AFTER_MS) void check(true);
    };
    void check(false);
    const id = setInterval(() => { if (document.visibilityState === 'visible') void check(false); }, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  // A release found while the app was in use is loaded on the next screen change.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (pending.current) reload(pending.current);
  }, [path]);

  return null;
}
