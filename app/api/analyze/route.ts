import { cacheKey, readCache, readNearest, writeCache } from "@/lib/cache";
import { runPipeline } from "@/lib/pipeline";
import type { StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    lat?: unknown;
    lon?: unknown;
    businessType?: unknown;
    demo?: unknown;
  } | null;

  const lat = Number(body?.lat);
  const lon = Number(body?.lon);
  const businessType = typeof body?.businessType === "string" ? body.businessType.trim().slice(0, 60) : "";
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !businessType) {
    return Response.json({ error: "Send { lat, lon, businessType }." }, { status: 400 });
  }
  const demo = body?.demo === true;
  const key = cacheKey(lat, lon, businessType);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const log: StreamEvent[] = [];
      let open = true;
      const write = (event: string, data: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          open = false; // the browser went away; keep running so the result can still be cached
        }
      };
      const send = (event: string, data: unknown) => {
        log.push({ event, data });
        write(event, data);
      };

      try {
        if (demo) {
          const saved = (await readCache(key)) ?? (await readNearest(lat, lon, businessType));
          if (saved) {
            write("cached", { savedAt: saved.savedAt });
            for (const e of saved.events) write(e.event, e.data);
            return;
          }
        }
        const complete = await runPipeline({ lat, lon, businessType }, send);
        if (complete) await writeCache(key, log);
      } catch (err) {
        send("error", { message: err instanceof Error ? err.message : "Something went wrong. Try again." });
        send("done", { complete: false });
      } finally {
        if (open) controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
