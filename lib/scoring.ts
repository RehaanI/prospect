// Every number shown in the UI is computed here, in code.
// Claude only supplies sub-scores and evidence; it never picks a final number.
import type { Buzz, ExposureCounts, ScorePart } from "./types";

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

export const BUZZ_POINTS: Record<Buzz, number> = { low: 30, medium: 60, high: 90 };

/** Strength used for competitors with no web data, so competition is not understated. */
export const ASSUMED_STRENGTH = 50;

export function strengthScore(input: { sentiment: number; rating: number | null; buzz: Buzz }): number {
  const sentiment = clamp(input.sentiment);
  const ratingNorm =
    input.rating != null ? clamp(((clamp(input.rating, 1, 5) - 1) / 4) * 100) : sentiment;
  return Math.round(0.5 * sentiment + 0.3 * ratingNorm + 0.2 * BUZZ_POINTS[input.buzz]);
}

export function proximityFactor(distance: number): number {
  return distance <= 100 ? 1 : Math.max(0.2, 1 - (distance - 100) / 875);
}

export function threatScore(strength: number, distance: number): number {
  return Math.round(strength * proximityFactor(distance));
}

export type ThreatLevel = "high" | "mid" | "low";
export function threatLevel(threat: number): ThreatLevel {
  return threat >= 60 ? "high" : threat >= 35 ? "mid" : "low";
}

export function exposureScore(c: ExposureCounts) {
  // Multipliers tuned on live Seattle pins so results spread across the range: a quiet
  // residential block lands near 10, a neighbourhood centre such as Fremont near 65.
  // (The first-draft multipliers put any commercial street at 100.)
  const parts = {
    transit: Math.min(25, c.busStops * 1.5 + c.railStations * 8),
    daytime: Math.min(25, (c.offices + c.officeBuildings) * 0.4 + c.campusesHospitals * 3),
    residents: Math.min(25, c.apartmentBuildings * 0.7),
    street: Math.min(25, (c.shops + c.foodPlaces) * 0.2),
  };
  const score = Math.round(parts.transit + parts.daytime + parts.residents + parts.street);
  return {
    score,
    parts: {
      transit: round1(parts.transit),
      daytime: round1(parts.daytime),
      residents: round1(parts.residents),
      street: round1(parts.street),
    },
  };
}

/**
 * How much combined threat it takes to reach zero: 800, i.e. eight competitors at full threat.
 * The first draft used 4, which put every busy street at 0 (live runs summed to 549 and 622).
 */
export const COMPETITION_DIVISOR = 8;

/** Higher is better for the new business. */
export function competitionScore(threats: number[]) {
  const sumThreats = threats.reduce((a, b) => a + b, 0);
  return { score: Math.round(Math.max(0, 100 - sumThreats / COMPETITION_DIVISOR)), sumThreats };
}

export const WEIGHTS = { exposure: 0.35, competition: 0.3, gap: 0.2, momentum: 0.15 } as const;

const PART_LABELS: Record<ScorePart["key"], string> = {
  exposure: "Exposure",
  competition: "Competition",
  gap: "Gap in the market",
  momentum: "Momentum",
};

export function locationScore(sub: Record<ScorePart["key"], number>) {
  const parts: ScorePart[] = (Object.keys(WEIGHTS) as ScorePart["key"][]).map((key) => {
    const score = Math.round(clamp(sub[key]));
    return { key, label: PART_LABELS[key], score, weight: WEIGHTS[key], points: round1(score * WEIGHTS[key]) };
  });
  const score = Math.round(parts.reduce((a, p) => a + p.score * p.weight, 0));
  return { score, label: locationLabel(score), parts };
}

export function locationLabel(score: number): string {
  if (score >= 80) return "Strong spot";
  if (score >= 60) return "Promising";
  if (score >= 40) return "Risky";
  return "Avoid";
}
