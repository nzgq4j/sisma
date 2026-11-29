// Automatic reload after a release (components/UpdateCheck.tsx). The app loads the live site, and a page that stays
// open keeps the code it loaded with; these rules decide when to swap to the new release.

/** How often to ask for the live release while the app is in view. */
export const CHECK_EVERY_MS = 10 * 60_000;
/** Coming back to the app checks again if the last check is older than this. */
export const RECHECK_AFTER_MS = 60_000;

/**
 * Whether a new release is live: both ids known and different, and not one this page was already reloaded for
 * (so a CDN that still serves the old page cannot cause a reload loop).
 */
export function isNewRelease(running: string | null, live: string | null, reloadedFor: string | null): boolean {
  return !!running && !!live && running !== live && reloadedFor !== live;
}

/** Whether now is a quiet moment to reload: nothing is playing and no text field is being edited. */
export function quietMoment(doc: Document): boolean {
  if ([...doc.querySelectorAll('audio, video')].some(m => !(m as HTMLMediaElement).paused)) return false;
  const a = doc.activeElement as HTMLElement | null;
  return !(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable));
}
