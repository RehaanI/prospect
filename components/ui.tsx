"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { ChevronIcon, LinkIcon } from "./icons";

export const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** The small link that follows every claim. */
export function SourceLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      title={`From ${host(url)}`}
      aria-label={`Source: ${host(url)} (opens in a new tab)`}
      className="ml-1 inline-flex translate-y-[3px] text-accent hover:text-accent-deep"
    >
      <LinkIcon size={15} />
    </a>
  );
}

export type Skill = "Entity" | "List" | "Search" | "Research";

/** Names the Tavily skill a panel was built with. */
export function SkillBadge({ skill }: { skill: Skill }) {
  return (
    <span
      title={`Built with the Tavily ${skill.toLowerCase()} skill`}
      className="inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-paper px-2 py-0.5 text-[11px] font-semibold leading-none text-accent-deep"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-accent" />
      Tavily {skill}
    </span>
  );
}

/** A white card that opens with a round icon badge and a plain-language title. */
export function Card({
  icon,
  title,
  aside,
  skill,
  tone = "accent",
  children,
}: {
  icon: ReactNode;
  title: string;
  aside?: ReactNode;
  skill?: Skill;
  tone?: "accent" | "warn";
  children: ReactNode;
}) {
  return (
    <section className="card rise">
      <div className="mb-3 flex items-center gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
            tone === "warn" ? "bg-threat-mid/20 text-ink" : "bg-accent-soft text-accent-deep"
          }`}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[18px] font-bold leading-tight tracking-[-0.02em]">{title}</h2>
          {skill && (
            <div className="mt-1">
              <SkillBadge skill={skill} />
            </div>
          )}
        </div>
        {aside ? <div className="tnum text-[13px] font-medium text-muted">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Meter({ value, max = 100, color = "var(--color-accent)" }: { value: number; max?: number; color?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-line/70" aria-hidden="true">
      <div className="bar-fill h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

/** Three hopping dots: something is still being worked out. */
export function Dots() {
  return (
    <span className="dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** The work is always available, never forced on the reader. */
export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="mt-4 rounded-2xl bg-paper px-4 py-1">
      <summary className="flex min-h-11 items-center justify-between gap-3 text-[14px] font-semibold text-accent-deep">
        {label}
        <ChevronIcon size={18} className="chev" />
      </summary>
      <div className="reveal pb-3">{children}</div>
    </details>
  );
}

/** Counts from 0 up to the target, easing out. Jumps straight there when motion is reduced. */
export function useCountUp(target: number, ms = 1100): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setN(target);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setN(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return n;
}

// ---------- A small, safe renderer for the research report ----------

const LINK = "font-medium text-accent-deep underline underline-offset-2";

/** Bold, links and numbered citations. A citation only becomes a link when its source exists. */
function inline(text: string, sources: { url: string }[]): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\[\d{1,3}\])/g).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(part);
    if (link)
      return (
        <a key={i} href={link[2]} target="_blank" rel="noreferrer noopener" className={LINK}>
          {link[1]}
        </a>
      );
    const cite = /^\[(\d{1,3})\]$/.exec(part);
    if (cite) {
      const src = sources[Number(cite[1]) - 1];
      return src ? (
        <a key={i} href={src.url} target="_blank" rel="noreferrer noopener" title={`Source ${cite[1]}: ${host(src.url)}`} className="tnum mx-0.5 rounded-md bg-accent-soft px-1 text-[12px] font-semibold text-accent-deep">
          {cite[1]}
        </a>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Headings, paragraphs, lists and tables: the subset of markdown a report uses. Nothing is set as raw HTML. */
export function Markdown({ text, sources }: { text: string; sources: { url: string }[] }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  let i = 0;
  while (i < lines.length) {
    const l = lines[i].trim();
    if (!l || /^-{3,}$/.test(l)) {
      i += 1;
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(l);
    if (heading) {
      const cls = heading[1].length <= 2 ? "mt-5 text-[16px] font-bold leading-snug first:mt-0" : "mt-4 text-[14px] font-bold leading-snug";
      blocks.push(
        <h3 key={i} className={cls}>
          {inline(heading[2].replace(/\*\*/g, ""), sources)}
        </h3>,
      );
      i += 1;
      continue;
    }
    if (l.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i += 1;
      }
      blocks.push(
        <div key={i} className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b-2 border-line last:border-0">
                  {r.map((c, ci) =>
                    ri === 0 ? (
                      <th key={ci} scope="col" className="py-1.5 pr-3 align-top font-semibold">
                        {inline(c, sources)}
                      </th>
                    ) : (
                      <td key={ci} className="py-1.5 pr-3 align-top text-muted">
                        {inline(c, sources)}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const bullet = /^([-*•]|\d+[.)])\s+/;
    if (bullet.test(l)) {
      const items: string[] = [];
      while (i < lines.length && bullet.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(bullet, ""));
        i += 1;
      }
      blocks.push(
        <ul key={i} className="mt-2 list-disc space-y-1.5 pl-5 marker:text-faint">
          {items.map((it, k) => (
            <li key={k}>{inline(it, sources)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\||[-*•]\s|\d+[.)]\s)/.test(lines[i].trim())) {
      para.push(lines[i].trim());
      i += 1;
    }
    if (para.length === 0) {
      para.push(l);
      i += 1;
    }
    blocks.push(
      <p key={i} className="mt-2">
        {inline(para.join(" "), sources)}
      </p>,
    );
  }
  return <div className="text-[14px] leading-relaxed">{blocks}</div>;
}
