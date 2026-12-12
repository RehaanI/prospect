// tavily-research: a long, cited report on one spot. It is slow, so it only runs when asked:
// POST starts the job (or returns a saved report), GET checks on it.
import { cacheKey, readCache, writeCache } from "@/lib/cache";
import { getResearch, hasTavilyKey, startResearch } from "@/lib/tavily";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface Report {
  content: string;
  sources: { title: string; url: string }[];
}

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const reportKey = (lat: number, lon: number, businessType: string) => `research:${cacheKey(lat, lon, businessType)}`;

async function saved(key: string): Promise<Report | null> {
  const entry = await readCache(key);
  const data = entry?.events.find((e) => e.event === "research")?.data as Report | undefined;
  return data?.content && data.sources?.length ? data : null;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const lat = Number(body?.lat);
  const lon = Number(body?.lon);
  const businessType = line(body?.businessType, 60);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !businessType) {
    return Response.json({ error: "Send { lat, lon, businessType }." }, { status: 400 });
  }
  const key = reportKey(lat, lon, businessType);
  const report = await saved(key);
  if (report) return Response.json({ status: "completed", ...report });
  if (!hasTavilyKey()) {
    return Response.json({ error: "Add TAVILY_API_KEY to .env.local and restart the server to write reports." }, { status: 503 });
  }

  const address = line(body?.address, 160) || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  const neighborhood = line(body?.neighborhood, 60);
  const rivals = (Array.isArray(body?.rivals) ? body.rivals : []).map((r) => line(r, 60)).filter(Boolean).slice(0, 8);
  const area = neighborhood ? `the ${neighborhood} neighbourhood of Seattle, WA` : "Seattle, WA";
  const today = new Date().toISOString().slice(0, 10);

  // A clear goal, what is already known, the limits, and the shape of the answer.
  const input = `Research whether ${address}, in ${area}, is a good place to open a new ${businessType}, as of ${today}. The reader is a first-time owner deciding whether to sign a lease there.

Cover these in order:
1. Competition: the ${businessType} businesses within about 800 metres, and what customers say about them.${rivals.length ? ` Already known from the map: ${rivals.join("; ")}.` : ""}
2. Demand: who lives, works and passes through this part of ${neighborhood || "the city"}, and what residents say is missing.
3. What is changing: new housing, offices, transit and street works, and similar businesses that opened, were announced or closed in the last 12 months.
4. Costs: published rents and vacancy for small retail space here.
5. The main risks for this business at this spot.

Limits: stay with this neighbourhood and the streets next to it. Prefer sources from the last 12 months. Give a source for every claim and leave out anything you cannot source. Say plainly when something could not be found.

Write a short report in plain language with a heading for each part and a two-sentence summary first.`;

  try {
    return Response.json({ status: "pending", id: await startResearch(input), key });
  } catch (err) {
    const message = err instanceof Error ? err.message : "The report could not be started. Try again.";
    return Response.json({ error: message }, { status: 502 });
  }
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const id = params.get("id") ?? "";
  const key = params.get("key") ?? "";
  if (!/^[\w-]{6,80}$/.test(id)) return Response.json({ error: "Unknown report." }, { status: 400 });
  try {
    const res = await getResearch(id);
    if (res.status !== "completed") return Response.json({ status: res.status });
    const report: Report = { content: res.content ?? "", sources: res.sources ?? [] };
    if (key.startsWith("research:") && report.content && report.sources.length) {
      await writeCache(key, [{ event: "research", data: report }]);
    }
    return Response.json({ status: "completed", ...report });
  } catch (err) {
    const message = err instanceof Error ? err.message : "The report could not be read. Try again.";
    return Response.json({ error: message }, { status: 502 });
  }
}
