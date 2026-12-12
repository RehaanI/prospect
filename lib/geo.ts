// Nominatim geocoding. Server only: their usage policy needs a real User-Agent
// and at most one request per second.
const NOMINATIM = "https://nominatim.openstreetmap.org";
const USER_AGENT = "SpotScore/0.1 (Seattle Build Day demo app)";

let queue: Promise<unknown> = Promise.resolve();
let lastCall = 0;

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastCall + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    return fn();
  });
  queue = run.catch(() => undefined);
  return run;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Geocoder returned ${res.status}`);
  return res.json();
}

export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export interface ReverseResult {
  address: string;
  neighborhood: string;
  county: string;
}

export async function reverseGeocode(lat: number, lon: number): Promise<ReverseResult> {
  const data = (await throttled(() =>
    getJson(`${NOMINATIM}/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=18`),
  )) as { address?: Record<string, string>; display_name?: string };
  const a = data.address ?? {};
  const street = [a.house_number, a.road].filter(Boolean).join(" ");
  const neighborhood = a.neighbourhood || a.suburb || a.quarter || a.city_district || "";
  const city = a.city || a.town || a.village || "";
  const address =
    [street, neighborhood, city].filter(Boolean).join(", ") ||
    data.display_name ||
    `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  return { address, neighborhood, county: a.county ?? "" };
}

export async function forwardGeocode(q: string): Promise<{ lat: number; lon: number; label: string } | null> {
  // Bias towards Seattle so "1st and Pike" resolves without the city name.
  const query = /seattle|\bwa\b|washington/i.test(q) ? q : `${q}, Seattle, WA`;
  const data = (await throttled(() =>
    getJson(`${NOMINATIM}/search?q=${encodeURIComponent(query)}&format=jsonv2&limit=1&countrycodes=us`),
  )) as { lat: string; lon: string; display_name: string }[];
  if (!Array.isArray(data) || data.length === 0) return null;
  return { lat: Number(data[0].lat), lon: Number(data[0].lon), label: data[0].display_name };
}
