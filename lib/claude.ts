// Claude reads what Tavily found and returns sub-scores and evidence as JSON.
// It never picks a final score: lib/scoring.ts does that.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { WebResult } from "./tavily";

const FAST_MODEL = "claude-haiku-5-5";
const VERDICT_MODEL = "claude-sonnet-5-5";

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());

export function isAuthError(err: unknown): boolean {
  return (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError ||
    /authentication|api[_ ]key|apiKey|authToken/i.test((err as Error)?.message ?? "")
  );
}

async function ask<T extends z.ZodType>(opts: {
  model: string;
  schema: T;
  system: string;
  user: string;
  effort?: "low" | "medium" | "high";
  timeoutMs: number;
  maxTokens?: number;
}): Promise<z.infer<T>> {
  const res = await anthropic().messages.parse(
    {
      model: opts.model,
      max_tokens: opts.maxTokens ?? 4000,
      system: opts.system,
      messages: [{ role: "user", content: opts.user }],
      output_config: { format: zodOutputFormat(opts.schema), effort: opts.effort ?? "low" },
    },
    { timeout: Math.max(1000, opts.timeoutMs), maxRetries: 1 },
  );
  if (res.stop_reason === "refusal") throw new Error("Claude declined this request");
  if (!res.parsed_output) throw new Error("Claude returned no structured output");
  return res.parsed_output as z.infer<T>;
}

const formatResults = (results: WebResult[]) =>
  results
    .map(
      (r, i) =>
        `<result index="${i + 1}">\n<url>${r.url}</url>\n<title>${r.title}</title>${
          r.publishedDate ? `\n<published>${r.publishedDate}</published>` : ""
        }\n<content>${r.content}</content>\n</result>`,
    )
    .join("\n");

// ---------- Step D: one competitor ----------

const CompetitorSchema = z.object({
  identified_by: z
    .string()
    .nullable()
    .describe(
      'The second identifier that confirms which business this is, copied as it appears in a result or the page: a street address ("310 E Pike St"), its own domain ("victrolacoffee.com") or the neighbourhood. Null if you cannot tell it apart from another business of the same name',
    ),
  useful_results: z.number().describe("How many of the results are about this exact business"),
  sentiment: z.number().describe("0-100. Overall customer sentiment in the results; 50 is mixed or unknown"),
  rating: z.number().nullable().describe("Star rating out of 5 exactly as stated in a result, otherwise null"),
  buzz: z.enum(["low", "medium", "high"]).describe("How much people write about this place"),
  strengths: z.array(z.string()).describe("Up to 3 short phrases"),
  weaknesses: z.array(z.string()).describe("Up to 3 short phrases"),
  hours_note: z.string().nullable().describe('The one fact about opening hours that matters most to a rival, in 6 words or fewer, e.g. "closes 3pm" or "closed Mon-Tue". Null if not stated'),
  evidence: z.array(z.object({ claim: z.string(), url: z.string() })),
  confidence: z.enum(["low", "medium", "high"]),
  photo_index: z
    .number()
    .nullable()
    .describe("Index of the image that shows this business (storefront first, otherwise interior or products), or null"),
});
export type CompetitorRead = z.infer<typeof CompetitorSchema>;

