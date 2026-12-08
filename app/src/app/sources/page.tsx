import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CARDS, cardMetadata } from '@/lib/seo';
import { SITE } from '@/lib/site';
import { PrivacyChrome } from '../privacy/PrivacyChrome';

// Data sources: every provider whose data sisma shows, what it is used for, and its licence where one applies
// (English only, like the privacy policy and terms; the page chrome is translated). Linked from the footers and Me.
// Keep it in step with the code: lib/quakes/sources.ts, lib/tsunami/, lib/seismo/fdsn.ts, lib/ribbon/, lib/world.ts,
// lib/cities.ts, lib/quakes/nearest-place.ts, components/dash/WorldMap.tsx, app/api/places.
export const metadata: Metadata = cardMetadata(CARDS.sources);

const A = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noopener">{children}</a>;

export default function SourcesPage() {
  return (
    <PrivacyChrome updated={SITE.legal.sourcesUpdated} doc="sources">
      <p>
        sisma brings together data published by seismological agencies, warning centres and open-data projects. We thank them all. Earthquake
        locations and magnitudes are often preliminary and revised later; sisma is <strong>not an official earthquake or tsunami warning service</strong>,
        so in an emergency always follow your local authorities.
      </p>

      <h2 id="earthquakes">Earthquakes</h2>
      <ul>
        <li><strong><A href="https://earthquake.usgs.gov/">U.S. Geological Survey (USGS)</A></strong>: worldwide earthquake catalogue and real-time feeds, and the full history for sisma+.</li>
        <li><strong><A href="https://www.seismicportal.eu/">European-Mediterranean Seismological Centre (EMSC)</A></strong>: worldwide earthquakes, especially Europe and the Mediterranean.</li>
        <li><strong><A href="https://www.geonet.org.nz/">GeoNet</A></strong> (New Zealand): earthquakes in and around New Zealand.</li>
        <li><strong><A href="https://www.jma.go.jp/">Japan Meteorological Agency (JMA)</A></strong>: earthquakes in and around Japan.</li>
      </ul>
      <p>When several agencies report the same earthquake, sisma shows it once and names the agencies under <em>Source</em>.</p>

      <h2 id="felt">Felt reports</h2>
      <ul>
        <li><strong>sisma users</strong>: the shaking people report in the app, shown only as anonymous counts by area.</li>
        <li><strong><A href="https://earthquake.usgs.gov/data/dyfi/">USGS “Did You Feel It?”</A></strong>: felt reports collected by the USGS.</li>
        <li><strong><A href="https://www.emsc-csem.org/">EMSC</A></strong>: felt reports sent through the EMSC websites and the LastQuake app, under the <A href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</A> licence.</li>
      </ul>

      <h2 id="tsunami">Tsunami messages</h2>
      <ul>
        <li><strong><A href="https://www.tsunami.gov/">NOAA U.S. Tsunami Warning Centers</A></strong>: the National Tsunami Warning Center and the Pacific Tsunami Warning Center.</li>
        <li><strong><A href="https://www.jma.go.jp/">Japan Meteorological Agency (JMA)</A></strong>: tsunami warnings, advisories and forecasts for Japan.</li>
      </ul>
      <p>sisma shows these official messages with the earthquake they concern and links to the original.</p>

      <h2 id="sounds">Earthquake sounds</h2>
      <p>
        Seismometer recordings from the nearest open station, fetched through the <A href="https://www.earthscope.org/">EarthScope</A> FDSN web services.
        The seismic networks that run the stations are named with each recording in the app, with their citation and licence.
      </p>

      <h2 id="maps">Maps and place names</h2>
      <ul>
        <li><strong><A href="https://www.naturalearthdata.com/">Natural Earth</A></strong> (public domain): land, coastlines, borders, lakes and city names on the map and globe.</li>
        <li><strong>Plate boundaries</strong>: PB2002, from Bird, P. (2003), <em>An updated digital model of plate boundaries</em>, Geochemistry, Geophysics, Geosystems 4(3), 1027.</li>
        <li><strong><A href="https://www.geonames.org/">GeoNames</A></strong>: the nearby towns in earthquake descriptions (“27 km SSE of …”), under the <A href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</A> licence.</li>
        <li><strong><A href="https://www.openstreetmap.org/copyright">OpenStreetMap</A></strong>: the street maps when you zoom in, and place search (Nominatim). © OpenStreetMap contributors, available under the Open Database License.</li>
      </ul>

      <h2 id="ribbon">Pacific Fire Ribbon</h2>
      <ul>
        <li><strong>USGS</strong>: the earthquakes along the Ring of Fire, live and from its catalogue for history playback.</li>
        <li><strong><A href="https://volcano.si.edu/">Smithsonian Institution Global Volcanism Program</A></strong>: the volcanoes (Volcanoes of the World) and the weekly Smithsonian / USGS volcanic activity report.</li>
        <li><strong><A href="https://www.ncei.noaa.gov/products/etopo-global-relief-model">NOAA ETOPO 2022</A></strong>: the terrain and sea floor relief.</li>
      </ul>

      <h2 id="contact">Questions</h2>
      <p>
        If you provide one of these data sets and would like a change to how it is credited, write to <a href={`mailto:${SITE.legal.supportEmail}`}>{SITE.legal.supportEmail}</a>.
      </p>
    </PrivacyChrome>
  );
}
