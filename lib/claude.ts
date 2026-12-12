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

You are given web search results for one business. Work only from those results:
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
  timeoutMs: number;
}): Promise<CompetitorRead> {
  const images = input.images.length
    ? `\n\nImages found with the search (index: description):\n${input.images.map((im, i) => `${i}: ${im.description}`).join("\n")}`
    : "";
  const extracted = input.extracted
    ? `\n\nFuller text of ${input.extracted.url} (may be cut off):\n<page>\n${input.extracted.text}\n</page>`
    : "";
  return ask({
    model: FAST_MODEL,
    schema: CompetitorSchema,
    system: COMPETITOR_SYSTEM,
    user: `Business: ${input.name}\nLocation: ${input.neighborhood || "Seattle"}, Seattle, WA\nThe user wants to open: ${input.businessType}, ${input.distance} m away.\n\nSearch results:\n${formatResults(input.results)}${extracted}${images}`,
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
});
export type MomentumRead = z.infer<typeof MomentumSchema>;

const MOMENTUM_SYSTEM = `You summarise recent local news for someone deciding whether to open a small business at a specific spot in Seattle. They will see each point with its source link.

Work only from the news results provided:
- Return at most 4 bullets about things that change the outlook for this spot: new housing or offices, construction and road or transit work, businesses of the same kind opening or closing nearby, anything that brings or removes foot traffic.
- Skip results that are not about this neighbourhood or have no bearing on this business. Fewer bullets is fine. When nothing is relevant, return an empty list: every bullet is shown to the user as a piece of news with a source link, so never write a bullet to say that nothing was found or that the results were off-topic.
- The user message gives today's date. Skip one-off events that are already over (a parade or closure last summer tells the user nothing now); keep changes that are still in effect or still to come.
- Tag each bullet good, bad or neutral for this particular business. A competitor closing is good; a long street closure is bad.
- Each bullet's url is copied exactly from the result it came from.
- momentum is 50 when nothing notable is happening. Move it up or down only as far as the bullets justify.`;

export function readMomentum(input: {
  businessType: string;
  neighborhood: string;
  results: WebResult[];
  timeoutMs: number;
}): Promise<MomentumRead> {
  return ask({
    model: FAST_MODEL,
    schema: MomentumSchema,
    system: MOMENTUM_SYSTEM,
    user: `Today: ${new Date().toISOString().slice(0, 10)}\nNew business: ${input.businessType}\nNeighbourhood: ${input.neighborhood || "Seattle"}, Seattle, WA\n\nNews results:\n${formatResults(input.results)}`,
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

const VERDICT_SYSTEM = `You advise someone who is about to sign a lease for a small business at a specific spot in Seattle. You are given structured findings: nearby competitors with strengths and weaknesses drawn from live reviews, an estimate of how exposed the spot is to passers-by, and recent local news. The final location score is computed separately in code; your part is the gap score, the verdict and the advice.

- gap (0-100) is how much room the existing competitors leave. Many strong, well-liked competitors with few weaknesses means a low gap. Few competitors, weak ones, or clear things nobody nearby does well means a high gap. No competitors at all is a high gap only if the surroundings suggest demand exists.
- verdict is two plain sentences a first-time owner would understand: what this spot is like, and whether it is worth pursuing.
- Give 3 "how to win here" moves. Each one answers a specific weakness of a named competitor from the input, or a pattern across several (hours, price, seating, speed, quality). The weakness you quote must be the one the move actually answers, and the competitor must be one that has that weakness in the input: a move about staying open late cites a competitor's closing time, not its slow service. Use only weaknesses and facts that appear in the input; do not add outside knowledge about these businesses. If the input has fewer than 3 usable weaknesses, give fewer moves rather than inventing one.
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