const COMPETITOR_SYSTEM = `You help someone who is about to open a small business judge how strong one nearby competitor is. They will see your output next to source links and will decide where to sign a lease partly on it, so an unsupported claim is worse than no claim.

You are given web search results for one business, and sometimes the text of its own website. Work only from that material.

Identify the business before anything else. A name is not an identity: other shops share names, and chains have many branches. You have the right one only when a second identifier agrees with the name: its street address, its own website domain, or its neighbourhood, as stated in a result or on the page. The user message lists the identifiers already known from the map. Put the one that matched in identified_by. If the material mixes two businesses and you cannot tell which is this one, return null for identified_by and 0 for useful_results: a profile that mixes two businesses is worse than none.

Then fill the profile:
- For facts the business publishes about itself (hours, what it sells), its own website comes first. Reviews and write-ups are the source for how customers feel.
- Use only results that are clearly about this business at this location. Other branches, businesses with a similar name, and generic listicles that do not discuss it do not count. Report how many results you used in useful_results.
- sentiment is your 0-100 read of how customers feel about it in these results.
- rating is a star rating out of 5 only if a result states one. If none does, return null. Never estimate one.
- Each strength and each weakness is a short, concrete phrase a shop owner could act on ("slow service at weekend peak", "closes at 3pm"), and each one needs a matching entry in evidence: its claim repeats the strength or weakness word for word, and its url is copied exactly from the result it came from. Points without a matching evidence entry are discarded.
- If nothing supports a strength or weakness, return an empty list.
- Set confidence to "low" when fewer than 2 results are useful.
- You may also be given a numbered list of image descriptions. The chosen image is shown to the user as a photo of this business, so pick one only when its description clearly shows this business: prefer the storefront or street view, then the interior, then its products. Logos, maps, menus as text, other businesses and generic stock photos do not qualify. If none qualifies, return null for photo_index.`;

export function readCompetitor(input: {
  name: string;
  businessType: string;
  neighborhood: string;
  distance: number;
  results: WebResult[];
  images: { description: string }[];
  extracted: { url: string; text: string } | null;
  known: { street?: string; website?: string };
  timeoutMs: number;
}): Promise<CompetitorRead> {
  const images = input.images.length
    ? `\n\nImages found with the search (index: description):\n${input.images.map((im, i) => `${i}: ${im.description}`).join("\n")}`
    : "";
  const extracted = input.extracted
    ? `\n\nText of the business's own website, ${input.extracted.url} (may be cut off):\n<page>\n${input.extracted.text}\n</page>`
    : "";
  return ask({
    model: FAST_MODEL,
    schema: CompetitorSchema,
    system: COMPETITOR_SYSTEM,
    user: `Business: ${input.name}\nLocation: ${input.neighborhood || "Seattle"}, Seattle, WA\nKnown from the map: street address ${input.known.street ?? "not mapped"}; website ${input.known.website ?? "not mapped"}.\nThe user wants to open: ${input.businessType}, ${input.distance} m away.\n\nSearch results:\n${formatResults(input.results)}${extracted}${images}`,
    timeoutMs: input.timeoutMs,
  });
}

// ---------- Step E: momentum ----------

const MomentumSchema = z.object({
  bullets: z.array(
    z.object({
      text: z.string().describe("One plain sentence on what is happening"),
      tag: z.enum(["good", "bad", "neutral"]).describe("Effect on the user's new business"),
      url: z.string(),
    }),
  ),
  momentum: z.number().describe("0-100. 50 means nothing notable; above 50 the area is improving for this business"),
  wants: z
    .array(z.object({ text: z.string().describe("One plain sentence on what people say is missing"), url: z.string() }))
    .describe("Up to 3 things residents say this neighbourhood lacks or wants. Empty when the results say nothing clear"),
});
export type MomentumRead = z.infer<typeof MomentumSchema>;

const MOMENTUM_SYSTEM = `You summarise recent local news for someone deciding whether to open a small business at a specific spot in Seattle. They will see each point with its source link.

Work only from the news results provided:
- Return at most 4 bullets about things that change the outlook for this spot: new housing or offices, construction and road or transit work, businesses of the same kind opening or closing nearby, anything that brings or removes foot traffic.
- Skip results that are not about this neighbourhood or have no bearing on this business. Fewer bullets is fine. When nothing is relevant, return an empty list: every bullet is shown to the user as a piece of news with a source link, so never write a bullet to say that nothing was found or that the results were off-topic.
- The user message gives today's date. Skip one-off events that are already over (a parade or closure last summer tells the user nothing now); keep changes that are still in effect or still to come.
- Tag each bullet good, bad or neutral for this particular business. A competitor closing is good; a long street closure is bad.
- Each bullet's url is copied exactly from the result it came from.
- momentum is 50 when nothing notable is happening. Move it up or down only as far as the bullets justify. It comes from the news bullets alone.
- You may also be given a second set of results: what residents and local writers say the neighbourhood lacks. From those, return up to 3 wants that matter to someone opening this business (for example "nowhere to get coffee after 6pm"). Each is one plain sentence with the url copied exactly from the result it came from. Only report what a result actually says about this neighbourhood, not a different one; return an empty list when nothing is clear.`;

