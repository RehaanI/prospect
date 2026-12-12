"use client";

import { useCallback, useReducer, useRef } from "react";
import type {
  CompetitorScore,
  CompetitorsPayload,
  ExposurePayload,
  MomentumPayload,
  Site,
  VerdictPayload,
} from "./types";

export interface AnalysisState {
  status: "idle" | "running" | "done";
  /** The pin, known before the server answers */
  pin: { lat: number; lon: number } | null;
  site: Site | null;
  competitors: CompetitorsPayload | null;
  scores: Record<string, CompetitorScore>;
  exposure: ExposurePayload | null;
  momentum: MomentumPayload | null;
  verdict: VerdictPayload | null;
  error: string | null;
  savedAt: string | null;
}

const initial: AnalysisState = {
  status: "idle",
  pin: null,
  site: null,
  competitors: null,
  scores: {},
  exposure: null,
  momentum: null,
  verdict: null,
  error: null,
  savedAt: null,
};

type Action =
  | { type: "start"; pin: { lat: number; lon: number } }
  | { type: "event"; event: string; data: unknown }
  | { type: "fail"; message: string }
  | { type: "load"; state: AnalysisState }
  | { type: "end" };

function reducer(state: AnalysisState, action: Action): AnalysisState {
  switch (action.type) {
    case "start":
      return { ...initial, status: "running", pin: action.pin };
    case "load":
      return action.state;
    case "fail":
      return { ...state, status: "done", error: action.message };
    case "end":
      return state.status === "running" ? { ...state, status: "done" } : state;
    case "event": {
      const d = action.data;
      switch (action.event) {
        case "cached":
          return { ...state, savedAt: (d as { savedAt: string }).savedAt };
        case "site":
          return { ...state, site: d as Site };
        case "competitors":
          return { ...state, competitors: d as CompetitorsPayload };
        case "exposure":
          return { ...state, exposure: d as ExposurePayload };
        case "competitor_score": {
          const s = d as CompetitorScore;
          return { ...state, scores: { ...state.scores, [s.id]: s } };
        }
        case "momentum":
          return { ...state, momentum: d as MomentumPayload };
        case "verdict":
          return { ...state, verdict: d as VerdictPayload };
        case "error":
          return { ...state, error: (d as { message: string }).message };
        case "done":
          return { ...state, status: "done" };
        default:
          return state;
      }
    }
  }
}

/** Runs one scan on the server and hands each event to `onEvent` as it arrives. */
async function streamAnalysis(
  lat: number,
  lon: number,
  businessType: string,
  onEvent: (event: string, data: unknown) => void,
  signal: AbortSignal,
): Promise<void> {
  const demo = new URLSearchParams(window.location.search).get("demo") === "1";
  const res = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lat, lon, businessType, demo }),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "The analysis could not start. Try again.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const chunk = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const event = /^event: (.+)$/m.exec(chunk)?.[1];
      const data = /^data: (.+)$/m.exec(chunk)?.[1];
      if (event && data) onEvent(event, JSON.parse(data));
    }
  }
}

/**
 * A full scan that runs out of sight and returns the finished result, so it can be opened
 * later without scanning again. Used for the best areas on the heat map.
 */
export async function scanInBackground(
  lat: number,
  lon: number,
  businessType: string,
  signal: AbortSignal,
): Promise<AnalysisState> {
  let state = reducer(initial, { type: "start", pin: { lat, lon } });
  await streamAnalysis(lat, lon, businessType, (event, data) => (state = reducer(state, { type: "event", event, data })), signal);
  return reducer(state, { type: "end" });
}

export function useAnalysis() {
  const [state, dispatch] = useReducer(reducer, initial);
  const controller = useRef<AbortController | null>(null);

  const analyze = useCallback(async (lat: number, lon: number, businessType: string) => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    dispatch({ type: "start", pin: { lat, lon } });

    try {
      await streamAnalysis(lat, lon, businessType, (event, data) => dispatch({ type: "event", event, data }), ac.signal);
      dispatch({ type: "end" });
    } catch (err) {
      if (ac.signal.aborted) return; // replaced by a newer run
      dispatch({
        type: "fail",
        message: err instanceof Error && err.message ? err.message : "The connection dropped. Try again.",
      });
    }
  }, []);

  /** Shows a scan that has already finished. Nothing is fetched. */
  const load = useCallback((finished: AnalysisState) => {
    controller.current?.abort();
    controller.current = null;
    dispatch({ type: "load", state: finished });
  }, []);

  return { state, analyze, load };
}
