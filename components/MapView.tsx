"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { Circle, ImageOverlay, MapContainer, Marker, SVGOverlay, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { threatLevel } from "@/lib/scoring";
import type { Competitor, CompetitorScore, HeatPayload, OpeningRow } from "@/lib/types";

const SEATTLE: [number, number] = [47.6062, -122.3321];
const SWEEP_MS = 7000; // one full, unhurried turn of the sonar
const INK = "#12303F";
const TEAL = "#2CB5AC";

export const THREAT_COLORS = { high: "#F0695E", mid: "#F0B548", low: "#5FBF7F", none: "#8FA6B0" } as const;

const sitePin = L.divIcon({
  className: "",
  iconSize: [40, 52],
  iconAnchor: [20, 50],
  html: `<svg class="site-pin" width="40" height="52" viewBox="0 0 40 52" aria-hidden="true">
    <path d="M20 2c9.9 0 18 7.8 18 17.5C38 32 24 45.5 20 49.5 16 45.5 2 32 2 19.5 2 9.8 10.1 2 20 2z" fill="#E6F1F2" stroke="${INK}" stroke-width="2.5"/>
    <path d="M20 11.5l2.3 4.7 5.2.8-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2-3.8-3.6 5.2-.8z" fill="${INK}"/>
  </svg>`,
});

/** A little shop with a striped awning. The awning colour says how tough the rival is. */
function shopSvg(color: string, unknown: boolean): string {
  const scallop = "a4.250 4.250 0 0 1-8.5 0";
  return `<svg viewBox="0 0 40 44" aria-hidden="true">
    <ellipse cx="20" cy="41.5" rx="13" ry="2.2" fill="${INK}" opacity=".18"/>
    <rect x="6" y="14" width="28" height="26" rx="3" fill="#fff" stroke="${INK}" stroke-width="2"/>
    ${
      unknown
        ? `<text x="20" y="35" text-anchor="middle" font-size="15" font-weight="800" font-family="inherit" fill="${INK}">?</text>`
        : `<rect x="21.5" y="26" width="7.5" height="14" rx="1.5" fill="${color}" fill-opacity=".4" stroke="${INK}" stroke-width="2"/>
           <rect x="10" y="26" width="8" height="7" rx="1.5" fill="#D9F0EE" stroke="${INK}" stroke-width="2"/>`
    }
    <path d="M3 15V7a3 3 0 0 1 3-3h28a3 3 0 0 1 3 3v8${scallop}${scallop}${scallop}${scallop}z" fill="${color}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M11.5 5h8.5v10${scallop}zM28.5 5H34a2 2 0 0 1 2 2v8${scallop}z" fill="#fff" opacity=".5"/>
  </svg>`.replace(/(\d\.\d)00/g, "$1");
}

