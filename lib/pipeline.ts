// The analysis run behind POST /api/analyze. Emits events as results arrive.
// One failed call never fails the run: that item is marked "no data" and the rest continues.
import { isAuthError, readCompetitor, readMomentum, suggestOsmTags, writeVerdict } from "./claude";
import { reverseGeocode } from "./geo";
import { fetchArea, isSafeTag, tagsForType, EXPOSURE_RADIUS, type OsmTag } from "./overpass";
import {
  ASSUMED_STRENGTH,
  competitionScore,
  exposureScore,
  locationScore,
  proximityFactor,
  strengthScore,
  threatScore,
} from "./scoring";
import { extractPage, hasTavilyKey, searchNews, searchReviews, withTimeout } from "./tavily";
import type {
  Competitor,
  CompetitorScore,
  CompetitorsPayload,
  ExposurePayload,
  MomentumPayload,
  Site,
  VerdictPayload,
} from "./types";

const BUDGET_MS = 58_000;
const VERDICT_RESERVE_MS = 14_000;

type Send = (event: string, data: unknown) => void;

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const hostTitle = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export async function resolveTags(businessType: string): Promise<OsmTag[]> {
  const known = tagsForType(businessType);
  if (known) return known;
  let suggested: OsmTag[] = [];
  try {
    suggested = (await suggestOsmTags(businessType)).filter(isSafeTag).slice(0, 3);
  } catch {
    // fall through to the error below
  }
  if (suggested.length === 0) {
    throw new Error(
      `We could not match "${businessType}" to places on the map. Try a common type such as coffee shop, bakery, bar, gym, salon or restaurant.`,
    );
  }
  return suggested;
}

function noData(c: Competitor, reason: string): CompetitorScore {
  return {
    id: c.id,
    status: "no_data",
    reason,
    strength: null,
    proximity: proximityFactor(c.distance),
    threat: threatScore(ASSUMED_STRENGTH, c.distance),
    assumed: true,
  };
}

