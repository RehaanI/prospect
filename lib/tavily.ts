// Tavily is where everything about quality and change comes from: the map data only says
// where competitors are. Each call here follows one of four Tavily skills:
//   search   - advanced depth, 10 results, one focused query per question
//   entity   - identify the business first, then read the page that owns the fact
//   list     - several search angles, pulled into one deduplicated table
//   research - the /research endpoint, for a long cited report on demand
import { tavily, type TavilyClient } from "@tavily/core";

export interface WebResult {
  title: string;
  url: string;
  content: string;
  score: number;
  publishedDate?: string;
}

export interface WebImage {
  url: string;
  description: string;
}

let client: TavilyClient | null = null;

export function hasTavilyKey(): boolean {
  return Boolean(process.env.TAVILY_API_KEY);
}

function tv(): TavilyClient {
  if (!process.env.TAVILY_API_KEY) throw new Error("TAVILY_API_KEY is not set");
  client ??= tavily({ apiKey: process.env.TAVILY_API_KEY });
  return client;
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), Math.max(1, ms));
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

type RawResult = { title?: string; url: string; content?: string; score?: number; publishedDate?: string };

// Advanced search returns several passages per page; this keeps one result from crowding out the rest.
const MAX_PASSAGE = 1600;

const clean = (results: RawResult[] | undefined): WebResult[] =>
  (results ?? [])
    .filter((r) => r.url && r.content)
    .map((r) => ({
      title: r.title || r.url,
      url: r.url,
      content: (r.content ?? "").slice(0, MAX_PASSAGE),
      score: r.score ?? 0,
      publishedDate: r.publishedDate,
    }));

export interface SearchOptions {
  images?: boolean;
  topic?: "news" | "general";
  timeRange?: "month" | "year";
  maxResults?: number;
  label?: string;
}

/** tavily-search: advanced depth and 10 results unless told otherwise. */
export async function search(
  query: string,
  opts: SearchOptions = {},
): Promise<{ results: WebResult[]; images: WebImage[] }> {
  const res = await withTimeout(
    tv().search(query.slice(0, 390), {
      searchDepth: "advanced",
      maxResults: opts.maxResults ?? 10,
      ...(opts.topic ? { topic: opts.topic } : {}),
      ...(opts.timeRange ? { timeRange: opts.timeRange } : {}),
      ...(opts.images
        ? { includeImages: true, includeImageDescriptions: true, include_image_descriptions: true } // the SDK forwards unknown options as written
        : {}),
    }),
    14000,
    opts.label ?? "Search",
  );
  // Only images that come with a description can be checked against the business.
  const images = ((res.images ?? []) as (string | { url: string; description?: string })[])
    .map((img) => (typeof img === "string" ? { url: img, description: "" } : { url: img.url, description: img.description ?? "" }))
    .filter((img) => /^https:\/\//.test(img.url) && img.description)
    .slice(0, 5);
  return { results: clean(res.results as RawResult[]), images };
}

export async function searchNews(query: string): Promise<WebResult[]> {
  const run = (timeRange: "month" | "year") =>
    search(query, { topic: "news", timeRange, label: "News search" }).then((r) => r.results);
  const recent = await run("month");
  // Neighbourhood news is sparse; widen to the past year before giving up.
  return recent.length >= 2 ? recent : run("year");
}

/** Fuller page text for up to a few URLs in one call. Capped because pages run to tens of thousands of words. */
export async function extractPages(urls: string[], maxChars = 6000): Promise<{ url: string; text: string }[]> {
  if (urls.length === 0) return [];
  const res = await withTimeout(tv().extract(urls, { extractDepth: "basic", format: "markdown" }), 12000, "Extract");
  return ((res.results ?? []) as { url?: string; rawContent?: string; raw_content?: string }[])
    .map((r, i) => ({ url: r.url ?? urls[i], text: (r.rawContent ?? r.raw_content ?? "").slice(0, maxChars) }))
    .filter((p) => p.url && p.text);
}

// ---------- tavily-research: the /research endpoint ----------

export interface ResearchResult {
  status: "pending" | "completed" | "failed";
  content?: string;
  sources?: { title: string; url: string }[];
}

/** Starts a research job and returns its id. The report takes a minute or more, so it is polled. */
export async function startResearch(input: string): Promise<string> {
  const res = (await withTimeout(
    tv().research(input, { model: "mini", citationFormat: "numbered" }),
    25000,
    "Research",
  )) as { requestId?: string; request_id?: string };
  const id = res.requestId ?? res.request_id;
  if (!id) throw new Error("Tavily did not start the research");
  return id;
}

export async function getResearch(id: string): Promise<ResearchResult> {
  const res = (await withTimeout(tv().getResearch(id), 20000, "Research")) as {
    status?: string;
    content?: unknown;
    sources?: { title?: string; url?: string }[];
  };
  const status = (res.status ?? "").toLowerCase();
  if (status === "failed" || status === "error" || status === "cancelled") return { status: "failed" };
  if (status !== "completed") return { status: "pending" };
  return {
    status: "completed",
    content: typeof res.content === "string" ? res.content : JSON.stringify(res.content ?? ""),
    sources: (res.sources ?? [])
      .filter((s): s is { title?: string; url: string } => typeof s.url === "string" && /^https?:\/\//.test(s.url))
      .map((s) => ({ title: s.title || s.url, url: s.url })),
  };
}
