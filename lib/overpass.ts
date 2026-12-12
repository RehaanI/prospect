// OpenStreetMap data via Overpass: where competitors are, and what surrounds the pin.
import { haversine } from "./geo";
import type { Competitor, ExposureCounts } from "./types";

// Public instances, in order of preference. They go down often, so more than one is needed.
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];
const USER_AGENT = "SpotScore/0.1 (Seattle Build Day demo app)";

export const COMPETITOR_RADIUS = 800;
export const WIDE_RADIUS = 1500;
export const EXPOSURE_RADIUS = 400;
export const MAX_COMPETITORS = 8;

export type OsmTag = [key: string, value: string];

interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const TYPE_TABLE: { match: RegExp; tags: OsmTag[] }[] = [
  { match: /coffee|caf[eé]|espresso|tea ?house/, tags: [["amenity", "cafe"], ["shop", "coffee"]] },
  { match: /baker|pastry|patisserie/, tags: [["shop", "bakery"]] },
  { match: /\bbar\b|\bpub\b|tavern|brewery|taproom/, tags: [["amenity", "bar"], ["amenity", "pub"]] },
  { match: /gym|fitness|crossfit/, tags: [["leisure", "fitness_centre"]] },
  { match: /salon|hairdresser|barber|hair/, tags: [["shop", "hairdresser"]] },
  { match: /restaurant|diner|eatery|bistro/, tags: [["amenity", "restaurant"]] },
];

/** Hardcoded mapping for common business types. Returns null when the type is not in the table. */
export function tagsForType(businessType: string): OsmTag[] | null {
  const t = businessType.toLowerCase();
  return TYPE_TABLE.find((row) => row.match.test(t))?.tags ?? null;
}

/** Tags from any other source (Claude) must pass this before they go into a query. */
export function isSafeTag([k, v]: OsmTag): boolean {
  return /^[a-z][a-z_:]{0,40}$/.test(k) && /^[a-z0-9][a-z0-9_]{0,40}$/.test(v);
}

async function post(endpoint: string, query: string, signal: AbortSignal, timeoutMs: number): Promise<OsmElement[]> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
  });
  if (!res.ok) throw new Error(`Overpass returned ${res.status}`);
  // A broken instance can answer 200 with an HTML error page; json() rejects that.
  const json = (await res.json()) as { elements?: OsmElement[] };
  if (!Array.isArray(json.elements)) throw new Error("Overpass returned no data");
  return json.elements;
}

/**
 * Ask the main instance first. If it has not answered within a few seconds, or has failed,
 * ask the others as well and take whichever answers first.
 */
let lastGood: string | null = null;

async function runQuery(query: string, timeoutMs = 20000): Promise<OsmElement[]> {
  const done = new AbortController();
  let failFirst: () => void = () => undefined;
  const firstFailed = new Promise<void>((r) => (failFirst = r));

  // Start with whichever instance answered last time.
  const order = [...ENDPOINTS].sort((a, b) => Number(b === lastGood) - Number(a === lastGood));

  const attempts = order.map(async (endpoint, i) => {
    if (i > 0) {
      await Promise.race([firstFailed, new Promise((r) => setTimeout(r, 2500))]);
      if (done.signal.aborted) throw new Error("not needed");
    }
    try {
      const elements = await post(endpoint, query, done.signal, timeoutMs);
      lastGood = endpoint;
      return elements;
    } catch (err) {
      if (i === 0) failFirst();
      throw err;
    }
  });

  try {
    return await Promise.any(attempts);
  } catch {
    throw new Error("Map data is unavailable right now: the public OpenStreetMap servers are not responding. Try again in a minute.");
  } finally {
    done.abort();
  }
}

const position = (el: OsmElement) =>
  el.lat != null && el.lon != null ? { lat: el.lat, lon: el.lon } : el.center ?? null;

const competitorLines = (tags: OsmTag[], radius: number, lat: number, lon: number) =>
  tags.map(([k, v]) => `  nwr(around:${radius},${lat},${lon})[${k}=${v}];`).join("\n");

/** Street address and website from the map tags, when present. */
function identifiers(tags: Record<string, string>): { street?: string; website?: string } {
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const raw = tags.website ?? tags["contact:website"] ?? "";
  const website = /^https?:\/\//i.test(raw) ? raw : raw ? `https://${raw}` : "";
  return { ...(tags["addr:street"] ? { street } : {}), ...(website ? { website } : {}) };
}

function toCompetitors(elements: OsmElement[], tags: OsmTag[], lat: number, lon: number, radius: number) {
  const matches = elements
    .filter((el) => el.tags?.name && tags.some(([k, v]) => el.tags?.[k] === v))
    .map((el) => {
      const pos = position(el);
      if (!pos) return null;
      return {
        id: `${el.type}/${el.id}`,
        name: el.tags!.name,
        lat: pos.lat,
        lon: pos.lon,
        distance: Math.round(haversine(lat, lon, pos.lat, pos.lon)),
        ...identifiers(el.tags!),
      } satisfies Competitor;
    })
    .filter((c): c is Competitor => c !== null && c.distance <= radius)
    .sort((a, b) => a.distance - b.distance);

  // The same shop is often mapped twice (a node and a building outline).
  const unique: Competitor[] = [];
  for (const c of matches) {
    const dup = unique.some(
      (u) => u.name.toLowerCase() === c.name.toLowerCase() && haversine(u.lat, u.lon, c.lat, c.lon) < 40,
    );
    if (!dup) unique.push(c);
  }
  return { items: unique.slice(0, MAX_COMPETITORS), totalFound: unique.length };
}

