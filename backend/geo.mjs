/**
 * Distance helpers for "near me" searches (labs, pharmacies).
 *
 * Pure functions only. A patient who shares GPS gets exact distances; one who
 * refuses falls back to the centre of their city, so the list is still sorted
 * sensibly instead of disappearing.
 */

const EARTH_RADIUS_KM = 6371;

/** Approximate city centres, used only when the patient shares no GPS fix. */
export const CITY_CENTRES = {
  douala: { lat: 4.0511, lng: 9.7043 },
  yaounde: { lat: 3.8667, lng: 11.5167 },
  bamenda: { lat: 5.9597, lng: 10.146 },
  ndop: { lat: 6.0, lng: 10.42 },
  bafoussam: { lat: 5.4781, lng: 10.4176 },
  buea: { lat: 4.1527, lng: 9.241 },
  limbe: { lat: 4.0186, lng: 9.2043 },
  kribi: { lat: 2.9406, lng: 9.9101 },
  garoua: { lat: 9.3014, lng: 13.3977 },
  maroua: { lat: 10.591, lng: 14.3159 },
  ngaoundere: { lat: 7.3277, lng: 13.5847 },
  bertoua: { lat: 4.5772, lng: 13.6846 },
  ebolowa: { lat: 2.9, lng: 11.15 },
  kumba: { lat: 4.6363, lng: 9.4469 },
  dschang: { lat: 5.4442, lng: 10.0534 },
};

function foldCity(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

/** A finite latitude/longitude pair, or null. Rejects (0,0) as "no fix". */
export function parseCoordinates(lat, lng) {
  const la = Number(lat);
  const lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  if (la < -90 || la > 90 || lo < -180 || lo > 180) return null;
  if (la === 0 && lo === 0) return null;
  return { lat: la, lng: lo };
}

export function cityCentre(city) {
  const key = foldCity(city);
  return key && CITY_CENTRES[key] ? { ...CITY_CENTRES[key] } : null;
}

/**
 * Where to measure distances from: the GPS fix when given, else the city
 * centre, else nothing (the caller then sorts by name).
 * @returns {{lat:number,lng:number,source:"gps"|"city"}|null}
 */
export function resolveOrigin({ lat, lng, city } = {}) {
  const gps = parseCoordinates(lat, lng);
  if (gps) return { ...gps, source: "gps" };
  const centre = cityCentre(city);
  if (centre) return { ...centre, source: "city" };
  return null;
}

/** Great-circle distance in kilometres. */
export function haversineKm(a, b) {
  if (!a || !b) return null;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Attach `distanceKm` (one decimal) to every place and sort nearest first.
 * Places without coordinates keep `distanceKm: null` and go last, by name.
 */
export function sortByDistance(places, origin) {
  const list = (Array.isArray(places) ? places : []).map((place) => {
    const point = parseCoordinates(place?.lat, place?.lng);
    const km = origin && point ? haversineKm(origin, point) : null;
    return { ...place, distanceKm: km == null ? null : Math.round(km * 10) / 10 };
  });
  return list.sort((a, b) => {
    if (a.distanceKm == null && b.distanceKm == null) {
      return String(a.name || "").localeCompare(String(b.name || ""));
    }
    if (a.distanceKm == null) return 1;
    if (b.distanceKm == null) return -1;
    return a.distanceKm - b.distanceKm;
  });
}
