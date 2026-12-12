"use client";

import { useEffect, useState, type ReactNode } from "react";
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

/** A white card that opens with a round icon badge and a plain-language title. */
export function Card({
  icon,
  title,
  aside,
  tone = "accent",
  children,
}: {
  icon: ReactNode;
  title: string;
  aside?: ReactNode;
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
        <h2 className="flex-1 text-[18px] font-bold leading-tight tracking-[-0.02em]">{title}</h2>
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