/** Returns true when a complete result (including Claude's verdict) was produced. */
export async function runPipeline(
  input: { lat: number; lon: number; businessType: string },
  send: Send,
): Promise<boolean> {
  const started = Date.now();
  const left = () => BUDGET_MS - (Date.now() - started);
  const { lat, lon, businessType } = input;

  // ---- Step A: site ----
  const tagsPromise = resolveTags(businessType);
  tagsPromise.catch(() => undefined);
  let address = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  let neighborhood = "";
  try {
    const geo = await reverseGeocode(lat, lon);
    if (geo.county && !/king/i.test(geo.county)) {
      send("error", { message: "That pin is outside King County. SpotScore only covers the Seattle area." });
      send("done", { complete: false });
      return false;
    }
    address = geo.address;
    neighborhood = geo.neighborhood;
  } catch {
    // The address is a nicety; carry on with coordinates.
  }
  const site: Site = { lat, lon, address, neighborhood, businessType };
  send("site", site);

  // ---- Steps B and C: competitors and surroundings ----
  const tags = await tagsPromise;
  const area = await fetchArea(lat, lon, tags);
  const competitors = area.competitors;
  send("competitors", {
    items: competitors,
    radius: area.radius,
    widened: area.widened,
    totalFound: area.totalFound,
  } satisfies CompetitorsPayload);

  const exp = exposureScore(area.counts);
  const exposure: ExposurePayload = { score: exp.score, parts: exp.parts, counts: area.counts, radius: EXPOSURE_RADIUS };
  send("exposure", exposure);

  if (!hasTavilyKey()) {
    send("error", {
      message:
        "Competitors and exposure are from live map data. To score them, add TAVILY_API_KEY and ANTHROPIC_API_KEY to .env.local and restart the server.",
    });
    send("done", { complete: false });
    return false;
  }

  // ---- Step D: competitor intel, all in parallel ----
  const scores = new Map<string, CompetitorScore>();
  let authFailed = false;

  const scoreOne = async (c: Competitor, deep: boolean): Promise<CompetitorScore> => {
    try {
      const { results, images } = await searchReviews(c.name, neighborhood);
      if (results.length === 0) return noData(c, "No web results found");

      let extracted: { url: string; text: string } | null = null;
      if (deep) {
        const best = [...results].sort((a, b) => b.score - a.score)[0];
        try {
          const text = await extractPage(best.url);
          if (text) extracted = { url: best.url, text };
        } catch {
          // Search snippets are enough to go on.
        }
      }

      const read = await readCompetitor({
        name: c.name,
        businessType,
        neighborhood,
        distance: c.distance,
        results,
        images,
        extracted,
        timeoutMs: Math.min(30_000, left() - VERDICT_RESERVE_MS),
      });

      // Keep only evidence that points at a page we actually gave Claude.
      const known = new Map(results.map((r) => [r.url, r.title]));
      const evidence = read.evidence.filter((e) => known.has(e.url));
      if (read.useful_results < 1) return noData(c, "Search results were not about this business");

      const confidence = read.useful_results < 2 || evidence.length === 0 ? "low" : read.confidence;
      const sentiment = Math.round(clamp(read.sentiment));
      const rating = read.rating != null && read.rating >= 1 && read.rating <= 5 ? read.rating : null;
      const strength = strengthScore({ sentiment, rating, buzz: read.buzz });
      // A strength or weakness is only shown if it can be tied to a source.
      const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
      const link = (points: string[]) =>
        points
          .map((text) => {
            const n = norm(text);
            const hit = evidence.find((e) => {
              const c = norm(e.claim);
              return c === n || c.includes(n) || n.includes(c);
            });
            return hit ? { claim: text, url: hit.url } : null;
          })
          .filter((p): p is { claim: string; url: string } => p !== null)
          .slice(0, 3);
      const cited = new Set(evidence.map((e) => e.url));
      const picked = read.photo_index != null ? images[Math.round(read.photo_index)] : undefined;
      return {
        photo: picked ? { url: picked.url, description: picked.description } : null,
        id: c.id,
        status: "scored",
        strength,
        proximity: proximityFactor(c.distance),
        threat: threatScore(strength, c.distance),
        assumed: false,
        sentiment,
        rating,
        buzz: read.buzz,
        strengths: link(read.strengths),
        weaknesses: link(read.weaknesses),
        hoursNote: read.hours_note,
        evidence,
        confidence,
        sources: results
          .filter((r) => cited.has(r.url))
          .map((r) => ({ title: r.title || hostTitle(r.url), url: r.url })),
      };
    } catch (err) {
      if (isAuthError(err)) authFailed = true;
      return noData(c, "Could not read reviews for this one");
    }
  };

  const competitorTasks = competitors.map((c, i) =>
    scoreOne(c, i < 3).then((s) => {
      if (scores.has(c.id)) return;
      scores.set(c.id, s);
      send("competitor_score", s);
    }),
  );

  // ---- Step E: momentum, alongside step D ----
  let momentum: MomentumPayload | null = null;
  const place = neighborhood || "Seattle";
  const momentumTask = (async () => {
    const [dev, biz] = await Promise.allSettled([
      searchNews(`${place} Seattle new development OR apartments OR construction OR light rail`),
      searchNews(`${place} Seattle ${businessType} opening OR closing`),
    ]);
    const seen = new Set<string>();
    const results = [dev, biz]
      .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
      .filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)));
    if (dev.status === "rejected" && biz.status === "rejected") throw dev.reason;
    if (results.length === 0) return { score: 50, bullets: [], unavailable: false } satisfies MomentumPayload;

    const read = await readMomentum({
      businessType,
      neighborhood,
      results,
      timeoutMs: Math.min(30_000, left() - VERDICT_RESERVE_MS),
    });
    const urls = new Set(results.map((r) => r.url));
    const bullets = read.bullets.filter((b) => urls.has(b.url)).slice(0, 4);
    return {
      score: bullets.length === 0 ? 50 : Math.round(clamp(read.momentum)),
      bullets,
      unavailable: false,
    } satisfies MomentumPayload;
  })()
    .catch((err): MomentumPayload => {
      if (isAuthError(err)) authFailed = true;
      return { score: 50, bullets: [], unavailable: true };
    })
    .then((m) => {
      if (momentum) return;
      momentum = m;
      send("momentum", m);
    });

  await Promise.race([Promise.allSettled([...competitorTasks, momentumTask]), sleep(left() - VERDICT_RESERVE_MS)]);

  // Anything still running is out of time: report what we have.
  for (const c of competitors) {
    if (scores.has(c.id)) continue;
    const s = noData(c, "Ran out of time");
    scores.set(c.id, s);
    send("competitor_score", s);
  }
  if (!momentum) {
    momentum = { score: 50, bullets: [], unavailable: true };
    send("momentum", momentum);
  }
  const finalMomentum: MomentumPayload = momentum;

  // ---- Step F: verdict ----
  const all = competitors.map((c) => ({ c, s: scores.get(c.id)! }));
  const competition = competitionScore(all.map(({ s }) => s.threat));
  const assumedCount = all.filter(({ s }) => s.assumed).length;

  let read: Awaited<ReturnType<typeof writeVerdict>> | null = null;
  if (left() > 4000) {
    try {
      const timeoutMs = left() - 1500;
      read = await withTimeout(
        writeVerdict({
          timeoutMs,
          summary: {
            business_type: businessType,
            site: { address, neighborhood },
            search_radius_m: area.radius,
            competitors: all.map(({ c, s }) =>
              s.status === "scored"
                ? {
                    name: c.name,
                    distance_m: c.distance,
                    strength: s.strength,
                    threat: s.threat,
                    confidence: s.confidence,
                    rating: s.rating,
                    hours_note: s.hoursNote,
                    strengths: s.strengths?.map((p) => p.claim),
                    weaknesses: s.weaknesses?.map((p) => p.claim),
                  }
                : { name: c.name, distance_m: c.distance, data: "none" },
            ),
            more_competitors_not_analysed: Math.max(0, area.totalFound - competitors.length),
            exposure_estimate: { score: exposure.score, within_m: exposure.radius, counts: exposure.counts },
            whats_coming: finalMomentum.bullets.map((b) => ({ text: b.text, effect: b.tag })),
          },
        }),
        timeoutMs,
        "Verdict",
      );
    } catch (err) {
      if (isAuthError(err)) authFailed = true;
    }
  }

  const names = new Map(competitors.map((c) => [c.name.toLowerCase(), c.name]));
  const gap = read ? Math.round(clamp(read.gap)) : 50;
  const verdict: VerdictPayload = {
    gap,
    gapAssumed: !read,
    gapReasons: read?.gap_reasons.slice(0, 3) ?? [],
    verdict: read?.verdict ?? null,
    // A move must name a competitor we actually found.
    moves: (read?.moves ?? [])
      .filter((m) => names.has(m.competitor.trim().toLowerCase()))
      .slice(0, 3)
      .map((m) => ({ ...m, competitor: names.get(m.competitor.trim().toLowerCase())! })),
    risks: read?.risks.slice(0, 2) ?? [],
    competition: { score: competition.score, sumThreats: competition.sumThreats, count: all.length, assumedCount },
    location: locationScore({
      exposure: exposure.score,
      competition: competition.score,
      gap,
      momentum: finalMomentum.score,
    }),
  };
  send("verdict", verdict);

  if (authFailed) {
    send("error", {
      message:
        "Claude could not be reached with the current credentials. Check ANTHROPIC_API_KEY in .env.local and restart the server.",
    });
  }
  const complete = Boolean(read) && !authFailed;
  send("done", { complete, ms: Date.now() - started });
  return complete;
}
