// A quick, map-only look at the whole city: where is the street busy and the field uncrowded?
// It uses the same formulas as a full scan, but reads no reviews and no news, so it is a
// starting point for where to scan, not a verdict.
import { promises as fs } from "node:fs";
import path from "node:path";
import { haversine, reverseGeocode } from "./geo";
import {
  COMPETITOR_RADIUS,
  EXPOSURE_RADIUS,
  SEATTLE_BBOX,
  fetchCityCompetitors,
  fetchCitySurroundings,
  type CityPoint,
} from "./overpass";
import { resolveTags } from "./pipeline";
import { ASSUMED_STRENGTH, WEIGHTS, competitionScore, exposureScore, threatScore } from "./scoring";
import type { ExposureCounts, HeatPayload, HeatSpot } from "./types";

const CELL_M = 400;
const LAT_STEP = CELL_M / 111_320;
const LON_STEP = CELL_M / (111_320 * Math.cos((47.615 * Math.PI) / 180));
const ROWS = Math.ceil((SEATTLE_BBOX.north - SEATTLE_BBOX.south) / LAT_STEP);
const COLS = Math.ceil((SEATTLE_BBOX.east - SEATTLE_BBOX.west) / LON_STEP);

/** A best spot needs somewhere to rent: at least this many shops or places to eat within 400 m. */
const MIN_STOREFRONTS = 5;
/** Best spots are kept this far apart so the three are different parts of town. */
const MIN_APART_M = 1500;

const CITY_FILE = path.join(process.cwd(), "data", "city-points.json");
const CITY_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

// ---------- A grid index, so each cell only looks at nearby points ----------

const rowOf = (lat: number) => Math.floor((SEATTLE_BBOX.north - lat) / LAT_STEP);
const colOf = (lon: number) => Math.floor((lon - SEATTLE_BBOX.west) / LON_STEP);

function bucket<T extends { lat: number; lon: number }>(points: T[]): Map<number, T[]> {
  const grid = new Map<number, T[]>();
  for (const p of points) {
    const key = rowOf(p.lat) * 1000 + colOf(p.lon);
    const list = grid.get(key);
    if (list) list.push(p);
    else grid.set(key, [p]);
  }
  return grid;
}

function* near<T>(grid: Map<number, T[]>, row: number, col: number, reach: number): Generator<T> {
  for (let r = row - reach; r <= row + reach; r++)
    for (let c = col - reach; c <= col + reach; c++) {
      const list = grid.get(r * 1000 + c);
      if (list) yield* list;
    }
}

// ---------- City surroundings: fetched once, then kept on disk ----------

let cityMemo: Promise<CityPoint[]> | null = null;

async function citySurroundings(): Promise<CityPoint[]> {
  try {
    const saved = JSON.parse(await fs.readFile(CITY_FILE, "utf8")) as { savedAt: string; points: CityPoint[] };
    if (Date.now() - Date.parse(saved.savedAt) < CITY_MAX_AGE_MS && saved.points.length > 0) return saved.points;
  } catch {
    // not saved yet
  }
  const points = await fetchCitySurroundings();
  try {
    await fs.writeFile(CITY_FILE, JSON.stringify({ savedAt: new Date().toISOString(), points }));
  } catch {
    // read-only filesystem: it is fetched again next time
  }
  return points;
}

const heatMemo = new Map<string, Promise<HeatPayload>>();

/** The heat map for one kind of business. Kept in memory, so asking twice is instant. */
export function buildHeatmap(businessType: string): Promise<HeatPayload> {
  const key = businessType.trim().toLowerCase();
  let job = heatMemo.get(key);
  if (!job) {
    job = compute(businessType.trim());
    heatMemo.set(key, job);
    job.catch(() => heatMemo.delete(key)); // a failure is not remembered
  }
  return job;
}

async function compute(businessType: string): Promise<HeatPayload> {
  const tags = await resolveTags(businessType);
  cityMemo ??= citySurroundings();
  cityMemo.catch(() => (cityMemo = null));
  const [surroundings, rivals] = await Promise.all([cityMemo, fetchCityCompetitors(tags)]);

  const aroundGrid = bucket(surroundings);
  const rivalGrid = bucket(rivals);

  const cells: number[] = new Array(ROWS * COLS).fill(0);
  const candidates: (Omit<HeatSpot, "address" | "neighborhood"> & { storefronts: number })[] = [];

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const lat = SEATTLE_BBOX.north - (row + 0.5) * LAT_STEP;
      const lon = SEATTLE_BBOX.west + (col + 0.5) * LON_STEP;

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
      for (const p of near(aroundGrid, row, col, 1))
        if (haversine(lat, lon, p.lat, p.lon) <= EXPOSURE_RADIUS) counts[p.group]++;
      const exposure = exposureScore(counts).score;
      if (exposure === 0) continue; // water, parks, empty land: left blank

      // No reviews are read here, so every rival counts at the assumed average strength.
      const threats: number[] = [];
      for (const p of near(rivalGrid, row, col, 2)) {
        const d = haversine(lat, lon, p.lat, p.lon);
        if (d <= COMPETITOR_RADIUS) threats.push(threatScore(ASSUMED_STRENGTH, d));
      }
      const competition = competitionScore(threats).score;

      // The same weights as a full scan, using only the two parts the map can supply.
      const score = Math.round(
        (WEIGHTS.exposure * exposure + WEIGHTS.competition * competition) / (WEIGHTS.exposure + WEIGHTS.competition),
      );
      cells[row * COLS + col] = score;
      candidates.push({
        lat,
        lon,
        score,
        exposure,
        competition,
        rivals: threats.length,
        storefronts: counts.shops + counts.foodPlaces,
      });
    }
  }

  // The three best cells that have storefronts, each in a different part of town.
  candidates.sort((a, b) => b.score - a.score || b.exposure - a.exposure);
  const picked: typeof candidates = [];
  for (const c of candidates) {
    if (c.storefronts < MIN_STOREFRONTS) continue;
    if (picked.some((p) => haversine(p.lat, p.lon, c.lat, c.lon) < MIN_APART_M)) continue;
    picked.push(c);
    if (picked.length === 3) break;
  }

  const top: HeatSpot[] = [];
  for (const c of picked) {
    // Move the marker from the middle of the cell onto the nearest real storefront.
    let spot = { lat: c.lat, lon: c.lon };
    let best = Infinity;
    for (const p of near(aroundGrid, rowOf(c.lat), colOf(c.lon), 1)) {
      if (p.group !== "shops" && p.group !== "foodPlaces") continue;
      const d = haversine(c.lat, c.lon, p.lat, p.lon);
      if (d < best) [best, spot] = [d, { lat: p.lat, lon: p.lon }];
    }
    let address = `${spot.lat.toFixed(5)}, ${spot.lon.toFixed(5)}`;
    let neighborhood = "";
    try {
      const geo = await reverseGeocode(spot.lat, spot.lon);
      address = geo.address;
      neighborhood = geo.neighborhood;
    } catch {
      // the name is a nicety
    }
    const { storefronts: _unused, ...rest } = c;
    void _unused;
    top.push({ ...rest, ...spot, address, neighborhood });
  }

  return {
    businessType,
    bounds: [
      [SEATTLE_BBOX.north - ROWS * LAT_STEP, SEATTLE_BBOX.west],
      [SEATTLE_BBOX.north, SEATTLE_BBOX.west + COLS * LON_STEP],
    ],
    rows: ROWS,
    cols: COLS,
    cells,
    top,
    rivalsInCity: rivals.length,
  };
}
