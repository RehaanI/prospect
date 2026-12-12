import { forwardGeocode } from "@/lib/geo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { q?: unknown } | null;
  const q = typeof body?.q === "string" ? body.q.trim().slice(0, 200) : "";
  if (!q) return Response.json({ error: "Enter an address." }, { status: 400 });
  try {
    const hit = await forwardGeocode(q);
    if (!hit) return Response.json({ error: "We could not find that address. Try a street address such as 1400 E Pike St, or click the map." }, { status: 404 });
    return Response.json(hit);
  } catch {
    return Response.json({ error: "The address lookup is not responding. Click the map to drop a pin instead." }, { status: 502 });
  }
}
