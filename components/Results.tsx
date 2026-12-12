"use client";

import { useState, type ReactNode } from "react";
import { BUZZ_POINTS, threatLevel } from "@/lib/scoring";
import type { Competitor, CompetitorScore, ExposurePayload, HeatPayload, MomentumPayload, VerdictPayload } from "@/lib/types";
import type { AnalysisState } from "@/lib/useAnalysis";
import {
  BagIcon,
  BriefcaseIcon,
  BulbIcon,
  BusIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  FaceIcon,
  FlameIcon,
  SonarIcon,
  HomeIcon,
  NewsIcon,
  PeopleIcon,
  ShopIcon,
  StarIcon,
  ThumbIcon,
  TrophyIcon,
  WarningIcon,
} from "./icons";
import { Card, Disclosure, Dots, Meter, SourceLink, host, useCountUp } from "./ui";

const THREAT_VAR = { high: "var(--color-threat-high)", mid: "var(--color-threat-mid)", low: "var(--color-threat-low)" };
const RIVAL_WORD = { high: "Tough rival", mid: "Medium rival", low: "Easy rival" };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- Live steps: four badges that fill in ----------

export function Steps({ state }: { state: AnalysisState }) {
  const total = state.competitors?.items.length ?? 0;
  const read = Object.keys(state.scores).length;
  const steps = [
    { icon: <ShopIcon />, label: "Finding shops nearby", done: Boolean(state.competitors) },
    {
      icon: <StarIcon />,
      label: total ? `Reading reviews, ${read} of ${total}` : "Reading reviews",
      done: Boolean(state.competitors) && read >= total,
    },
    { icon: <NewsIcon />, label: "Checking the local news", done: Boolean(state.momentum) },
    { icon: <BulbIcon />, label: "Working out the answer", done: Boolean(state.verdict) },
  ];
  const active = Math.max(0, steps.findIndex((s) => !s.done));
  return (
    <section className="card rise" aria-live="polite">
      <ol className="flex items-center justify-between">
        {steps.map((s, i) => (
          <li key={i} className="flex flex-1 items-center last:flex-none">
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-full border-2 ${
                s.done
                  ? "border-accent bg-accent text-paper"
                  : i === active
                    ? "wiggle border-accent bg-accent-soft text-accent-deep"
                    : "border-line bg-surface text-faint"
              }`}
            >
              {s.done ? <CheckIcon /> : s.icon}
            </span>
            {i < steps.length - 1 && <span className={`mx-1.5 h-1 flex-1 rounded-full ${s.done ? "bg-accent" : "bg-line"}`} />}
          </li>
        ))}
      </ol>
      <p className="tnum mt-3 flex items-center gap-2 text-[15px] font-medium">
        {steps[active].label} <Dots />
      </p>
    </section>
  );
}

// ---------- The score: a ring, a face, and four plain meters ----------

const LABEL_STYLE: Record<string, { color: string; mood: 0 | 1 | 2 | 3; blurb: string }> = {
  "Strong spot": { color: "var(--color-threat-low)", mood: 3, blurb: "This looks like a great place to open." },
  Promising: { color: "var(--color-accent)", mood: 2, blurb: "Good, with a few things to watch." },
  Risky: { color: "var(--color-threat-mid)", mood: 1, blurb: "Tricky. Read the tips before you decide." },
  Avoid: { color: "var(--color-threat-high)", mood: 0, blurb: "Probably not here. Try another spot." },
};

const PART: Record<string, { label: string; icon: ReactNode }> = {
  exposure: { label: "Busy street", icon: <PeopleIcon size={18} /> },
  competition: { label: "Space from rivals", icon: <ShopIcon size={18} /> },
  gap: { label: "Gap to fill", icon: <BulbIcon size={18} /> },
  momentum: { label: "Good news nearby", icon: <NewsIcon size={18} /> },
};

const RING = 2 * Math.PI * 54;

export function ScoreBlock({ verdict, state }: { verdict: VerdictPayload; state: AnalysisState }) {
  const { location, competition } = verdict;
  const style = LABEL_STYLE[location.label] ?? LABEL_STYLE.Promising;
  const shown = useCountUp(location.score);

  const notes: string[] = [];
  if (competition.count === 0) notes.push("No direct rivals were found, so Space from rivals is 100.");
  else
    notes.push(
      `Space from rivals is 100 minus an eighth of the combined threat of ${plural(competition.count, "rival")} (${competition.sumThreats}).`,
    );
  if (competition.assumedCount > 0)
    notes.push(
      `${plural(competition.assumedCount, "rival")} had no usable web info and ${competition.assumedCount === 1 ? "is" : "are"} counted at an assumed average strength of 50.`,
    );
  if (verdict.gapAssumed) notes.push("The gap could not be worked out this time, so it is counted as a neutral 50.");
  if (state.momentum?.unavailable) notes.push("Local news could not be checked, so Good news nearby is a neutral 50.");

  return (
    <section className="card rise">
      <div className="flex items-center gap-5">
        <div className="relative h-[132px] w-[132px] shrink-0" role="img" aria-label={`Spot score ${location.score} out of 100`}>
          <svg width="132" height="132" viewBox="0 0 132 132" className="-rotate-90" aria-hidden="true">
            <circle cx="66" cy="66" r="54" fill="none" stroke="var(--color-line)" strokeWidth="12" />
            <circle
              cx="66"
              cy="66"
              r="54"
              fill="none"
              stroke={style.color}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={RING}
              strokeDashoffset={RING * (1 - shown / 100)}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="tnum text-[52px] font-extrabold leading-none tracking-[-0.03em]">{shown}</span>
            <span className="text-[12px] font-medium text-muted">out of 100</span>
          </div>
        </div>
        <div className="min-w-0">
          <div className="pop flex items-center gap-2" style={{ color: style.color, animationDelay: "700ms" }}>
            <FaceIcon mood={style.mood} size={30} />
            <span className="text-[24px] font-bold leading-none tracking-[-0.02em]">{location.label}</span>
          </div>
          <p className="mt-2 text-[15px] leading-snug text-muted">{style.blurb}</p>
        </div>
      </div>

      <ul className="tnum mt-5 space-y-3">
        {location.parts.map((p) => (
          <li key={p.key} className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-deep">
              {PART[p.key].icon}
            </span>
            <span className="w-[42%] text-[14px] font-medium leading-tight">{PART[p.key].label}</span>
            <span className="flex-1">
              <Meter value={p.score} />
            </span>
            <span className="w-7 text-right text-[14px] font-bold">{p.score}</span>
          </li>
        ))}
      </ul>

      <Disclosure label="How we got this number">
        <table className="tnum w-full text-[13px]">
          <caption className="sr-only">How the spot score adds up</caption>
          <tbody>
            {location.parts.map((p) => (
              <tr key={p.key}>
                <th scope="row" className="py-1 pr-2 text-left font-medium">
                  {PART[p.key].label}
                </th>
                <td className="py-1 text-right text-muted">
                  <span className="font-semibold text-ink">{p.score}</span> × {p.weight.toFixed(2)} ={" "}
                  <span className="inline-block w-9 text-right font-semibold text-ink">{p.points.toFixed(1)}</span>
                </td>
              </tr>
            ))}
            <tr className="border-t-2 border-line">
              <th scope="row" className="pt-2 text-left font-medium text-muted">
                Adds up to
              </th>
              <td className="pt-2 text-right text-[15px] font-bold">{location.score}</td>
            </tr>
          </tbody>
        </table>
        <ul className="mt-3 space-y-1.5 text-[13px] leading-snug text-muted">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </Disclosure>
    </section>
  );
}

// ---------- The short answer, tips and things to watch ----------

export function VerdictBlock({ verdict }: { verdict: VerdictPayload }) {
  if (!verdict.verdict && verdict.moves.length === 0) {
    return (
      <Card icon={<BulbIcon />} title="The short answer">
        <p className="text-muted">
          The written answer did not finish in time. The score above is complete. Scan the spot again for the tips.
        </p>
      </Card>
    );
  }
  return (
    <>
      <Card icon={<BulbIcon />} title="The short answer">
        <p className="text-[16px] leading-relaxed">{verdict.verdict}</p>
        {verdict.gapReasons.length > 0 && (
          <Disclosure label={`Gap to fill: ${verdict.gap} out of 100`}>
            <p className="text-[14px] leading-snug text-muted">{verdict.gapReasons.join(" ")}</p>
          </Disclosure>
        )}
      </Card>

      {verdict.moves.length > 0 && (
        <Card icon={<TrophyIcon />} title="How to win here">
          <ul className="stack space-y-3">
            {verdict.moves.map((m, i) => (
              <li key={i} className="rise flex gap-3 rounded-2xl bg-paper p-3.5">
                <span className="mt-0.5 shrink-0 text-accent">
                  <StarIcon size={20} />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold leading-snug">{m.move}</span>
                  <span className="mt-1 block text-[13px] leading-snug text-muted">
                    Because {m.competitor}: {m.weakness.replace(/\.$/, "")}.
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {verdict.risks.length > 0 && (
        <Card icon={<WarningIcon />} title="Watch out for" tone="warn">
          <ul className="space-y-2.5 text-[14px] leading-snug">
            {verdict.risks.map((r, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-threat-mid" />
                {r}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

// ---------- Who's nearby ----------

export function CompetitorList({
  competitors,
  scores,
  revealed,
  selectedId,
  onSelect,
  radius,
  widened,
  totalFound,
  running,
}: {
  running: boolean;
  competitors: Competitor[];
  scores: Record<string, CompetitorScore>;
  /** Shops the sonar has already passed. The rest stay hidden until it reaches them. */
  revealed: ReadonlySet<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  radius: number;
  widened: boolean;
  totalFound: number;
}) {
  const found = competitors.filter((c) => revealed.has(c.id));
  const scanning = found.length < competitors.length;
  const sorted = [...found].sort(
    (a, b) => (scores[b.id]?.threat ?? -1) - (scores[a.id]?.threat ?? -1) || a.distance - b.distance,
  );
  return (
    <Card
      icon={<ShopIcon />}
      title="Who's nearby"
      aside={scanning ? `${found.length} of ${competitors.length} found` : `${competitors.length} within ${radius} m`}
    >
      {widened && (
        <p className="mb-3 text-[14px] text-muted">
          {competitors.length === 0
            ? "Nothing like this is on the map within 1,500 m. That is a real finding: you would be the first, or nobody has proven people want it here."
            : "Nothing within 800 m, so we looked out to 1,500 m."}
        </p>
      )}
      {totalFound > competitors.length && !scanning && (
        <p className="mb-2 text-[13px] text-muted">
          {totalFound} are on the map. We looked closely at the {competitors.length} closest.
        </p>
      )}
      {scanning && (
        <p className="mb-2 flex items-center gap-2 text-[14px] text-muted">
          The sonar is still sweeping <Dots />
        </p>
      )}
      <ul className="-mx-2">
        {sorted.map((c) => {
          const s = scores[c.id];
          const noData = s?.status === "no_data" || s?.confidence === "low";
          const level = s && !noData ? threatLevel(s.threat) : null;
          return (
            <li key={c.id} className="rise">
              <button
                type="button"
                onClick={() => onSelect(c.id)}
                aria-pressed={selectedId === c.id}
                className={`row-tap flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-paper ${
                  selectedId === c.id ? "bg-accent-soft" : ""
                }`}
              >
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${!s && running ? "wiggle" : ""}`}
                  style={{ background: level ? `color-mix(in srgb, ${THREAT_VAR[level]} 22%, var(--color-surface))` : "var(--color-paper)" }}
                >
                  <ShopIcon size={20} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                  <span className="tnum block text-[13px] text-muted">{c.distance} m away</span>
                </span>
                <span className="tnum shrink-0 text-right text-[13px]">
                  {!s && running ? (
                    <span className="flex items-center gap-1.5 text-muted">
                      Reading <Dots />
                    </span>
                  ) : !s ? (
                    <span className="text-muted">Not checked</span>
                  ) : !level ? (
                    <span className="text-muted">Not enough info</span>
                  ) : (
                    <span
                      className="pop inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold"
                      style={{ background: `color-mix(in srgb, ${THREAT_VAR[level]} 20%, var(--color-surface))` }}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ background: THREAT_VAR[level] }} />
                      {RIVAL_WORD[level].split(" ")[0]} {s.threat}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Everything about one shop. Opens over the map when its building or row is tapped. */
export function CompetitorCard({
  competitor,
  score,
  onClose,
  running,
}: {
  running: boolean;
  competitor: Competitor;
  score: CompetitorScore | undefined;
  onClose: () => void;
}) {
  const s = score;
  const low = s?.confidence === "low";
  const level = s && s.status === "scored" ? threatLevel(s.threat) : null;
  return (
    <div
      role="dialog"
      aria-label={competitor.name}
      className="rise relative max-h-full overflow-y-auto rounded-[28px] border-2 border-line bg-surface"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="row-tap absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full border-2 border-line bg-surface text-ink hover:border-accent"
      >
        <CloseIcon size={18} />
      </button>

      {s && <Photo key={s.photo?.url ?? "none"} photo={s.photo ?? null} name={competitor.name} />}

      <div className="p-5">
        <h3 className="pr-12 text-[20px] font-bold leading-tight tracking-[-0.02em]">{competitor.name}</h3>
        <p className="tnum text-[14px] text-muted">{competitor.distance} m from your pin</p>

        {!s && running ? (
          <p className="mt-4 flex items-center gap-2 text-muted">
            Reading reviews <Dots />
          </p>
        ) : !s ? (
          <p className="mt-4 text-muted">Not checked. This scan stopped before the reviews were read.</p>
        ) : s.status === "no_data" ? (
          <div className="mt-4 text-[14px] text-muted">
            <p className="text-[15px] font-semibold text-ink">Not enough info</p>
            <p className="mt-1">
              {s.reason}. No rating is shown because none could be found. For the spot score it is counted at an assumed
              average strength of 50, giving a threat of {s.threat}.
            </p>
          </div>
        ) : (
          <>
            <div className={`mt-4 ${low ? "opacity-60" : ""}`}>
              <span
                className="pop inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[15px] font-bold"
                style={{ background: `color-mix(in srgb, ${THREAT_VAR[level!]} 22%, var(--color-surface))` }}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: THREAT_VAR[level!] }} />
                {RIVAL_WORD[level!]}
              </span>
              <div className="tnum mt-3 space-y-2.5 text-[14px]">
                <div className="flex items-center gap-3">
                  <span className="w-[46%] font-medium">How good they are</span>
                  <span className="flex-1">
                    <Meter value={s.strength ?? 0} />
                  </span>
                  <span className="w-7 text-right font-bold">{s.strength}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-[46%] font-medium">Threat to you</span>
                  <span className="flex-1">
                    <Meter value={s.threat} color={THREAT_VAR[level!]} />
                  </span>
                  <span className="w-7 text-right font-bold">{s.threat}</span>
                </div>
              </div>
            </div>
            {low && <p className="mt-2 text-[14px] font-semibold">Not enough info: treat these as a rough guess.</p>}

            <Points icon={<ThumbIcon size={18} />} tone="good" title="Good at" items={s.strengths} empty="Nothing we could back up with a source." />
            <Points icon={<ThumbIcon size={18} down />} tone="bad" title="Not so good at" items={s.weaknesses} empty="Nothing we could back up with a source." />
            {s.hoursNote && (
              <p className="mt-4 flex items-start gap-2 text-[14px]">
                <span className="mt-0.5 text-muted">
                  <ClockIcon size={18} />
                </span>
                {s.hoursNote}
              </p>
            )}

            <Disclosure label="How we got these numbers">
              <dl className="tnum space-y-1 text-[13px] text-muted">
                <div className="flex justify-between gap-3">
                  <dt>How happy reviews sound</dt>
                  <dd className="font-semibold text-ink">{s.sentiment} of 100</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Star rating</dt>
                  <dd className="font-semibold text-ink">{s.rating != null ? `${s.rating} of 5` : "None stated"}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>How much people talk about it</dt>
                  <dd className="font-semibold text-ink">
                    {s.buzz} ({BUZZ_POINTS[s.buzz!]})
                  </dd>
                </div>
                <div className="pt-2 leading-snug">
                  Strength = 0.5 × reviews + 0.3 × {s.rating != null ? "rating" : "reviews (no rating)"} + 0.2 × talk.
                  Threat = strength × {s.proximity.toFixed(2)} for distance.
                </div>
              </dl>
              {s.sources && s.sources.length > 0 && (
                <ul className="mt-3 space-y-1 border-t-2 border-line pt-3 text-[13px]">
                  {s.sources.map((src) => (
                    <li key={src.url} className="truncate">
                      <a href={src.url} target="_blank" rel="noreferrer noopener" className="font-medium text-accent-deep underline-offset-2 hover:underline">
                        {host(src.url)}
                      </a>
                      <span className="text-muted"> {src.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Disclosure>
          </>
        )}
      </div>
    </div>
  );
}

/** The first thing in the card: a web photo of the place, when one clearly shows it. */
function Photo({ photo, name }: { photo: { url: string; description: string } | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!photo || failed) {
    return (
      <div className="flex h-28 items-center justify-center gap-2 rounded-t-[26px] bg-accent-soft text-[13px] font-medium text-accent-deep">
        <ShopIcon size={28} /> No photo found for this place
      </div>
    );
  }
  return (
    <figure className="relative">
      {/* A plain img: these are arbitrary web hosts, found at run time. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photo.url}
        alt={photo.description || `Photo of ${name}`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-44 w-full rounded-t-[26px] bg-paper object-cover"
      />
      <figcaption className="absolute bottom-2 left-3 rounded-full bg-paper/85 px-2.5 py-0.5 text-[11px] text-ink">
        Photo from{" "}
        <a href={photo.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
          {host(photo.url)}
        </a>
      </figcaption>
    </figure>
  );
}

function Points({
  icon,
  tone,
  title,
  items,
  empty,
}: {
  icon: ReactNode;
  tone: "good" | "bad";
  title: string;
  items?: { claim: string; url: string }[];
  empty: string;
}) {
  return (
    <div className="mt-4">
      <div className="flex items-center gap-2 text-[14px] font-bold">
        <span
          className="flex h-7 w-7 items-center justify-center rounded-full"
          style={{ background: `color-mix(in srgb, var(--color-threat-${tone === "good" ? "low" : "high"}) 22%, var(--color-surface))` }}
        >
          {icon}
        </span>
        {title}
      </div>
      {items && items.length > 0 ? (
        <ul className="mt-1.5 space-y-1 pl-9 text-[14px] leading-snug">
          {items.map((p, i) => (
            <li key={i}>
              {p.claim}
              <SourceLink url={p.url} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 pl-9 text-[14px] text-muted">{empty}</p>
      )}
    </div>
  );
}

// ---------- How busy is it? ----------

export function ExposureBlock({ exposure }: { exposure: ExposurePayload }) {
  const c = exposure.counts;
  const rows = [
    {
      icon: <BusIcon size={18} />,
      label: "Buses and trains",
      value: exposure.parts.transit,
      basis: `${plural(c.busStops, "bus stop")}, ${plural(c.railStations, "train or tram station")}`,
    },
    {
      icon: <BriefcaseIcon size={18} />,
      label: "Workers and students",
      value: exposure.parts.daytime,
      basis: `${plural(c.offices + c.officeBuildings, "office")}, ${plural(c.campusesHospitals, "campus, school or hospital", "campuses, schools or hospitals")}`,
    },
    {
      icon: <HomeIcon size={18} />,
      label: "People living nearby",
      value: exposure.parts.residents,
      basis: plural(c.apartmentBuildings, "apartment building"),
    },
    {
      icon: <BagIcon size={18} />,
      label: "Shops and food",
      value: exposure.parts.street,
      basis: `${plural(c.shops, "shop")}, ${plural(c.foodPlaces, "place to eat or drink", "places to eat or drink")}`,
    },
  ];
  return (
    <Card icon={<PeopleIcon />} title="How busy is it?" aside={`${exposure.score} out of 100`}>
      <ul className="tnum space-y-3.5">
        {rows.map((r) => (
          <li key={r.label} className="flex gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-deep">
              {r.icon}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="font-semibold">{r.label}</span>
                <span className="text-muted">
                  <span className="font-bold text-ink">{r.value}</span> of 25
                </span>
              </div>
              <div className="my-1.5">
                <Meter value={r.value} max={25} />
              </div>
              <div className="text-[13px] text-muted">{r.basis}</div>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 rounded-2xl bg-paper px-3.5 py-2.5 text-[13px] leading-snug text-muted">
        This is our best guess from what is on the map within {exposure.radius} m. Nobody counted real people walking
        by. Counts come from{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer noopener" className="font-medium text-accent-deep underline-offset-2 hover:underline">
          OpenStreetMap
        </a>
        .
      </p>
    </Card>
  );
}

// ---------- What's changing nearby ----------

const TAG = {
  good: { color: "var(--color-threat-low)", label: "Good for you", icon: <ThumbIcon size={16} /> },
  bad: { color: "var(--color-threat-high)", label: "Bad for you", icon: <ThumbIcon size={16} down /> },
  neutral: { color: "var(--color-faint)", label: "Could go either way", icon: <NewsIcon size={16} /> },
};

export function MomentumBlock({ momentum }: { momentum: MomentumPayload | null }) {
  return (
    <Card icon={<NewsIcon />} title="What's changing nearby" aside={momentum ? `${momentum.score} out of 100` : undefined}>
      {!momentum ? (
        <p className="flex items-center gap-2 text-muted">
          Checking the local news <Dots />
        </p>
      ) : momentum.unavailable ? (
        <p className="text-[14px] text-muted">The local news could not be checked this time, so this counts as a neutral 50.</p>
      ) : momentum.bullets.length === 0 ? (
        <p className="text-[14px] text-muted">No recent news that changes things for this spot, so this stays at a neutral 50.</p>
      ) : (
        <ul className="stack space-y-3 text-[14px] leading-snug">
          {momentum.bullets.map((b, i) => (
            <li key={i} className="rise flex gap-3">
              <span
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                style={{ background: `color-mix(in srgb, ${TAG[b.tag].color} 24%, var(--color-surface))` }}
                title={TAG[b.tag].label}
              >
                {TAG[b.tag].icon}
              </span>
              <span>
                <span className="sr-only">{TAG[b.tag].label}: </span>
                {b.text}
                <SourceLink url={b.url} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------- Where this came from ----------

export function SourcesBlock({ state }: { state: AnalysisState }) {
  const seen = new Map<string, string>();
  for (const s of Object.values(state.scores)) for (const src of s.sources ?? []) seen.set(src.url, src.title);
  for (const b of state.momentum?.bullets ?? []) if (!seen.has(b.url)) seen.set(b.url, b.text);
  if (seen.size === 0) return null;
  return (
    <details className="card rise">
      <summary className="flex min-h-11 items-center justify-between gap-3 text-[15px] font-bold">
        Where this came from ({plural(seen.size, "link")})
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="chev" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="reveal">
        <ol className="mt-2 space-y-1.5 text-[13px]">
          {[...seen].map(([url, title]) => (
            <li key={url} className="truncate">
              <a href={url} target="_blank" rel="noreferrer noopener" className="font-medium text-accent-deep underline-offset-2 hover:underline">
                {host(url)}
              </a>
              <span className="text-muted"> {title}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[13px] text-muted">Web pages found live by Tavily. Places and counts from OpenStreetMap.</p>
      </div>
    </details>
  );
}

// ---------- Heat map: the three best areas in the city ----------

export function BestSpots({
  heat,
  shown,
  onToggle,
  onScan,
  busy,
  ready,
}: {
  /** Per area: is its full result ready to open, still being worked out, or did it fail? */
  ready: ("loading" | "ready" | "failed")[];
  heat: HeatPayload;
  shown: boolean;
  onToggle: () => void;
  onScan: (lat: number, lon: number) => void;
  busy: boolean;
}) {
  return (
    <Card icon={<FlameIcon />} title={`Best 3 areas for a ${heat.businessType}`}>
      {heat.top.length === 0 ? (
        <p className="text-[14px] text-muted">No area with storefronts stood out for this kind of business.</p>
      ) : (
        <ol className="stack -mx-2">
          {heat.top.map((t, i) => (
            <li key={`${t.lat},${t.lon}`} className="rise">
              <button
                type="button"
                disabled={busy || ready[i] === "loading"}
                onClick={() => onScan(t.lat, t.lon)}
                className="row-tap flex min-h-16 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-paper disabled:opacity-60"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-threat-mid text-[18px] font-extrabold text-paper">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{t.neighborhood || t.address}</span>
                  <span className="tnum block text-[13px] leading-snug text-muted">
                    Busy street {t.exposure} · {t.rivals === 0 ? "no rivals" : plural(t.rivals, "rival")} within 800 m
                  </span>
                </span>
                <span className="tnum flex shrink-0 flex-col items-end gap-1">
                  <span className="text-[20px] font-extrabold leading-none">{t.score}</span>
                  {ready[i] === "ready" ? (
                    <span className="pop flex items-center gap-1 text-[12px] font-semibold text-accent-deep">
                      <CheckIcon size={14} /> Ready
                    </span>
                  ) : ready[i] === "loading" ? (
                    <span className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                      Getting ready <Dots />
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-[12px] font-semibold text-accent-deep">
                      <SonarIcon size={14} /> Scan
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={shown}
        className="chip mt-2 flex min-h-11 w-full items-center justify-center rounded-full bg-surface text-[14px] font-semibold"
      >
        {shown ? "Hide the heat map" : "Show the heat map"}
      </button>
      <Disclosure label="How we picked these">
        <p className="text-[13px] leading-snug text-muted">
          A quick guess from the map alone. Seattle is cut into 400 m squares. Each square gets a Busy street score
          (what is mapped within 400 m) and a Space from rivals score (the {heat.rivalsInCity} places of this kind on
          the map, each counted at an average strength of 50). They are combined with the same weights as a full scan:
          0.35 and 0.30. No reviews or news are read for the heat map itself. The three picks then get a full scan
          in the background, so tapping one opens the finished result. Each pick has at least 5
          shops or places to eat nearby, and the three are at least 1.5 km apart.
        </p>
      </Disclosure>
    </Card>
  );
}
