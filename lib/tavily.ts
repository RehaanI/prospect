// Tavily is where everything about quality and change comes from:
// the map data only says where competitors are.
import { tavily, type TavilyClient } from "@tavily/core";

export interface WebResult {
  title: string;
  url: string;
  content: string;
  score: number;
  publishedDate?: string;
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

const clean = (results: RawResult[] | undefined): WebResult[] =>
  (results ?? [])
    .filter((r) => r.url && r.content)
    .map((r) => ({
      title: r.title || r.url,
      url: r.url,
      content: r.content ?? "",
      score: r.score ?? 0,
      publishedDate: r.publishedDate,
    }));

export interface WebImage {
  url: string;
  description: string;
}

export async function searchReviews(
  name: string,
  neighborhood: string,
): Promise<{ results: WebResult[]; images: WebImage[] }> {
  const place = [neighborhood, "Seattle"].filter(Boolean).join(" ");
  const res = await withTimeout(
    tv().search(`"${name}" ${place} reviews`, {
      searchDepth: "advanced",
      maxResults: 5,
      includeImages: true,
      includeImageDescriptions: true,
      include_image_descriptions: true, // the SDK forwards unknown options as written
    }),
    15000,
    "Review search",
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
    withTimeout(
      tv().search(query, { topic: "news", timeRange, maxResults: 5, searchDepth: "basic" }),
      12000,
      "News search",
    ).then((res) => clean(res.results as RawResult[]));
  const recent = await run("month");
  // Neighbourhood news is sparse; widen to the past year before giving up.
  return recent.length >= 2 ? recent : run("year");
}

/** Fuller page text for one URL. Capped because review pages run to tens of thousands of words. */
export async function extractPage(url: string, maxChars = 8000): Promise<string | null> {
  const res = await withTimeout(tv().extract([url], { extractDepth: "basic", format: "markdown" }), 12000, "Extract");
  const first = (res.results?.[0] ?? null) as { rawContent?: string; raw_content?: string } | null;
  const text = first?.rawContent ?? first?.raw_content ?? "";
  return text ? text.slice(0, maxChars) : null;
}