function countExposure(elements: OsmElement[], lat: number, lon: number): ExposureCounts {
  const counts: ExposureCounts = {
    busStops: 0,
    railStations: 0,
    offices: 0,
    officeBuildings: 0,
    campusesHospitals: 0,
    apartmentBuildings: 0,
    shops: 0,
    foodPlaces: 0,
  };
  for (const el of elements) {
    const pos = position(el);
    if (!el.tags || !pos || haversine(lat, lon, pos.lat, pos.lon) > EXPOSURE_RADIUS) continue;
    const group = exposureGroup(el.tags);
    if (group) counts[group]++;
  }
  return counts;
}

/** Which surroundings count an element adds to. Each element counts once, in the first group it fits. */
function exposureGroup(t: Record<string, string>): keyof ExposureCounts | null {
  if (t.highway === "bus_stop") return "busStops";
  if (/^(station|tram_stop)$/.test(t.railway ?? "")) return "railStations";
  if (/^(university|college|school|hospital|library)$/.test(t.amenity ?? "") || t.building === "university")
    return "campusesHospitals";
  if (/^(restaurant|bar|fast_food)$/.test(t.amenity ?? "")) return "foodPlaces";
  if (t.shop) return "shops";
  if (t.building === "apartments") return "apartmentBuildings";
  if (t.office) return "offices";
  if (/^(office|commercial)$/.test(t.building ?? "")) return "officeBuildings";
  return null;
}

// ---------- City-wide queries, for the heat map ----------

/** Seattle city limits, roughly: south, west, north, east. */
export const SEATTLE_BBOX = { south: 47.495, west: -122.436, north: 47.735, east: -122.236 } as const;
const bbox = `[bbox:${SEATTLE_BBOX.south},${SEATTLE_BBOX.west},${SEATTLE_BBOX.north},${SEATTLE_BBOX.east}]`;

export interface CityPoint {
  lat: number;
  lon: number;
  group: keyof ExposureCounts;
}

/** Everything in Seattle that feeds the exposure estimate. One large request (about 15 seconds). */
export async function fetchCitySurroundings(): Promise<CityPoint[]> {
  const elements = await runQuery(
    `[out:json][timeout:90]${bbox};
(
  nwr[highway=bus_stop];
  nwr[railway~"^(station|tram_stop)$"];
  nwr[office];
  nwr[building~"^(office|commercial|apartments|university)$"];
  nwr[amenity~"^(university|college|school|hospital|library)$"];
  nwr[shop];
  nwr[amenity~"^(restaurant|bar|fast_food)$"];
);
out center tags qt;`,
    50000,
  );
  const points: CityPoint[] = [];
  for (const el of elements) {
    const pos = position(el);
    const group = el.tags ? exposureGroup(el.tags) : null;
    if (pos && group) points.push({ lat: pos.lat, lon: pos.lon, group });
  }
  return points;
}

/** Every named place of this kind in Seattle, with double-mapped shops removed. */
export async function fetchCityCompetitors(tags: OsmTag[]): Promise<{ lat: number; lon: number }[]> {
  const elements = await runQuery(
    `[out:json][timeout:60]${bbox};\n(\n${tags.map(([k, v]) => `  nwr[${k}=${v}];`).join("\n")}\n);\nout center tags qt;`,
    40000,
  );
  const seen = new Map<string, { lat: number; lon: number }[]>();
  const unique: { lat: number; lon: number }[] = [];
  for (const el of elements) {
    const pos = position(el);
    const name = el.tags?.name?.toLowerCase();
    if (!pos || !name) continue;
    const same = seen.get(name) ?? [];
    if (same.some((p) => haversine(p.lat, p.lon, pos.lat, pos.lon) < 40)) continue;
    same.push(pos);
    seen.set(name, same);
    unique.push(pos);
  }
  return unique;
}

export interface AreaResult {
  competitors: Competitor[];
  totalFound: number;
  radius: number;
  widened: boolean;
  counts: ExposureCounts;
}

/** One Overpass round trip for both competitors (800 m) and surroundings (400 m). */
export async function fetchArea(lat: number, lon: number, tags: OsmTag[]): Promise<AreaResult> {
  const r = EXPOSURE_RADIUS;
  const query = `[out:json][timeout:25];
(
${competitorLines(tags, COMPETITOR_RADIUS, lat, lon)}
  nwr(around:${r},${lat},${lon})[highway=bus_stop];
  nwr(around:${r},${lat},${lon})[railway~"^(station|tram_stop)$"];
  nwr(around:${r},${lat},${lon})[office];
  nwr(around:${r},${lat},${lon})[building~"^(office|commercial|apartments|university)$"];
  nwr(around:${r},${lat},${lon})[amenity~"^(university|college|school|hospital|library)$"];
  nwr(around:${r},${lat},${lon})[shop];
  nwr(around:${r},${lat},${lon})[amenity~"^(restaurant|bar|fast_food)$"];
);
out center tags;`;
  const elements = await runQuery(query);
  const counts = countExposure(elements, lat, lon);
  let found = toCompetitors(elements, tags, lat, lon, COMPETITOR_RADIUS);
  let radius = COMPETITOR_RADIUS;
  let widened = false;

  if (found.items.length === 0) {
    // Nothing within 800 m: look once at 1500 m. Zero is still a real finding.
    widened = true;
    radius = WIDE_RADIUS;
    try {
      const wide = await runQuery(
        `[out:json][timeout:25];\n(\n${competitorLines(tags, WIDE_RADIUS, lat, lon)}\n);\nout center tags;`,
      );
      found = toCompetitors(wide, tags, lat, lon, WIDE_RADIUS);
    } catch {
      // Keep the zero result from the first query.
    }
  }
  return { competitors: found.items, totalFound: found.totalFound, radius, widened, counts };
}
