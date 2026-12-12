export type Confidence = "low" | "medium" | "high";
export type Buzz = "low" | "medium" | "high";
export type Tag = "good" | "bad" | "neutral";

export interface Site {
  lat: number;
  lon: number;
  address: string;
  neighborhood: string;
  businessType: string;
}

export interface Competitor {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** metres from the pin */
  distance: number;
  /** Street address and website as mapped in OpenStreetMap: the identifiers used to tell it apart. */
  street?: string;
  website?: string;
}

export interface CompetitorsPayload {
  items: Competitor[];
  radius: number;
  widened: boolean;
  totalFound: number;
}

export interface ExposureCounts {
  busStops: number;
  railStations: number;
  offices: number;
  officeBuildings: number;
  campusesHospitals: number;
  apartmentBuildings: number;
  shops: number;
  foodPlaces: number;
}

export interface ExposurePayload {
  score: number;
  radius: number;
  counts: ExposureCounts;
  parts: { transit: number; daytime: number; residents: number; street: number };
}

export interface Evidence {
  claim: string;
  url: string;
}

export interface SourceLink {
  title: string;
  url: string;
}

export interface CompetitorScore {
  id: string;
  /** "no_data" means nothing usable came back: no score is shown. */
  status: "scored" | "no_data";
  reason?: string;
  strength: number | null;
  proximity: number;
  /** strength x proximity; uses an assumed strength of 50 when there is no data */
  threat: number;
  assumed: boolean;
  sentiment?: number;
  rating?: number | null;
  buzz?: Buzz;
  /** Each point carries the page it came from; points without a source are dropped. */
  strengths?: Evidence[];
  weaknesses?: Evidence[];
  hoursNote?: string | null;
  evidence?: Evidence[];
  confidence?: Confidence;
  sources?: SourceLink[];
  /** The second identifier that matched the name (an address, its own domain, its neighbourhood). */
  identifiedBy?: string | null;
  /** The business's own site, when one was found and read. */
  website?: string | null;
  /** true when it fell outside the rivals that get a full profile */
  skipped?: boolean;
  /** A web photo Claude judged to show this business. Null when none clearly does. */
  photo?: { url: string; description: string } | null;
}

export interface MomentumBullet {
  text: string;
  tag: Tag;
  url: string;
}

export type OpeningStatus = "opened" | "opening" | "closed";

/** One row of the openings and closings table. Every row has the page it came from. */
export interface OpeningRow {
  name: string;
  status: OpeningStatus;
  /** As the page states it; null when no page gives one */
  date: string | null;
  address: string | null;
  url: string;
  /** Set when the address could be placed on the map near the pin */
  lat?: number;
  lon?: number;
}

export interface OpeningsPayload {
  rows: OpeningRow[];
  cap: number;
  /** Why the search stopped. Neither means the table is complete. */
  stop: "cap" | "exhausted";
  /** The search angles that were tried */
  angles: string[];
  /** Duplicate rows folded into another */
  merged: number;
  unavailable: boolean;
}

export interface MomentumPayload {
  score: number;
  bullets: MomentumBullet[];
  /** What residents and local writers say the area lacks. Each has its source. */
  wants?: Evidence[];
  /** true when the news step failed and 50 is a neutral placeholder */
  unavailable: boolean;
}

export interface Move {
  move: string;
  competitor: string;
  weakness: string;
}

export interface ScorePart {
  key: "exposure" | "competition" | "gap" | "momentum";
  label: string;
  score: number;
  weight: number;
  points: number;
}

export interface VerdictPayload {
  gap: number;
  /** true when Claude's verdict was unavailable and gap is a neutral 50 */
  gapAssumed: boolean;
  gapReasons: string[];
  verdict: string | null;
  moves: Move[];
  risks: string[];
  competition: { score: number; sumThreats: number; count: number; assumedCount: number };
  location: { score: number; label: string; parts: ScorePart[] };
}

export interface StreamEvent {
  event: string;
  data: unknown;
}

/** One of the best areas on the heat map. Scores come from map data only. */
export interface HeatSpot {
  lat: number;
  lon: number;
  /** Exposure and competition combined with the same weights as a full scan */
  score: number;
  exposure: number;
  competition: number;
  /** Places of the same kind within 800 m */
  rivals: number;
  address: string;
  neighborhood: string;
}

export interface HeatPayload {
  businessType: string;
  /** [[south, west], [north, east]] of the grid */
  bounds: [[number, number], [number, number]];
  rows: number;
  cols: number;
  /** One score per 400 m cell, row by row from the north-west corner. 0 means nothing is mapped there. */
  cells: number[];
  top: HeatSpot[];
  rivalsInCity: number;
}