export function readMomentum(input: {
  businessType: string;
  neighborhood: string;
  results: WebResult[];
  residentResults: WebResult[];
  timeoutMs: number;
}): Promise<MomentumRead> {
  return ask({
    model: FAST_MODEL,
    schema: MomentumSchema,
    system: MOMENTUM_SYSTEM,
    user: `Today: ${new Date().toISOString().slice(0, 10)}\nNew business: ${input.businessType}\nNeighbourhood: ${input.neighborhood || "Seattle"}, Seattle, WA\n\nNews results:\n${input.results.length ? formatResults(input.results) : "None found."}\n\nWhat residents say the area lacks:\n${input.residentResults.length ? formatResults(input.residentResults) : "None found."}`,
    timeoutMs: input.timeoutMs,
  });
}

// ---------- List: businesses that opened, are opening, or closed ----------

const OpeningsSchema = z.object({
  rows: z.array(
    z.object({
      name: z.string().describe("The business name alone, as the page writes it. No address or note in brackets"),
      status: z.enum(["opened", "opening", "closed"]),
      date: z.string().nullable().describe('When, as the page states it ("March 2026", "early 2027"). Null if no page says'),
      address: z.string().nullable().describe("Street address as the page states it. Null if no page gives one"),
      url: z.string().describe("Copied exactly from the result or page this row came from"),
    }),
  ),
});
export type OpeningsRead = z.infer<typeof OpeningsSchema>;

const OPENINGS_SYSTEM = `You build a table of local businesses from web search results, for someone deciding whether to open a business of the same kind nearby. Each row is shown to them with a link to the page it came from.

The inclusion rule is in the user message. A business gets a row only when it matches every part of it: the right kind of business, in or directly next to the named neighbourhood, and opened, announced or closed within the dates given.

- Pull every matching name off pages that are themselves lists (opening and closing round-ups).
- One row per business. If two results describe the same business, write one row and keep the fuller details.
- status is "opened" if it is already open, "opening" if it is announced or under construction, "closed" if it has closed or announced its closing.
- name, date and address are what a page states. Leave date or address null when no page states it. Never guess an address from a neighbourhood.
- url is copied exactly from the result or page the row came from. Rows without one are discarded.
- A row needs a sign of when: a date inside the range, or wording such as "new", "just opened", "coming soon" or "has closed" on a page published inside it. A business with a page but no sign that it opened or closed in the range does not get a row.
- Long-established businesses with no opening or closing news do not belong. Neither do businesses of another kind, or ones in other parts of the city.
- Return at most the number of rows asked for, the most relevant first. An empty table is a valid answer: it is not complete either way, only what these results show.`;

export function readOpenings(input: {
  businessType: string;
  neighborhood: string;
  cap: number;
  results: WebResult[];
  pages: { url: string; text: string }[];
  timeoutMs: number;
}): Promise<OpeningsRead> {
  const today = new Date();
  const since = new Date(today);
  since.setFullYear(today.getFullYear() - 1);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const pages = input.pages
    .map((p) => `<page>\n<url>${p.url}</url>\n<text>${p.text}</text>\n</page>`)
    .join("\n");
  return ask({
    model: FAST_MODEL,
    schema: OpeningsSchema,
    system: OPENINGS_SYSTEM,
    user: `Today: ${iso(today)}\nInclusion rule: a ${input.businessType}, or a business that competes directly with one, in or directly next to ${input.neighborhood || "this part of Seattle"}, Seattle, WA, that opened on or after ${iso(since)}, is announced to open, or closed on or after ${iso(since)}.\nAt most ${input.cap} rows.\n\nSearch results:\n${formatResults(input.results)}${pages ? `\n\nFuller text of the best list pages (may be cut off):\n${pages}` : ""}`,
    timeoutMs: input.timeoutMs,
  });
}

