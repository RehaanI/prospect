import { buildHeatmap } from "@/lib/heatmap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { businessType?: unknown } | null;
  const businessType = typeof body?.businessType === "string" ? body.businessType.trim().slice(0, 60) : "";
  if (!businessType) return Response.json({ error: "First say what you want to open." }, { status: 400 });
  try {
    return Response.json(await buildHeatmap(businessType));
  } catch (err) {
    const message = err instanceof Error ? err.message : "The city map could not be built. Try again in a minute.";
    return Response.json({ error: message }, { status: 502 });
  }
}
