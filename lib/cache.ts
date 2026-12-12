// Finished analyses, saved as the list of stream events that produced them.
// ?demo=1 replays one instantly instead of running the pipeline.
import { promises as fs } from "node:fs";
import path from "node:path";
import type { StreamEvent } from "./types";

const FILE = path.join(process.cwd(), "data", "cache.json");

interface Entry {
  savedAt: string;
  events: StreamEvent[];
}

export function cacheKey(lat: number, lon: number, businessType: string): string {
  return `${lat.toFixed(4)},${lon.toFixed(4)},${businessType.trim().toLowerCase()}`;
}

async function readAll(): Promise<Record<string, Entry>> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8")) as Record<string, Entry>;
  } catch {
    return {};
  }
}

export async function readCache(key: string): Promise<Entry | null> {
  return (await readAll())[key] ?? null;
}

/** Demo mode: a click never lands on the exact cached pin, so accept the closest saved run nearby. */
export async function readNearest(
  lat: number,
  lon: number,
  businessType: string,
  maxMeters = 150,
): Promise<Entry | null> {
  const type = businessType.trim().toLowerCase();
  let best: { entry: Entry; d: number } | null = null;
  for (const [key, entry] of Object.entries(await readAll())) {
    const [kLat, kLon, ...rest] = key.split(",");
    if (rest.join(",") !== type) continue;
    const d = Math.hypot((Number(kLat) - lat) * 111_320, (Number(kLon) - lon) * 74_500);
    if (d <= maxMeters && (!best || d < best.d)) best = { entry, d };
  }
  return best?.entry ?? null;
}

let writing: Promise<void> = Promise.resolve();

export function writeCache(key: string, events: StreamEvent[]): Promise<void> {
  writing = writing.then(async () => {
    try {
      const all = await readAll();
      all[key] = { savedAt: new Date().toISOString(), events };
      await fs.writeFile(FILE, JSON.stringify(all, null, 1));
    } catch {
      // Read-only filesystem (for example on Vercel): the run still succeeded, it is just not saved.
    }
  });
  return writing;
}
