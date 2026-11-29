# Bundled data

`plate-boundaries.json` — plate boundary lines from PB2002 (Peter Bird, *An updated digital model of plate
boundaries*, G³ 4(3) 1027, 2003, doi:10.1029/2001GC000252), via the GeoJSON conversion by Hugo Ahlenius,
Nordpil (https://github.com/fraxen/tectonicplates). Open Data Commons Attribution License 1.0.
Reduced to a single MultiLineString with coordinates rounded to 0.01°.

`lakes.json` — lakes from Natural Earth 1:50m (`ne_50m_lakes`, scalerank ≤ 3; public domain,
https://www.naturalearthdata.com). Reduced to a single MultiPolygon rounded to 0.01° by `scripts/build-lakes.mjs`.
Seas such as the Caspian, Black and Mediterranean are already water in the world-atlas country shapes.

`cities.json` — city names for the zoomed-in map from Natural Earth 1:10m populated places
(`ne_10m_populated_places`; public domain, https://www.naturalearthdata.com): position (0.01°), Natural Earth's
MIN_ZOOM, population and the name in the app's 10 languages, for places Natural Earth labels before web zoom 7.
Built by `scripts/build-cities.mjs`.

`land10/` — land for the zoomed-in globe from Natural Earth 1:10m land (public domain, https://www.naturalearthdata.com,
via the world-atlas package's `land-10m.json`), cut into 10° × 10° cells so the globe fetches only the cells in view.
Coordinates in 1e-4° integers, delta-encoded; `index.json` lists the cells that hold land. Built by
`scripts/build-land-cells.mjs`, which checks that the cells add up to the same land area as the source.
