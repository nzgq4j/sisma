// Notification text for an alert, in the device's language and units (pure; tested in message.test.ts).
import { KM_PER_MI, type Units } from '../units';
import type { Quake } from '../quakes/types';
import { QUIET_MAJOR_MAG } from './match';

export interface PushStrings { title_near: string; title_any: string; title_area: string; body: string; your_location: string }

/** The place name the database gives the account's own position ("My location", public.alert_places). */
export const DEVICE_PLACE = '@device';
/** A place's name as shown in a notification: "your location" for the account's own position. */
export const placeName = (name: string, strings: Pick<PushStrings, 'your_location'>) => (name === DEVICE_PLACE ? strings.your_location : name);
/**
 * urgent: strong earthquakes (M6+, the same line as QUIET_MAJOR_MAG, which comes through quiet hours) and tsunami
 * alerts; iPhone and Apple Watch show them as Time Sensitive (through Focus and notification summaries; ./apns.ts).
 * glanceTitle: the title for iPhone and Apple Watch when it differs: the Watch's first view (short look) shows only the
 * title, so it always says where.
 */
export interface PushMessage { title: string; body: string; url: string; tag: string; urgent?: boolean; glanceTitle?: string }

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

export function formatDistance(km: number, units: Units, locale: string): string {
  const v = units === 'mi' ? km / KM_PER_MI : km;
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v < 10 ? v : Math.round(v / (v < 100 ? 1 : 5)) * (v < 100 ? 1 : 5));
  return `${n} ${units}`;
}

/** `areaName`: the chosen country or region the event is in (already localised), when that is why it was sent. */
export function alertMessage(q: Quake, place: { name: string; distanceKm: number } | null, strings: PushStrings, locale: string, units: Units, areaName?: string | null): PushMessage {
  const mag = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(q.mag);
  const title = place
    ? fill(strings.title_near, { mag, dist: formatDistance(place.distanceKm, units, locale), place: placeName(place.name, strings) })
    : areaName ? fill(strings.title_area, { mag, area: areaName }) : fill(strings.title_any, { mag });
  const body = fill(strings.body, { region: q.region, depth: formatDistance(q.depthKm, units, locale) });
  // Magnitude-only title ("M6.4 earthquake"): add the region for the Watch's title-only glance.
  const glanceTitle = !place && !areaName && q.region ? `${title} · ${q.region}` : undefined;
  return { title, body, url: `/app/map?focus=${encodeURIComponent(q.id)}`, tag: `quake-${q.id}`, urgent: q.mag >= QUIET_MAJOR_MAG, ...(glanceTitle ? { glanceTitle } : {}) };
}
