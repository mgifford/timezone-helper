// Shared geometry for the generated land outline and its participant markers.
// Both use the same padded equirectangular projection and 1200 x 600 viewBox.
export const WORLD_MAP = Object.freeze({
  width: 1200,
  height: 600,
  paddingX: 16,
  paddingY: 8,
  plotWidth: 1168,
  plotHeight: 584,
  viewBox: "0 0 1200 600",
  projection: "equirectangular",
  sourceDataset: "Natural Earth 1:110m Land",
  sourceCommit: "ca96624a56bd078437bca8184e78163e5039ad19",
  sourceUrl:
    "https://github.com/nvkelso/natural-earth-vector/blob/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_110m_land.geojson",
  sourceSha256:
    "9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9",
  license: "Public domain (Natural Earth Terms of Use)",
  licenseUrl: "https://www.naturalearthdata.com/about/terms-of-use/",
  generator: "scripts/build-world-map.mjs"
});

export function isValidLatitude(lat) {
  return typeof lat === "number" && Number.isFinite(lat) && lat >= -90 && lat <= 90;
}

export function isValidLongitude(lon) {
  return (
    typeof lon === "number" && Number.isFinite(lon) && lon >= -180 && lon <= 180
  );
}

export function projectLatLonToSvg(lat, lon) {
  if (!isValidLatitude(lat) || !isValidLongitude(lon)) return null;

  return {
    x: WORLD_MAP.paddingX + ((lon + 180) / 360) * WORLD_MAP.plotWidth,
    y: WORLD_MAP.paddingY + ((90 - lat) / 180) * WORLD_MAP.plotHeight
  };
}

export function markerRadius(participants) {
  const count = Number(participants);
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.min(12, 4 + Math.sqrt(count) * 1.5);
}
