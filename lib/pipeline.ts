// The analysis run behind POST /api/analyze. Emits events as results arrive.
// One failed call never fails the run: that item is marked "no data" and the rest continues.
import { isAuthError, readCompetitor, readMomentum, readOpenings, suggestOsmTags, writeVerdict } from "./claude";
import { forwardGeocode, haversine, reverseGeocode } from "./geo";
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
import { extractPages, hasTavilyKey, search, searchNews, withTimeout, type WebResult } from "./tavily";
import type {
  Competitor,
  CompetitorScore,
  CompetitorsPayload,
  ExposurePayload,
  MomentumPayload,
  OpeningRow,
  OpeningsPayload,
  Site,
  VerdictPayload,
} from "./types";

const BUDGET_MS = 58_000;
const VERDICT_RESERVE_MS = 14_000;
/** Only the highest-threat rivals get a full profile. */
const PROFILE_CAP = 5;
/** Most rows the openings and closings table will hold. */
const LIST_CAP = 8;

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

// Sites that write about many businesses. A result on one of these is a lead, never the business's own page.
const DIRECTORIES =
  /(^|\.)(yelp|tripadvisor|facebook|instagram|google|doordash|ubereats|grubhub|postmates|seamless|foursquare|reddit|eater|seattlemet|thestranger|seattletimes|opentable|resy|mapquest|yellowpages|restaurantji|wanderlog|toasttab|linkedin|tiktok|twitter|x|youtube|wikipedia|nextdoor|menupix|allmenus|untappd|pinterest|medium|substack|blogspot|wordpress|theinfatuation|timeout|thrillist|king5|komonews|kuow|capitolhillseattle|myballard|westseattleblog|patch|bbb|chamberofcommerce|classpass|mindbodyonline|booksy|vagaro|groupon|apple|bing|waze|zomato|beanhunter|roadtrippers|atlasobscura|visitseattle|seattle)\.[a-z.]+$/i;
const GENERIC_WORDS = new Set(
  "the and of a at coffee cafe caffe espresso roasters roasting bakery bakehouse bar pub tavern grill kitchen restaurant shop store salon barber studio gym fitness seattle company co".split(" "),
);

