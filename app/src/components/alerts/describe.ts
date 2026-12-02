// One-line summaries of an alert rule for the rule cards (Me → Alerts): what it watches, its minimum and quiet hours.
import type { Rule } from './useAlerts';

type Msgs = Record<string, string>;
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const minutesToTime = hhmm;
export const timeToMinutes = (v: string) => { const [h, m] = v.split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };

/** What a rule card shows under its name: one labelled line each for locations (the watched places, by name, and
 *  the distance), countries and regions, only those that apply; "Nothing yet" when none does. */
export function watchingRows(r: Rule, k: Msgs, dist: (km: number) => string, placeNames: string[], countries: string[], regions: string[], max = 3) {
  const list = (names: string[]) => names.slice(0, max).join(', ') + (names.length > max ? ' ' + k.more.replace('{n}', String(names.length - max)) : '');
  const rows: { label: string; value: string }[] = [];
  if (r.nearPlaces) {
    rows.push({ label: k.card_locations, value: !r.radiusKm ? k.near_any : placeNames.length ? k.near_names.replace('{places}', list(placeNames)).replace('{d}', dist(r.radiusKm)) : k.card_no_places });
  }
  if (countries.length) rows.push({ label: k.card_countries, value: list(countries) });
  if (regions.length) rows.push({ label: k.card_regions, value: list(regions) });
  if (!rows.length) rows.push({ label: k.watching, value: k.nothing });
  return rows;
}

export function quietLine(r: Rule, k: Msgs) {
  if (!r.quiet) return k.off;
  return (r.quietMajor ? k.quiet_major_line : k.quiet_line).replace('{from}', hhmm(r.quietFrom)).replace('{to}', hhmm(r.quietTo));
}
