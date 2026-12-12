"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BestSpots,
  CompetitorCard,
  CompetitorList,
  ExposureBlock,
  MomentumBlock,
  ScoreBlock,
  SourcesBlock,
  Steps,
  VerdictBlock,
} from "@/components/Results";
import {
  CoffeeIcon,
  CupcakeIcon,
  DumbbellIcon,
  FlameIcon,
  ForkIcon,
  GlassIcon,
  PinIcon,
  ScissorsIcon,
  SonarIcon,
  SoundIcon,
  Submarine,
  WarningIcon,
} from "@/components/icons";
import { Dots } from "@/components/ui";
import { chime, loadMuted, setMuted, unlock } from "@/lib/sound";
import type { HeatPayload } from "@/lib/types";
import { scanInBackground, useAnalysis, type AnalysisState } from "@/lib/useAnalysis";

const MapView = dynamic(() => import("@/components/MapView"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-[#0f2029]" />,
});

const KINDS = [
  { value: "coffee shop", label: "Coffee", icon: <CoffeeIcon size={18} /> },
  { value: "bakery", label: "Bakery", icon: <CupcakeIcon size={18} /> },
  { value: "restaurant", label: "Food", icon: <ForkIcon size={18} /> },
  { value: "bar", label: "Bar", icon: <GlassIcon size={18} /> },
  { value: "gym", label: "Gym", icon: <DumbbellIcon size={18} /> },
  { value: "salon", label: "Salon", icon: <ScissorsIcon size={18} /> },
];

const LEGEND = [
  { color: "bg-threat-high", label: "Tough" },
  { color: "bg-threat-mid", label: "Medium" },
  { color: "bg-threat-low", label: "Easy" },
  { color: "bg-faint", label: "Not sure" },
];

export default function Home() {
  const { state, analyze, load } = useAnalysis();
  const [address, setAddress] = useState("");
  const [businessType, setBusinessType] = useState("coffee shop");
  const [formError, setFormError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const [muted, setMutedState] = useState(false);
  const [heat, setHeat] = useState<HeatPayload | null>(null);
  const [heatShown, setHeatShown] = useState(false);
  const [heatLoading, setHeatLoading] = useState(false);
  const [heatError, setHeatError] = useState<string | null>(null);
  // Full results for the best areas, worked out ahead of time so opening one is instant.
  const [prescans, setPrescans] = useState<Record<string, AnalysisState | "loading" | "failed">>({});
  const [instant, setInstant] = useState(false);

  useEffect(() => setMutedState(loadMuted()), []);

  // Two notes when a scan finishes with an answer.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && state.status === "done" && state.verdict) chime();
    wasRunning.current = state.status === "running";
  }, [state.status, state.verdict]);

  const running = state.status === "running";
  const type = businessType.trim();

  const run = useCallback(
    (lat: number, lon: number) => {
      if (!type) {
        setFormError("First say what you want to open.");
        return;
      }
      setFormError(null);
      setSelectedId(null);
      setHeatShown(false); // the sonar takes over the map
      setInstant(false);
      unlock(); // sound is only allowed once the user has tapped
      analyze(lat, lon, type);
    },
    [analyze, type],
  );

  // A heat map belongs to one kind of business: picking another clears it.
  useEffect(() => {
    setHeat((h) => (h && h.businessType.toLowerCase() !== type.toLowerCase() ? null : h));
    setHeatError(null);
  }, [type]);

  // As soon as the best areas are known, scan each one fully in the background.
  useEffect(() => {
    if (!heat) {
      setPrescans({});
      return;
    }
    const ac = new AbortController();
    setPrescans(Object.fromEntries(heat.top.map((t) => [`${t.lat},${t.lon}`, "loading" as const])));
    heat.top.forEach(async (t, i) => {
      const key = `${t.lat},${t.lon}`;
      await new Promise((r) => setTimeout(r, i * 1500)); // a small stagger, to be gentle on the map servers
      if (ac.signal.aborted) return;
      try {
        const done = await scanInBackground(t.lat, t.lon, heat.businessType, ac.signal);
        if (!ac.signal.aborted) setPrescans((p) => ({ ...p, [key]: done.verdict ? done : "failed" }));
      } catch {
        if (!ac.signal.aborted) setPrescans((p) => ({ ...p, [key]: "failed" }));
      }
    });
    return () => ac.abort();
  }, [heat]);

  /** Opens a best area: the finished result if there is one, otherwise a normal scan. */
  function openSpot(lat: number, lon: number) {
    const saved = prescans[`${lat},${lon}`];
    if (saved === "loading") return; // nearly there: the card shows it is getting ready
    if (!saved || saved === "failed") return run(lat, lon);
    setFormError(null);
    setSelectedId(null);
    setHeatShown(false);
    setInstant(true);
    load(saved);
  }

  async function showHeat() {
    if (!type) {
      setHeatError("First say what you want to open.");
      return;
    }
    if (heat) {
      setHeatShown(true);
      return;
    }
    setHeatLoading(true);
    setHeatError(null);
    try {
      const res = await fetch("/api/heatmap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessType: type }),
      });
      const data = (await res.json()) as HeatPayload & { error?: string };
      if (!res.ok || data.error) throw new Error(data.error ?? "The city map could not be built.");
      setHeat(data);
      setHeatShown(true);
    } catch (err) {
      setHeatError(err instanceof Error ? err.message : "The city map could not be built.");
    } finally {
      setHeatLoading(false);
    }
  }

  // Show the resolved address in the box once the server knows it.
  useEffect(() => {
    if (state.site) setAddress(state.site.address);
  }, [state.site]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = address.trim();
    // Same address as the current pin: just scan it again (the kind of shop may have changed).
    if (state.pin && (!q || q === state.site?.address)) return run(state.pin.lat, state.pin.lon);
    if (!q) {
      setFormError("Type an address, or tap the map to drop your pin.");
      return;
    }
    setLocating(true);
    setFormError(null);
    try {
      const res = await fetch("/api/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q }),
      });
      const data = (await res.json()) as { lat?: number; lon?: number; error?: string };
      if (!res.ok || data.lat == null || data.lon == null) throw new Error(data.error ?? "We could not look up that address.");
      run(data.lat, data.lon);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "We could not look up that address.");
    } finally {
      setLocating(false);
    }
  }

  const competitors = state.competitors?.items ?? [];
  const selected = competitors.find((c) => c.id === selectedId && revealed.has(c.id)) ?? null;
  const started = state.status !== "idle";
  const busy = running || locating;

  return (
    <main className="flex min-h-dvh flex-col md:h-dvh md:flex-row">
      <aside className="order-2 w-full shrink-0 bg-paper md:order-1 md:w-[432px] md:overflow-y-auto">
        <div className="stack space-y-3 p-4">
          <header className="rise flex items-center gap-3 px-2 pb-1 pt-2">
            <span className="bob">
              <Submarine size={52} />
            </span>
            <div>
              <h1 className="text-[28px] font-extrabold leading-none tracking-[-0.03em]">SpotScore</h1>
              <p className="mt-1 text-[15px] leading-snug text-muted">Find a great spot for your shop.</p>
            </div>
          </header>

          <form onSubmit={onSubmit} className="card rise space-y-4" noValidate>
            <div>
              <label htmlFor="what" className="mb-2 block text-[16px] font-bold tracking-[-0.01em]">
                What are you opening?
              </label>
              <div className="mb-2 grid grid-cols-3 gap-2">
                {KINDS.map((k) => (
                  <button
                    key={k.value}
                    type="button"
                    onClick={() => setBusinessType(k.value)}
                    aria-pressed={type.toLowerCase() === k.value}
                    className="chip flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-surface px-2 text-[14px] font-semibold"
                  >
                    {k.icon}
                    {k.label}
                  </button>
                ))}
              </div>
              <input
                id="what"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                maxLength={60}
                placeholder="or type something else"
                className="h-12 w-full rounded-[14px] border-2 border-line bg-surface px-3.5 text-[15px] placeholder:text-faint focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={showHeat}
                disabled={heatLoading}
                className="chip mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-surface px-3 text-[14px] font-semibold disabled:cursor-wait"
              >
                <FlameIcon size={18} className={heatLoading ? "wiggle text-threat-mid" : "text-threat-mid"} />
                {heatLoading ? "Mapping all of Seattle" : "Show me the best areas in Seattle"}
                {heatLoading && <Dots />}
              </button>
              {heatLoading && <p className="mt-1.5 text-[13px] text-muted">The first look at the city takes up to 30 seconds.</p>}
              {heatError && (
                <p role="alert" className="mt-1.5 flex items-start gap-2 text-[14px] font-medium text-threat-high">
                  <WarningIcon size={18} className="mt-0.5 shrink-0" />
                  {heatError}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="where" className="mb-2 block text-[16px] font-bold tracking-[-0.01em]">
                Where?
              </label>
              <input
                id="where"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                maxLength={200}
                placeholder="Type a Seattle address"
                autoComplete="off"
                className="h-12 w-full rounded-[14px] border-2 border-line bg-surface px-3.5 text-[15px] placeholder:text-faint focus:border-accent focus:outline-none"
              />
              <p className="mt-1.5 text-[13px] text-muted">Or just tap anywhere on the map.</p>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="btn-toy flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-bold text-paper disabled:cursor-not-allowed disabled:opacity-80"
            >
              <SonarIcon className={busy ? "wiggle" : ""} />
              {locating ? "Finding that address" : running ? "Scanning" : "Scan this spot"}
              {busy && <Dots />}
            </button>
            {formError && (
              <p role="alert" className="flex items-start gap-2 text-[14px] font-medium text-threat-high">
                <WarningIcon size={18} className="mt-0.5 shrink-0" />
                {formError}
              </p>
            )}
          </form>

          {heat && (
            <BestSpots
              heat={heat}
              shown={heatShown}
              onToggle={() => setHeatShown((v) => !v)}
              onScan={openSpot}
              busy={busy}
              ready={heat.top.map((t) => {
                const p = prescans[`${t.lat},${t.lon}`];
                return typeof p === "object" ? "ready" : (p ?? "loading");
              })}
            />
          )}

          {!started && !heat && (
            <section className="card rise flex items-center gap-4">
              <span className="flex h-16 w-16 shrink-0 items-end justify-center rounded-full bg-accent-soft pb-2 text-accent-deep">
                <span className="bounce">
                  <PinIcon size={34} />
                </span>
              </span>
              <div>
                <p className="text-[17px] font-bold leading-snug tracking-[-0.01em]">Tap the map to drop your pin</p>
                <p className="mt-1 text-[14px] leading-snug text-muted">
                  Our sonar finds the shops nearby, checks how busy the street is, and tells you if it is a good spot.
                  It takes about 30 seconds.
                </p>
              </div>
            </section>
          )}

          {running && <Steps state={state} />}

          {state.error && (
            <div role="alert" className="rise flex items-start gap-2.5 rounded-[20px] border-2 border-threat-mid/50 bg-threat-mid/15 px-4 py-3 text-[14px] leading-snug">
              <WarningIcon size={18} className="mt-0.5 shrink-0" />
              {state.error}
            </div>
          )}
          {state.savedAt && (
            <p className="px-2 text-[13px] text-muted">
              Saved result from {new Date(state.savedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.
            </p>
          )}

          {started && (
            <>
              {state.verdict && (
                <>
                  <ScoreBlock verdict={state.verdict} state={state} />
                  <VerdictBlock verdict={state.verdict} />
                </>
              )}

              {state.competitors && (
                <CompetitorList
                  competitors={competitors}
                  scores={state.scores}
                  revealed={revealed}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  radius={state.competitors.radius}
                  widened={state.competitors.widened}
                  totalFound={state.competitors.totalFound}
                  running={running}
                />
              )}

              {state.exposure && <ExposureBlock exposure={state.exposure} />}
              {(state.momentum || (running && state.competitors)) && <MomentumBlock momentum={state.momentum} />}
              <SourcesBlock state={state} />
            </>
          )}

          <footer className="px-2 pb-2 pt-1 text-[13px] text-muted">
            Thinking by Claude. Live web pages by Tavily. Map by OpenStreetMap.
          </footer>
        </div>
      </aside>

      <div className="relative order-1 h-[52dvh] min-h-[320px] md:order-2 md:h-auto md:flex-1">
        <MapView
          pin={state.pin}
          competitors={competitors}
          scores={state.scores}
          radius={state.competitors?.radius ?? 800}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onPick={run}
          onReveal={setRevealed}
          running={running}
          heat={heatShown ? heat : null}
          instant={instant}
          onPickSpot={openSpot}
          searched={Boolean(state.competitors)}
        />

        <button
          type="button"
          onClick={() => {
            const next = !muted;
            setMuted(next);
            setMutedState(next);
            if (!next) unlock();
          }}
          aria-pressed={!muted}
          aria-label={muted ? "Sound is off. Turn sound on" : "Sound is on. Turn sound off"}
          title={muted ? "Sound off" : "Sound on"}
          className="row-tap absolute left-3 top-3 z-[500] flex h-11 w-11 items-center justify-center rounded-full border-2 border-line bg-surface text-ink hover:border-accent"
        >
          <SoundIcon off={muted} />
        </button>

        {heatShown && heat && (
          <div className="pop pointer-events-none absolute right-3 top-3 z-[500] flex items-center gap-2.5 rounded-full border-2 border-line bg-surface px-3.5 py-2 text-[13px] font-medium">
            Good
            <span className="h-2.5 w-24 rounded-full" style={{ background: "linear-gradient(90deg, rgb(44 181 172 / 0.25), #2cb5ac, #f0b548)" }} />
            Best
          </div>
        )}

        {started && !heatShown && (
          <ul className="pop pointer-events-none absolute right-3 top-3 z-[500] flex items-center gap-3 rounded-full border-2 border-line bg-surface px-3.5 py-2 text-[13px] font-medium">
            {LEGEND.map((l) => (
              <li key={l.label} className="flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-full ${l.color}`} />
                {l.label}
              </li>
            ))}
          </ul>
        )}

        {selected && (
          <div className="absolute inset-x-3 bottom-3 z-[500] flex max-h-[calc(100%-1.5rem)] md:inset-x-auto md:bottom-5 md:left-5 md:max-h-[calc(100%-5.5rem)] md:w-[360px]">
            <div className="w-full">
              <CompetitorCard
                key={selected.id}
                competitor={selected}
                score={state.scores[selected.id]}
                onClose={() => setSelectedId(null)}
                running={running}
              />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
