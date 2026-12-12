"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BUZZ_POINTS, threatLevel } from "@/lib/scoring";
import type {
  Competitor,
  CompetitorScore,
  ExposurePayload,
  HeatPayload,
  MomentumPayload,
  OpeningsPayload,
  Site,
  VerdictPayload,
} from "@/lib/types";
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
  IdIcon,
  ListIcon,
  ReportIcon,
  NewsIcon,
  PeopleIcon,
  ShopIcon,
  StarIcon,
  ThumbIcon,
  TrophyIcon,
  WarningIcon,
} from "./icons";
import { Card, Disclosure, Dots, Markdown, Meter, SkillBadge, SourceLink, host, useCountUp } from "./ui";

const THREAT_VAR = { high: "var(--color-threat-high)", mid: "var(--color-threat-mid)", low: "var(--color-threat-low)" };
const RIVAL_WORD = { high: "Tough rival", mid: "Medium rival", low: "Easy rival" };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- Live steps: the four Tavily skills behind a scan ----------

export function Steps({ state }: { state: AnalysisState }) {
  const items = state.competitors?.items ?? [];
  const all = Object.values(state.scores);
  const skipped = all.filter((s) => s.skipped).length;
  const total = Math.max(0, items.length - skipped);
  const read = all.length - skipped;
  const mapped = Boolean(state.competitors);
  const steps = [
    {
      skill: "Entity",
      icon: <IdIcon />,
      label: total ? `Building rival profiles, ${Math.min(read, total)} of ${total}` : "Building rival profiles",
      done: mapped && all.length >= items.length,
    },
    { skill: "List", icon: <ListIcon />, label: "Listing what opened and closed", done: Boolean(state.openings) },
    { skill: "Search", icon: <NewsIcon />, label: "Reading local news and what people want", done: Boolean(state.momentum) },
  ];
  // The three run side by side once the shops are on the map.
  const waiting = steps.filter((s) => !s.done);
  const label = !mapped ? "Finding shops on the map" : waiting.length ? waiting.map((s) => s.label).join(". ") : "Working out the answer";
  return (
    <section className="card rise" aria-live="polite">
      <ol className="grid grid-cols-4 gap-2 text-center">
        {steps.map((s) => (
          <li key={s.skill} className="flex flex-col items-center gap-1.5">
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-full border-2 ${
                s.done
                  ? "border-accent bg-accent text-paper"
                  : mapped
                    ? "wiggle border-accent bg-accent-soft text-accent-deep"
                    : "border-line bg-surface text-faint"
              }`}
            >
              {s.done ? <CheckIcon /> : s.icon}
            </span>
            <span className="text-[12px] font-semibold leading-tight">{s.skill}</span>
          </li>
        ))}
        <li className="flex flex-col items-center gap-1.5">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-dashed border-line bg-surface text-faint">
            <ReportIcon />
          </span>
          <span className="text-[12px] font-semibold leading-tight">
            Research
            <span className="block font-medium text-muted">on request</span>
          </span>
        </li>
      </ol>
      <p className="tnum mt-3 text-[14px] font-medium leading-snug">
        {label} <Dots />
      </p>
      <p className="mt-1 text-[12px] text-muted">Each step is a Tavily skill. Research writes the deep report when you ask for it.</p>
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
      skill="Entity"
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
      {!scanning && competitors.some((c) => scores[c.id]?.skipped) && (
        <p className="mb-2 text-[13px] text-muted">
          A full profile is built for the 5 with the highest starting threat, which is the 5 closest. The rest count at an
          average strength of 50.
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
                      Profiling <Dots />
                    </span>
                  ) : !s ? (
                    <span className="text-muted">Not checked</span>
                  ) : s.skipped ? (
                    <span className="text-muted">Not profiled</span>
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
        <div className="mt-2">
          <SkillBadge skill="Entity" />
        </div>

        {!s && running ? (
          <p className="mt-4 flex items-center gap-2 text-muted">
            Building its profile <Dots />
          </p>
        ) : !s ? (
          <p className="mt-4 text-muted">Not checked. This scan stopped before the reviews were read.</p>
        ) : s.status === "no_data" ? (
          <div className="mt-4 text-[14px] text-muted">
            <p className="text-[15px] font-semibold text-ink">{s.skipped ? "Not profiled" : "Not enough info"}</p>
            <p className="mt-1">
              {s.reason}. No rating is shown because none was looked up or found. For the spot score it is counted at an
              assumed average strength of 50, giving a threat of {s.threat}.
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
            {(s.identifiedBy || s.website) && (
              <p className="mt-3 flex items-start gap-2 text-[13px] leading-snug text-muted">
                <span className="mt-0.5 shrink-0">
                  <IdIcon size={16} />
                </span>
                <span>
                  {s.identifiedBy ? (
                    <>
                      Matched by name and <span className="font-semibold text-ink">{s.identifiedBy}</span>.
                    </>
                  ) : (
                    "Could not be matched by a second detail, so treat this as a rough guess."
                  )}
                  {s.website && (
                    <>
                      {" "}
                      Own site read:{" "}
                      <a href={s.website} target="_blank" rel="noreferrer noopener" className="font-medium text-accent-deep underline-offset-2 hover:underline">
                        {host(s.website)}
                      </a>
                      .
                    </>
                  )}
                </span>
              </p>
            )}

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

// ---------- What's coming: news, what people want, and what opened or closed ----------

const TAG = {
  good: { color: "var(--color-threat-low)", label: "Good for you", icon: <ThumbIcon size={16} /> },
  bad: { color: "var(--color-threat-high)", label: "Bad for you", icon: <ThumbIcon size={16} down /> },
  neutral: { color: "var(--color-faint)", label: "Could go either way", icon: <NewsIcon size={16} /> },
};

const STATUS = {
  opened: { label: "Opened", color: "var(--color-threat-low)" },
  opening: { label: "Opening", color: "var(--color-accent)" },
  closed: { label: "Closed", color: "var(--color-faint)" },
};

const Blank = () => (
  <span className="text-faint">
    <span aria-hidden="true">–</span>
    <span className="sr-only">not stated</span>
  </span>
);

export function MomentumBlock({
  momentum,
  openings,
  running,
}: {
  momentum: MomentumPayload | null;
  openings: OpeningsPayload | null;
  running: boolean;
}) {
  const wants = momentum?.wants ?? [];
  return (
    <Card icon={<NewsIcon />} title="What's coming" skill="Search" aside={momentum ? `${momentum.score} out of 100` : undefined}>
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

      {wants.length > 0 && (
        <div className="mt-5">
          <h3 className="text-[15px] font-bold leading-tight">What people say is missing</h3>
          <ul className="stack mt-2 space-y-2 text-[14px] leading-snug">
            {wants.map((w, i) => (
              <li key={i} className="rise flex gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-deep">
                  <PeopleIcon size={16} />
                </span>
                <span>
                  {w.claim}
                  <SourceLink url={w.url} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(openings || running) && (
        <div className="mt-5 border-t-2 border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-bold leading-tight">Opened, opening and closed</h3>
            <SkillBadge skill="List" />
          </div>
          {!openings ? (
            <p className="mt-2 flex items-center gap-2 text-[14px] text-muted">
              Building the list <Dots />
            </p>
          ) : openings.unavailable ? (
            <p className="mt-2 text-[14px] text-muted">The list could not be built this time.</p>
          ) : openings.rows.length === 0 ? (
            <p className="mt-2 text-[14px] text-muted">
              {plural(openings.angles.length, "search", "searches")} turned up no similar business that opened, was announced or
              closed near here in the last 12 months. That is what the searches returned, not proof there are none.
            </p>
          ) : (
            <>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full table-fixed text-left text-[13px] leading-snug">
                  <colgroup>
                    <col className="w-[26%]" />
                    <col className="w-[21%]" />
                    <col className="w-[14%]" />
                    <col className="w-[19%]" />
                    <col className="w-[20%]" />
                  </colgroup>
                  <caption className="sr-only">Similar businesses that opened, are opening or closed nearby in the last 12 months</caption>
                  <thead className="text-[12px] text-muted">
                    <tr>
                      <th scope="col" className="py-1 pr-2 font-medium">Name</th>
                      <th scope="col" className="py-1 pr-2 font-medium">Status</th>
                      <th scope="col" className="py-1 pr-2 font-medium">Date</th>
                      <th scope="col" className="py-1 pr-2 font-medium">Address</th>
                      <th scope="col" className="py-1 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openings.rows.map((r) => (
                      <tr key={`${r.name}|${r.url}`} className="rise border-t-2 border-line align-top">
                        <th scope="row" className="py-2 pr-2 font-semibold [overflow-wrap:anywhere]">
                          {r.name}
                        </th>
                        <td className="py-2 pr-2">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span
                              className="h-2.5 w-2.5 rounded-full border-2 border-dashed"
                              style={{ borderColor: STATUS[r.status].color }}
                            />
                            {STATUS[r.status].label}
                          </span>
                        </td>
                        <td className="tnum py-2 pr-2 text-muted">{r.date ?? <Blank />}</td>
                        <td className="py-2 pr-2 text-muted">{r.address ?? <Blank />}</td>
                        <td className="py-2">
                          <a
                            href={r.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            aria-label={`Source: ${host(r.url)} (opens in a new tab)`}
                            className="font-medium text-accent-deep underline-offset-2 [overflow-wrap:anywhere] hover:underline"
                          >
                            {host(r.url)
                              .split(".")
                              .map((part, k) => (
                                <span key={k}>
                                  {k > 0 && (
                                    <>
                                      <wbr />.
                                    </>
                                  )}
                                  {part}
                                </span>
                              ))}
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[12px] leading-snug text-muted">
                Not a complete list: it is what {plural(openings.angles.length, "search", "searches")} returned
                {openings.stop === "cap" ? `, cut off at ${openings.cap} rows` : ""}
                {openings.merged > 0 ? `, with ${plural(openings.merged, "duplicate")} merged` : ""}.
                {openings.rows.some((r) => r.lat != null) ? " Rows with an address near here have a dashed pin on the map." : ""}
              </p>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

// ---------- Deep report: a long cited write-up, only when asked for ----------

type ReportState =
  | { step: "idle" }
  | { step: "working"; since: number }
  | { step: "done"; content: string; sources: { title: string; url: string }[] }
  | { step: "error"; message: string };

export function DeepReport({ site, rivals }: { site: Site; rivals: string[] }) {
  const [report, setReport] = useState<ReportState>({ step: "idle" });
  const [seconds, setSeconds] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (report.step !== "working") return;
    const t = setInterval(() => setSeconds(Math.round((Date.now() - report.since) / 1000)), 1000);
    return () => clearInterval(t);
  }, [report]);

  async function write() {
    setSeconds(0);
    setReport({ step: "working", since: Date.now() });
    const fail = (message: string) => alive.current && setReport({ step: "error", message });
    type Reply = { status?: string; id?: string; key?: string; content?: string; sources?: { title: string; url: string }[]; error?: string };
    const finish = (r: Reply) => {
      if (!alive.current) return;
      // A report without sources is not shown: every claim needs a page behind it.
      if (!r.content || !r.sources?.length) return fail("The report came back without sources, so it is not shown. Try again.");
      setReport({ step: "done", content: r.content, sources: r.sources });
    };
    try {
      const start = (await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: site.lat,
          lon: site.lon,
          businessType: site.businessType,
          address: site.address,
          neighborhood: site.neighborhood,
          rivals,
        }),
      }).then((r) => r.json())) as Reply;
      if (start.error) return fail(start.error);
      if (start.status === "completed") return finish(start);
      if (!start.id) return fail("The report could not be started. Try again.");
      // Research takes a minute or more: check on it every few seconds, for up to five minutes.
      for (let n = 0; n < 75 && alive.current; n += 1) {
        await new Promise((r) => setTimeout(r, 4000));
        const poll = (await fetch(
          `/api/research?id=${encodeURIComponent(start.id)}&key=${encodeURIComponent(start.key ?? "")}`,
        ).then((r) => r.json())) as Reply;
        if (poll.error || poll.status === "failed") return fail(poll.error ?? "The research did not finish. Try again.");
        if (poll.status === "completed") return finish(poll);
      }
      fail("The report is taking too long. Try again in a minute.");
    } catch {
      fail("The connection dropped. Try again.");
    }
  }

  return (
    <Card icon={<ReportIcon />} title="Deep report" skill="Research">
      {report.step === "done" ? (
        <>
          <Markdown text={report.content} sources={report.sources} />
          <ol className="tnum mt-4 space-y-1 border-t-2 border-line pt-3 text-[13px]">
            {report.sources.map((s, i) => (
              <li key={s.url} className="flex gap-2">
                <span className="w-5 shrink-0 text-right text-muted">{i + 1}</span>
                <span className="min-w-0 truncate">
                  <a href={s.url} target="_blank" rel="noreferrer noopener" className="font-medium text-accent-deep underline-offset-2 hover:underline">
                    {host(s.url)}
                  </a>
                  <span className="text-muted"> {s.title}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-[12px] leading-snug text-muted">
            Written by Tavily research from {plural(report.sources.length, "source")}. It is separate from the score above, which
            is worked out in code.
          </p>
        </>
      ) : (
        <>
          <p className="text-[14px] leading-snug text-muted">
            A longer write-up of this spot for a {site.businessType}: rivals, demand, what is changing, rents and risks, with
            a source for every claim. It takes a minute or two, so it only runs when you ask.
          </p>
          {report.step === "error" && (
            <p role="alert" className="mt-3 flex items-start gap-2 text-[14px] leading-snug">
              <WarningIcon size={18} className="mt-0.5 shrink-0 text-threat-mid" />
              {report.message}
            </p>
          )}
          <button
            type="button"
            onClick={write}
            disabled={report.step === "working"}
            className="btn-toy mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-[15px] font-bold text-paper disabled:opacity-70"
          >
            {report.step === "working" ? (
              <span className="tnum flex items-center gap-2" aria-live="polite">
                Researching, {seconds} s <Dots />
              </span>
            ) : (
              <>
                <ReportIcon size={18} /> {report.step === "error" ? "Try the deep report again" : "Write the deep report"}
              </>
            )}
          </button>
        </>
      )}
    </Card>
  );
}

// ---------- Where this came from ----------

export function SourcesBlock({ state }: { state: AnalysisState }) {
  const seen = new Map<string, string>();
  for (const s of Object.values(state.scores)) for (const src of s.sources ?? []) seen.set(src.url, src.title);
  for (const b of state.momentum?.bullets ?? []) if (!seen.has(b.url)) seen.set(b.url, b.text);
  for (const w of state.momentum?.wants ?? []) if (!seen.has(w.url)) seen.set(w.url, w.claim);
  for (const r of state.openings?.rows ?? []) if (!seen.has(r.url)) seen.set(r.url, `${r.name}: ${r.status}`);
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
}: {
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
                disabled={busy}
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
                  <span className="flex items-center gap-1 text-[12px] font-semibold text-accent-deep">
                    <SonarIcon size={14} /> Scan
                  </span>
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
          0.35 and 0.30. No reviews or news are read, so tap an area to scan it properly. Each pick has at least 5
          shops or places to eat nearby, and the three are at least 1.5 km apart.
        </p>
      </Disclosure>
    </Card>
  );
}