/** The business's own website among the results: a host that carries its name and is not a directory. */
function ownSite(name: string, results: WebResult[]): string | undefined {
  const words = name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w));
  if (words.length === 0) return undefined;
  const key = words.sort((a, b) => b.length - a.length)[0];
  for (const r of [...results].sort((a, b) => b.score - a.score)) {
    try {
      const u = new URL(r.url);
      const host = u.hostname.replace(/^www\./, "");
      if (DIRECTORIES.test(host)) continue;
      if (host.split(".")[0].replace(/[^a-z0-9]/g, "").includes(key)) return `${u.protocol}//${u.hostname}/`;
    } catch {
      // Not a URL we can read; skip it.
    }
  }
  return undefined;
}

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

  // ---- Step D (tavily-entity): a profile for each of the highest-threat rivals ----
  // Strength is unknown until a profile exists, so the starting threat is the assumed
  // average strength times proximity. The top of that ranking gets profiled.
  const scores = new Map<string, CompetitorScore>();
  let authFailed = false;
  const hood = neighborhood || "";

  const profileOne = async (c: Competitor): Promise<CompetitorScore> => {
    try {
      // 1. Identify the business: search the name with where it is and what it is.
      const first = await search(`"${c.name}" ${hood} Seattle ${businessType}`, { images: true, label: "Entity search" });
      const site = c.website ?? ownSite(c.name, first.results);
      // 2. Every later search carries a stable identifier, and the business's own page is read in full.
      const identifier = c.street ?? (site ? hostTitle(site) : hood);
      const [more, page] = await Promise.allSettled([
        search(`"${c.name}" ${identifier} Seattle reviews`, { label: "Review search" }),
        site ? extractPages([site]) : Promise.resolve([]),
      ]);
      const seenUrls = new Set<string>();
      const results = [...first.results, ...(more.status === "fulfilled" ? more.value.results : [])].filter((r) =>
        seenUrls.has(r.url) ? false : (seenUrls.add(r.url), true),
      );
      const extracted = page.status === "fulfilled" && page.value[0] ? page.value[0] : null;
      if (results.length === 0 && !extracted) return noData(c, "No web results found");
      const images = first.images;

      const read = await readCompetitor({
        name: c.name,
        businessType,
        neighborhood,
        distance: c.distance,
        results,
        images,
        extracted,
        known: { street: c.street, website: c.website },
        timeoutMs: Math.min(30_000, left() - VERDICT_RESERVE_MS),
      });

      // Keep only evidence that points at a page we actually gave Claude.
      const known = new Map(results.map((r) => [r.url, r.title]));
      if (extracted) known.set(extracted.url, `${c.name}: own website`);
      const evidence = read.evidence.filter((e) => known.has(e.url));
      if (!read.identified_by || read.useful_results < 1)
        return noData(c, "Could not tell this business apart from others with the same name");

      // The identifier has to appear in what was read, or in what the map already says.
      const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const material = flat(
        [...results.flatMap((r) => [r.title, r.url, r.content]), extracted?.url, extracted?.text, c.street, c.website, neighborhood]
          .filter(Boolean)
          .join(" "),
      );
      const identified = material.includes(flat(read.identified_by));

      const confidence = !identified || read.useful_results < 2 || evidence.length === 0 ? "low" : read.confidence;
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
        identifiedBy: identified ? read.identified_by : null,
        website: extracted?.url ?? null,
        sources: [...known].filter(([url]) => cited.has(url)).map(([url, title]) => ({ title: title || hostTitle(url), url })),
      };
    } catch (err) {
      if (isAuthError(err)) authFailed = true;
      return noData(c, "Could not read about this one");
    }
  };

  const ranked = [...competitors].sort(
    (a, b) => threatScore(ASSUMED_STRENGTH, b.distance) - threatScore(ASSUMED_STRENGTH, a.distance) || a.distance - b.distance,
  );
  const profiled = new Set(ranked.slice(0, PROFILE_CAP).map((c) => c.id));
  for (const c of competitors) {
    if (profiled.has(c.id)) continue;
    const s: CompetitorScore = {
      ...noData(c, `Not profiled: only the ${PROFILE_CAP} highest-threat rivals get a full profile`),
      skipped: true,
    };
    scores.set(c.id, s);
    send("competitor_score", s);
  }

  const competitorTasks = competitors
    .filter((c) => profiled.has(c.id))
    .map((c) =>
      profileOne(c).then((s) => {
        if (scores.has(c.id)) return;
        scores.set(c.id, s);
        send("competitor_score", s);
      }),
    );

  // ---- Step L (tavily-list): what opened, is opening, or closed nearby ----
  let openings: OpeningsPayload | null = null;
  let listClosed = false;
  const emitOpenings = (o: OpeningsPayload) => {
    if (listClosed) return;
    openings = o;
    send("openings", o);
  };
  const place = neighborhood || "Seattle";
  const listTask = (async () => {
    // Several angles: the category, closings, announcements, and round-up pages that are themselves lists.
    const angles = [
      `new ${businessType} opening ${place} Seattle`,
      `${businessType} closed OR closing ${place} Seattle`,
      `${place} Seattle ${businessType} "coming soon" OR "now open" OR "grand opening"`,
      `Seattle ${businessType} openings and closings ${new Date().getFullYear()} ${place} list`,
    ];
    const found = await Promise.allSettled(
      angles.map((q) => search(q, { timeRange: "year", maxResults: 8, label: "List search" })),
    );
    if (found.every((f) => f.status === "rejected")) throw (found[0] as PromiseRejectedResult).reason;
    const seenUrls = new Set<string>();
    const results = found
      .flatMap((f) => (f.status === "fulfilled" ? f.value.results : []))
      .filter((r) => (seenUrls.has(r.url) ? false : (seenUrls.add(r.url), true)));
    const base = { cap: LIST_CAP, angles, unavailable: false };
    if (results.length === 0) return emitOpenings({ ...base, rows: [], stop: "exhausted", merged: 0 });

    // Pull names off pages that are themselves lists: read the two best in full.
    let pages: { url: string; text: string }[] = [];
    try {
      pages = await extractPages([...results].sort((a, b) => b.score - a.score).slice(0, 2).map((r) => r.url));
    } catch {
      // The search passages are enough to go on.
    }
    const read = await readOpenings({
      businessType,
      neighborhood,
      cap: LIST_CAP,
      results,
      pages,
      timeoutMs: Math.min(30_000, left() - VERDICT_RESERVE_MS),
    });

    // One row per business: merge by name and keep the fuller row. A row needs its source page.
    const urls = new Set([...results.map((r) => r.url), ...pages.map((p) => p.url)]);
    const byName = new Map<string, OpeningRow>();
    let merged = 0;
    const filled = (r: OpeningRow) => Number(Boolean(r.date)) + Number(Boolean(r.address));
    for (const r of read.rows) {
      const name = r.name.trim();
      if (!name || !urls.has(r.url)) continue;
      const row: OpeningRow = {
        name: name.slice(0, 80),
        status: r.status,
        date: r.date?.trim().slice(0, 40) || null,
        address: r.address?.trim().slice(0, 120) || null,
        url: r.url,
      };
      const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
      const kept = byName.get(key);
      if (!kept) byName.set(key, row);
      else {
        merged += 1;
        const [full, other] = filled(row) > filled(kept) ? [row, kept] : [kept, row];
        byName.set(key, { ...full, date: full.date ?? other.date, address: full.address ?? other.address });
      }
    }
    const rows = [...byName.values()].slice(0, LIST_CAP);
    const payload: OpeningsPayload = { ...base, rows, stop: byName.size >= LIST_CAP ? "cap" : "exhausted", merged };
    emitOpenings(payload);

    // A row with an address gets a pin, if the address really is near this spot.
    let pinned = false;
    for (const row of rows) {
      if (!row.address || listClosed || left() < VERDICT_RESERVE_MS + 2500) continue;
      try {
        const hit = await forwardGeocode(row.address);
        if (hit && haversine(lat, lon, hit.lat, hit.lon) <= 3000) {
          row.lat = hit.lat;
          row.lon = hit.lon;
          pinned = true;
        }
      } catch {
        // No pin for this row; it stays in the table.
      }
    }
    if (pinned) emitOpenings({ ...payload, rows: [...rows] });
  })().catch((err) => {
    if (isAuthError(err)) authFailed = true;
    if (!openings) emitOpenings({ rows: [], cap: LIST_CAP, stop: "exhausted", angles: [], merged: 0, unavailable: true });
  });

  // ---- Step E (tavily-search): local news, and what residents say is missing ----
  let momentum: MomentumPayload | null = null;
  const momentumTask = (async () => {
    const [dev, biz, lacks] = await Promise.allSettled([
      searchNews(`${place} Seattle new development OR apartments OR construction OR light rail`),
      searchNews(`${place} Seattle ${businessType} opening OR closing`),
      search(`${place} Seattle neighborhood needs OR lacks OR "wish there was" ${businessType}`, {
        timeRange: "year", // an old complaint may long since have been answered
        label: "Residents search",
      }),
    ]);
    const seen = new Set<string>();
    const results = [dev, biz]
      .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
      .filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)));
    const residentResults = lacks.status === "fulfilled" ? lacks.value.results : [];
    if (dev.status === "rejected" && biz.status === "rejected" && lacks.status === "rejected") throw dev.reason;
    if (results.length === 0 && residentResults.length === 0)
      return { score: 50, bullets: [], wants: [], unavailable: false } satisfies MomentumPayload;

    const read = await readMomentum({
      businessType,
      neighborhood,
      results,
      residentResults,
      timeoutMs: Math.min(30_000, left() - VERDICT_RESERVE_MS),
    });
    const urls = new Set(results.map((r) => r.url));
    const residentUrls = new Set(residentResults.map((r) => r.url));
    const bullets = read.bullets.filter((b) => urls.has(b.url)).slice(0, 4);
    return {
      score: bullets.length === 0 ? 50 : Math.round(clamp(read.momentum)),
      bullets,
      // A want is only shown with the page that says it.
      wants: read.wants.filter((w) => residentUrls.has(w.url)).slice(0, 3).map((w) => ({ claim: w.text, url: w.url })),
      unavailable: dev.status === "rejected" && biz.status === "rejected",
    } satisfies MomentumPayload;
  })()
    .catch((err): MomentumPayload => {
      if (isAuthError(err)) authFailed = true;
      return { score: 50, bullets: [], wants: [], unavailable: true };
    })
    .then((m) => {
      if (momentum) return;
      momentum = m;
      send("momentum", m);
    });

  await Promise.race([
    Promise.allSettled([...competitorTasks, momentumTask, listTask]),
    sleep(left() - VERDICT_RESERVE_MS),
  ]);

  // Anything still running is out of time: report what we have.
  for (const c of competitors) {
    if (scores.has(c.id)) continue;
    const s = noData(c, "Ran out of time");
    scores.set(c.id, s);
    send("competitor_score", s);
  }
  if (!momentum) {
    momentum = { score: 50, bullets: [], wants: [], unavailable: true };
    send("momentum", momentum);
  }
  if (!openings) emitOpenings({ rows: [], cap: LIST_CAP, stop: "exhausted", angles: [], merged: 0, unavailable: true });
  listClosed = true;
  const finalMomentum: MomentumPayload = momentum;
  const finalOpenings = openings as OpeningsPayload | null;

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
                : { name: c.name, distance_m: c.distance, data: s.skipped ? "not_profiled" : "none" },
            ),
            more_competitors_not_analysed: Math.max(0, area.totalFound - competitors.length),
            exposure_estimate: { score: exposure.score, within_m: exposure.radius, counts: exposure.counts },
            whats_coming: finalMomentum.bullets.map((b) => ({ text: b.text, effect: b.tag })),
            similar_businesses_opened_opening_or_closed: (finalOpenings?.rows ?? []).map((r) => ({
              name: r.name,
              status: r.status,
              date: r.date,
            })),
            residents_say_missing: (finalMomentum.wants ?? []).map((w) => w.claim),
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