// ---------- Step F: verdict ----------

const VerdictSchema = z.object({
  gap: z.number().describe("0-100. How much unmet demand a new entrant could capture here"),
  gap_reasons: z.array(z.string()).describe("2-3 short reasons for the gap score"),
  verdict: z.string().describe("Exactly two plain sentences"),
  moves: z.array(
    z.object({
      move: z.string().describe("One concrete thing to do, in one sentence"),
      competitor: z.string().describe("Name of the competitor whose weakness this exploits, exactly as given"),
      weakness: z.string().describe("The weakness from the input that this move answers"),
    }),
  ),
  risks: z.array(z.string()).describe("Exactly 2 short risks"),
});
export type VerdictRead = z.infer<typeof VerdictSchema>;

const VERDICT_SYSTEM = `You advise someone who is about to sign a lease for a small business at a specific spot in Seattle. You are given structured findings: nearby competitors with strengths and weaknesses drawn from live reviews, an estimate of how exposed the spot is to passers-by, recent local news, a table of similar businesses that recently opened, are about to open or closed nearby, and what residents say the area lacks. The final location score is computed separately in code; your part is the gap score, the verdict and the advice.

- gap (0-100) is how much room the existing competitors leave. Many strong, well-liked competitors with few weaknesses means a low gap. Few competitors, weak ones, or clear things nobody nearby does well means a high gap. No competitors at all is a high gap only if the surroundings suggest demand exists.
- verdict is two plain sentences a first-time owner would understand: what this spot is like, and whether it is worth pursuing.
- Give 3 "how to win here" moves. Each one answers a specific weakness of a named competitor from the input, or a pattern across several (hours, price, seating, speed, quality). The weakness you quote must be the one the move actually answers, and the competitor must be one that has that weakness in the input: a move about staying open late cites a competitor's closing time, not its slow service. Use only weaknesses and facts that appear in the input; do not add outside knowledge about these businesses. If the input has fewer than 3 usable weaknesses, give fewer moves rather than inventing one.
- A similar business about to open nearby narrows the gap; one that closed may mean an opening or a warning, so say which only if the input supports it. What residents say is missing can widen the gap when it matches this business.
- Competitors marked "not_profiled" were not researched; like those with no data, they tell you nothing about quality.
- Give 2 risks grounded in the input.
- Competitors marked as having no data tell you nothing about quality. Do not describe them as weak or strong.
Write plainly. No hype.`;

export function writeVerdict(input: { summary: unknown; timeoutMs: number }): Promise<VerdictRead> {
  return ask({
    model: VERDICT_MODEL,
    schema: VerdictSchema,
    system: VERDICT_SYSTEM,
    user: `Findings for this spot, as JSON:\n${JSON.stringify(input.summary, null, 1)}`,
    effort: "medium",
    timeoutMs: input.timeoutMs,
  });
}

// ---------- Step B fallback: OSM tags for an unlisted business type ----------

const TagsSchema = z.object({
  tags: z.array(z.object({ key: z.string(), value: z.string() })),
});

export async function suggestOsmTags(businessType: string): Promise<[string, string][]> {
  const out = await ask({
    model: FAST_MODEL,
    schema: TagsSchema,
    system:
      "You map a type of local business to the OpenStreetMap tags used for places of that kind, so that direct competitors can be found on the map. Return 1 to 3 key/value pairs using standard lowercase OSM tagging (for example shop=florist, amenity=pharmacy, leisure=fitness_centre). If the text is not a kind of business, return an empty list.",
    user: `Business type: ${businessType}`,
    timeoutMs: 10000,
    maxTokens: 1000,
  });
  return out.tags.map((t) => [t.key.trim().toLowerCase(), t.value.trim().toLowerCase()]);
}
