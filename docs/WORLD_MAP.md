# World land map and participant markers

The optional **Participants map** is a land-outline-only world map. It is not
a political map and has no time-zone boundaries or authoritative time labels.
Its markers show approximate city-center coordinates from
`data/timezones-complete.json`; they are not participants' exact locations.

## Source and licence

| Field | Value |
|---|---|
| Dataset | Natural Earth 1:110m Land (`ne_110m_land`) |
| Source repository | <https://github.com/nvkelso/natural-earth-vector> |
| Pinned commit | `ca96624a56bd078437bca8184e78163e5039ad19` (2022-06-02) |
| Source file | <https://github.com/nvkelso/natural-earth-vector/blob/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_110m_land.geojson> |
| Local copy | [data/natural-earth-110m/ne_110m_land.geojson](../data/natural-earth-110m/ne_110m_land.geojson) |
| SHA-256 | `9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9` |
| Licence | Public domain; [Natural Earth Terms of Use](https://www.naturalearthdata.com/about/terms-of-use/) |
| Source size | 138,160 bytes; 127 polygon features, 128 rings, 5,143 source coordinates |

Natural Earth's terms state that all raster and vector map data are public
domain and may be used for any purpose. Attribution is optional; this project
credits "Made with Natural Earth" in the documentation and map description.

The previous `img/world-map-timezone.svg` and unused `img/world-map.svg` had
no documented projection or licence and no longer ship. Their replacement is a
generated, versioned path with a documented public-domain source:

- removed runtime base map: 959,860 bytes
- generated path module: 58,468 bytes
- shared geometry module: 1,604 bytes

The Natural Earth source GeoJSON is kept for reproducible offline generation;
it is not fetched by the browser.

## Projection and transform

Both the land path and the participant markers use the same padded
equirectangular projection in a `1200 × 600` SVG viewBox:

```text
x = 16 + ((lon + 180) / 360) × 1168
y = 8  + ((90 - lat) / 180) × 584
```

The land plot is therefore 1168 × 584 units (exactly 2:1), with 16 units of
horizontal and 8 units of vertical padding. This leaves room for the largest
marker at any longitude. The SVG scales responsively with the viewBox and has
the same 2:1 aspect ratio as its wrapper.

`src/world-map.js` exports the shared geometry and validation functions:

- `projectLatLonToSvg(lat, lon)` returns `null` for missing, non-finite, or
  out-of-range coordinates instead of defaulting them to `(0, 0)`.
- `markerRadius(participants)` uses a capped square-root scale: 5.5 units for
  one participant, growing to the 12-unit maximum. Zero participants are not
  drawn. Exact counts are in the participant table and the map's city list.
- `WORLD_MAP` records the source, licence, viewBox, and projection constants.

The pinned land data contains one longitude jump: Antarctica's closing edge at
latitude −90°, from 180° to −180°. Connecting that edge along the bottom of a
cylindrical map is correct; the generator fails on any unexpected non-polar
antimeridian jump rather than drawing a misleading line across the map.

## Generation

```sh
npm run map:build
```

This runs [scripts/build-world-map.mjs](../scripts/build-world-map.mjs). The
script:

1. reads the pinned local GeoJSON and verifies its SHA-256;
2. validates every coordinate and projects it through the shared
   `projectLatLonToSvg` function;
3. removes duplicate closing points, writes one even-odd SVG path, and writes
   [src/world-land-path.js](../src/world-land-path.js) with source metadata and
   counts; and
4. fails if a coordinate lands outside the viewBox or an unexpected
   antimeridian edge appears.

The generated path has 5,015 output points across 128 rings (57,836 path
characters), rounded to 0.1 SVG units. `npm run test:data` checks the source
checksum, the shared projection for known cities and all current city
coordinates, the viewBox bounds with the maximum marker radius, and the
land-path geometry counts.

## Display and accessibility

The map is a closed `<details>` disclosure in **Share options**. Opening it
loads the local generated path; if the path or geometry module cannot load,
participant planning, comparison, and sharing still work and the map status
explains the fallback.

The inline SVG has the accessible name **“Map of selected participant
cities”**, a visible description, a labelled city list, and a size/count
legend. The participant table above it is the structured text equivalent with
city, country, IANA zone, offset, participant count, and controls. Markers
use circle size (not colour alone) to represent participant count. Land,
markers, and focus indicators use theme-aware colours and have
forced-colors overrides.

The map is illustrative and city coordinates are approximate. No participant
location data is sent anywhere; no external tile or CDN request is made.