/** The heat map as a tiny picture, one pixel per 400 m square. The browser smooths it when it is stretched. */
function heatImage(heat: HeatPayload): string {
  const canvas = document.createElement("canvas");
  canvas.width = heat.cols;
  canvas.height = heat.rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(heat.cols, heat.rows);
  const max = Math.max(1, ...heat.cells);
  const floor = max * 0.6; // only the stronger areas are coloured
  heat.cells.forEach((score, i) => {
    const t = Math.max(0, (score - floor) / (max - floor));
    // Teal for decent, shading to honey for the best.
    img.data[i * 4] = Math.round(44 + (240 - 44) * t);
    img.data[i * 4 + 1] = 181;
    img.data[i * 4 + 2] = Math.round(172 + (72 - 172) * t);
    img.data[i * 4 + 3] = Math.round(235 * t ** 1.2);
  });
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

const spotIcon = (n: number) =>
  L.divIcon({
    className: "",
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    html: `<div class="heat-spot">${n}</div>`,
  });
const SPOT_ICONS = [1, 2, 3].map(spotIcon);

// A dashed ring: something that is not a current rival, but opened, is coming, or has gone.
const OPENING_MARK = { opened: "+", opening: "+", closed: "×" };
const OPENING_WORD = { opened: "opened", opening: "opening", closed: "closed" };
const openingIcon = (status: OpeningRow["status"]) =>
  L.divIcon({
    className: "",
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div class="open-pin open-pin-${status}">${OPENING_MARK[status]}</div>`,
  });
const OPENING_ICONS = { opened: openingIcon("opened"), opening: openingIcon("opening"), closed: openingIcon("closed") };

function FitHeat({ heat }: { heat: HeatPayload }) {
  const map = useMap();
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) map.fitBounds(heat.bounds);
    else map.flyToBounds(heat.bounds, { duration: 0.9 });
  }, [map, heat]);
  return null;
}

/** Flies back to the whole-city view each time `signal` changes. */
function GoHome({ signal }: { signal: number }) {
  const map = useMap();
  useEffect(() => {
    if (signal === 0) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) map.setView(SEATTLE, 12);
    else map.flyTo(SEATTLE, 12, { duration: 0.9 });
  }, [map, signal]);
  return null;
}

function ClickToPin({ onPick }: { onPick: (lat: number, lon: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

/** Shows the whole search circle while the sonar sweeps, then moves in close on the shops it found. */
function FlyTo({
  pin,
  radius,
  closeUp,
}: {
  pin: { lat: number; lon: number } | null;
  radius: number;
  closeUp: Competitor[] | null;
}) {
  const map = useMap();
  useEffect(() => {
    if (!pin) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const centre = L.latLng(pin.lat, pin.lon);
    if (closeUp) {
      const bounds = L.latLngBounds([centre, ...closeUp.map((c) => L.latLng(c.lat, c.lon))]);
      // On a wide screen, leave the left side free for the shop card that opens there.
      const left = map.getSize().x > 900 ? 400 : 70;
      const options = {
        paddingTopLeft: [left, 90] as [number, number],
        paddingBottomRight: [70, 70] as [number, number],
        maxZoom: 18,
      };
      if (reduce) map.fitBounds(bounds, options);
      else map.flyToBounds(bounds, { ...options, duration: 1.1 });
      return;
    }
    const bounds = centre.toBounds(radius * 2.2);
    if (reduce) map.fitBounds(bounds);
    else map.flyToBounds(bounds, { duration: 0.8 });
  }, [map, pin, radius, closeUp]);
  return null;
}

/** Compass bearing from the pin to a point, in degrees clockwise from north. */
function bearing(pin: { lat: number; lon: number }, c: { lat: number; lon: number }): number {
  const dy = c.lat - pin.lat;
  const dx = (c.lon - pin.lon) * Math.cos((pin.lat * Math.PI) / 180);
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

// The sweep's fading tail: thin wedges behind the leading edge, each fainter than the last.
const point = (deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(100 + 100 * Math.sin(a)).toFixed(2)},${(100 - 100 * Math.cos(a)).toFixed(2)}`;
};
const TAIL = Array.from({ length: 18 }, (_, i) => ({
  d: `M100,100 L${point(-(i + 1) * 5)} A100,100 0 0 1 ${point(-i * 5)} Z`,
  opacity: 0.32 * (1 - i / 18) ** 1.5,
}));

export interface MapViewProps {
  pin: { lat: number; lon: number } | null;
  competitors: Competitor[];
  scores: Record<string, CompetitorScore>;
  radius: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPick: (lat: number, lon: number) => void;
  /** Told which shops the sonar has passed so far, so the list can stay in step with the map. */
  onReveal: (ids: ReadonlySet<string>) => void;
  running: boolean;
  /** The city heat map to draw, or null when it is hidden. */
  heat: HeatPayload | null;
  /** Similar businesses that opened, are opening or closed. Only rows with a position get a pin. */
  openings: OpeningRow[];
  /** Goes up by one each time the app is reset, which sends the map back to the city view. */
  home: number;
  /** True once the list of nearby shops has arrived (it may be empty). */
  searched: boolean;
}

export default function MapView({
  pin,
  competitors,
  scores,
  radius,
  selectedId,
  onSelect,
  onPick,
  onReveal,
  running,
  heat,
  openings,
  home,
  searched,
}: MapViewProps) {
  const heatUrl = useMemo(() => (heat ? heatImage(heat) : ""), [heat]);
  // A shop appears only once the sonar sweep has passed over it.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const revealedRef = useRef<Set<string>>(new Set());
  const icons = useRef(new Map<string, { key: string; icon: L.DivIcon }>());
  const competitorsRef = useRef(competitors);
  const sweepRef = useRef<SVGGElement>(null);
  competitorsRef.current = competitors;

  // A new pin starts a fresh scan.
  useEffect(() => {
    revealedRef.current = new Set();
    icons.current = new Map();
    setRevealed(new Set());
  }, [pin]);

  useEffect(() => onReveal(revealed), [revealed, onReveal]);

  const waiting = competitors.some((c) => !revealed.has(c.id));
  // The sonar turns while shops are still being looked for or revealed, then stops.
  const scanning = Boolean(pin) && ((running && !searched) || waiting);

  useEffect(() => {
    if (!scanning || !pin) return;

    const reveal = (ids: string[]) => {
      if (ids.length === 0) return;
      ids.forEach((id) => revealedRef.current.add(id));
      setRevealed(new Set(revealedRef.current));
    };
    const hidden = () => competitorsRef.current.filter((c) => !revealedRef.current.has(c.id));

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // No sweep: show everything as soon as it is known.
      const timer = window.setInterval(() => reveal(hidden().map((c) => c.id)), 200);
      return () => window.clearInterval(timer);
    }

    const start = performance.now();
    let last = 0;
    let frame = 0;
    const tick = (now: number) => {
      const angle = ((now - start) / SWEEP_MS) * 360;
      sweepRef.current?.setAttribute("transform", `rotate(${(angle % 360).toFixed(1)} 100 100)`);
      const crossed = hidden().filter((c) => {
        const b = bearing(pin, c);
        const next = b + 360 * Math.ceil((last - b) / 360); // first time the sweep reaches b after `last`
        return next <= angle;
      });
      reveal(crossed.map((c) => c.id));
      last = angle;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [scanning, pin]);

  // Draw the toughest rivals last so they sit on top.
  const ordered = useMemo(
    () =>
      competitors
        .filter((c) => revealed.has(c.id))
        .sort((a, b) => (scores[a.id]?.threat ?? -1) - (scores[b.id]?.threat ?? -1)),
    [competitors, scores, revealed],
  );

  const scanBounds = useMemo(
    () => (pin ? L.latLng(pin.lat, pin.lon).toBounds(radius * 2) : null),
    [pin, radius],
  );

  /** One icon per look. Reusing it keeps the building still; a new look replays a small bump. */
  function iconFor(id: string, look: { color: string; width: number; unknown: boolean; reading: boolean; selected: boolean }) {
    const key = JSON.stringify(look);
    const had = icons.current.get(id);
    if (had?.key === key) return had.icon;
    const w = Math.round(look.width);
    const h = Math.round(w * 1.1);
    const cls = `shop ${had ? "shop-settle" : "shop-pop"}${look.reading ? " shop-reading" : ""}${look.selected ? " shop-selected" : ""}`;
    const icon = L.divIcon({
      className: "",
      iconSize: [w, h],
      iconAnchor: [w / 2, h - 3],
      html: `<div class="${cls}" style="width:${w}px;height:${h}px;opacity:${look.unknown ? 0.8 : 1}">${shopSvg(look.color, look.unknown)}</div>`,
    });
    icons.current.set(id, { key, icon });
    return icon;
  }

  return (
    <MapContainer center={SEATTLE} zoom={12} zoomSnap={0.25} zoomControl={false} className="h-full w-full" aria-label="Map of Seattle">
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        maxZoom={19}
      />
      <ClickToPin onPick={onPick} />
      <GoHome signal={home} />

      {heat && heatUrl && (
        <>
          <FitHeat heat={heat} />
          <ImageOverlay url={heatUrl} bounds={heat.bounds} className="heat" interactive={false} />
          {heat.top.map((t, i) => (
            <Marker
              key={`${t.lat},${t.lon}`}
              position={[t.lat, t.lon]}
              icon={SPOT_ICONS[i]}
              alt={`Best area ${i + 1}`}
              zIndexOffset={2000 - i}
              eventHandlers={{ click: () => onPick(t.lat, t.lon) }}
            >
              <Tooltip direction="top" offset={[0, -18]}>
                {t.neighborhood || t.address}
                <span className="text-muted"> score {t.score}. Tap to scan</span>
              </Tooltip>
            </Marker>
          ))}
        </>
      )}
      <FlyTo pin={pin} radius={radius} closeUp={!scanning && competitors.length > 0 ? competitors : null} />

      {pin && (
        <>
          <Circle
            center={[pin.lat, pin.lon]}
            radius={radius}
            interactive={false}
            pathOptions={{ color: TEAL, weight: 2.5, opacity: 0.7, dashArray: "2 9", lineCap: "round", fillColor: TEAL, fillOpacity: 0.06 }}
          />
          {scanning && scanBounds && (
            <SVGOverlay bounds={scanBounds} attributes={{ viewBox: "0 0 200 200", class: "radar" }} interactive={false}>
              <g fill="none" stroke={TEAL} strokeWidth="1.5">
                <circle cx="100" cy="100" r="33.3" opacity="0.35" vectorEffect="non-scaling-stroke" />
                <circle cx="100" cy="100" r="66.6" opacity="0.35" vectorEffect="non-scaling-stroke" />
              </g>
              <g ref={sweepRef}>
                {TAIL.map((w, i) => (
                  <path key={i} d={w.d} fill={TEAL} opacity={w.opacity} />
                ))}
                <path d="M100,100 V0" stroke={TEAL} strokeWidth="3" strokeLinecap="round" opacity="0.95" vectorEffect="non-scaling-stroke" />
              </g>
            </SVGOverlay>
          )}
          <Marker position={[pin.lat, pin.lon]} icon={sitePin} interactive={false} keyboard={false} zIndexOffset={-200} />
        </>
      )}

      {openings.map((r) =>
        r.lat != null && r.lon != null ? (
          <Marker
            key={`${r.name}|${r.url}`}
            position={[r.lat, r.lon]}
            icon={OPENING_ICONS[r.status]}
            alt={`${r.name}, ${OPENING_WORD[r.status]}`}
            zIndexOffset={-100}
            eventHandlers={{ click: () => window.open(r.url, "_blank", "noopener,noreferrer") }}
          >
            <Tooltip direction="top" offset={[0, -16]}>
              {r.name}
              <span className="text-muted">
                {" "}
                {OPENING_WORD[r.status]}
                {r.date ? `, ${r.date}` : ""}
              </span>
            </Tooltip>
          </Marker>
        ) : null,
      )}

      {ordered.map((c, i) => {
        const s = scores[c.id];
        const pending = !s;
        const unknown = s?.status === "no_data" || s?.confidence === "low";
        const selected = selectedId === c.id;
        const width = pending || unknown ? 30 : 30 + (s.threat / 100) * 18;
        const icon = iconFor(c.id, {
          color: pending || unknown ? THREAT_COLORS.none : THREAT_COLORS[threatLevel(s.threat)],
          width: selected ? width + 6 : width,
          unknown: !pending && unknown,
          reading: pending && running,
          selected,
        });
        return (
          <Marker
            key={c.id}
            position={[c.lat, c.lon]}
            icon={icon}
            alt={c.name}
            zIndexOffset={selected ? 1000 : i * 10}
            eventHandlers={{ click: () => onSelect(c.id) }}
          >
            <Tooltip direction="top" offset={[0, -width]}>
              {c.name}
              <span className="text-muted">
                {" "}
                {pending ? (running ? "reading reviews" : "not checked") : unknown ? "not enough info" : `threat ${s.threat}`}
              </span>
            </Tooltip>
          </Marker>
        );
      })}
    </MapContainer>
  );
}
