import type { ReactNode } from "react";

// One hand-drawn set: 24px grid, 2px round strokes, drawn in the current text colour.

function Icon({ children, size = 20, className = "" }: { children: ReactNode; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

type P = { size?: number; className?: string };

export const ShopIcon = (p: P) => (
  <Icon {...p}>
    <path d="M3 7l2-4h14l2 4v1a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" />
    <path d="M5 11.5V20h14v-8.5M10 20v-5h4v5" />
  </Icon>
);
export const ListIcon = (p: P) => (
  <Icon {...p}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4 6h.01M4 12h.01M4 18h.01" />
  </Icon>
);
export const ReportIcon = (p: P) => (
  <Icon {...p}>
    <path d="M6 3h9l4 4v14H6z" />
    <path d="M15 3v4h4M9.5 12h6M9.5 16h6" />
  </Icon>
);
export const IdIcon = (p: P) => (
  <Icon {...p}>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <circle cx="9" cy="11" r="2" />
    <path d="M5.5 16c.6-1.6 1.9-2.4 3.5-2.4s2.9.8 3.5 2.4M15 10h3.5M15 14h3.5" />
  </Icon>
);
export const PinIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </Icon>
);
export const SonarIcon = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="4" />
    <path d="M12 12l6-6" />
  </Icon>
);
export const StarIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z" />
  </Icon>
);
export const BulbIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />
    <path d="M10 20h4" />
  </Icon>
);
export const TrophyIcon = (p: P) => (
  <Icon {...p}>
    <path d="M8 4h8v5a4 4 0 0 1-8 0z" />
    <path d="M8 6H5a3 3 0 0 0 3 3M16 6h3a3 3 0 0 1-3 3M12 13v4M8.5 20h7" />
  </Icon>
);
export const WarningIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 4L3 19h18z" />
    <path d="M12 10v4M12 16.6v.1" />
  </Icon>
);
export const PeopleIcon = (p: P) => (
  <Icon {...p}>
    <circle cx="9" cy="8" r="3" />
    <path d="M3 20a6 6 0 0 1 12 0" />
    <circle cx="17.5" cy="9.5" r="2.3" />
    <path d="M17.5 14.5a4 4 0 0 1 4 4" />
  </Icon>
);
export const BusIcon = (p: P) => (
  <Icon {...p}>
    <rect x="5" y="4" width="14" height="13" rx="3" />
    <path d="M5 11h14M8 17v2.5M16 17v2.5M8.5 14h.1M15.5 14h.1" />
  </Icon>
);
export const BriefcaseIcon = (p: P) => (
  <Icon {...p}>
    <rect x="3" y="8" width="18" height="12" rx="2.5" />
    <path d="M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
  </Icon>
);
export const HomeIcon = (p: P) => (
  <Icon {...p}>
    <path d="M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5" />
  </Icon>
);
export const BagIcon = (p: P) => (
  <Icon {...p}>
    <path d="M6 8h12l1 12H5z" />
    <path d="M9 8V7a3 3 0 0 1 6 0v1" />
  </Icon>
);
export const NewsIcon = (p: P) => (
  <Icon {...p}>
    <rect x="4" y="5" width="16" height="14" rx="2.5" />
    <path d="M8 9h5M8 13h8M8 16h5" />
  </Icon>
);
export const ThumbIcon = ({ down, ...p }: P & { down?: boolean }) => (
  <Icon {...p}>
    <g transform={down ? "rotate(180 12 12)" : undefined}>
      <path d="M7 11v9H4v-9zM7 11l4-7a2 2 0 0 1 2.6 2.3L13 10h5a2 2 0 0 1 2 2.4l-1.2 6a2 2 0 0 1-2 1.6H7" />
    </g>
  </Icon>
);
export const ClockIcon = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icon>
);
export const LinkIcon = (p: P) => (
  <Icon {...p}>
    <path d="M9.5 14.5l5-5M10.5 7l1.5-1.5a4 4 0 0 1 5.6 5.6L16 12.7M13.5 17L12 18.5a4 4 0 0 1-5.6-5.6L8 11.3" />
  </Icon>
);
export const CloseIcon = (p: P) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);
export const CheckIcon = (p: P) => (
  <Icon {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);
export const ChevronIcon = (p: P) => (
  <Icon {...p}>
    <path d="M6 9l6 6 6-6" />
  </Icon>
);
export const SoundIcon = ({ off, ...p }: P & { off?: boolean }) => (
  <Icon {...p}>
    <path d="M4 9.5h3L12 5v14l-5-4.5H4z" />
    {off ? <path d="M16 9.5l4.5 5M20.5 9.5l-4.5 5" /> : <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />}
  </Icon>
);

export const FlameIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 21a6 6 0 0 1-6-6c0-2.5 1.5-4 3-5.5 0 1.5.8 2.5 2 3C10.5 9 11.5 5.5 13 3c.5 3 5 6 5 12a6 6 0 0 1-6 6z" />
  </Icon>
);

// Business types
export const CoffeeIcon = (p: P) => (
  <Icon {...p}>
    <path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2.5M12 3v2.5" />
  </Icon>
);
export const CupcakeIcon = (p: P) => (
  <Icon {...p}>
    <path d="M7 12.5h10L15.5 20h-7z" />
    <path d="M6.5 12.5A3 3 0 0 1 7.5 7a4.5 4.5 0 0 1 9 0 3 3 0 0 1 1 5.5M12 2.5v1" />
  </Icon>
);
export const ForkIcon = (p: P) => (
  <Icon {...p}>
    <path d="M6 3v6a2.5 2.5 0 0 0 5 0V3M8.5 3v18M17 21V3c-2 1.5-3 4-3 7.5h3" />
  </Icon>
);
export const GlassIcon = (p: P) => (
  <Icon {...p}>
    <path d="M5 4h14l-7 8.5zM12 12.5V20M8 20h8" />
  </Icon>
);
export const DumbbellIcon = (p: P) => (
  <Icon {...p}>
    <path d="M3 9.5v5M6.5 7v10M17.5 7v10M21 9.5v5M6.5 12h11" />
  </Icon>
);
export const ScissorsIcon = (p: P) => (
  <Icon {...p}>
    <circle cx="6" cy="7" r="2.5" />
    <circle cx="6" cy="17" r="2.5" />
    <path d="M8 8.5L20 18M8 15.5L20 6" />
  </Icon>
);

/** A drawn face whose mouth follows the mood: 3 happy, 2 content, 1 unsure, 0 sad. */
export function FaceIcon({ mood, size = 28, className = "" }: { mood: 0 | 1 | 2 | 3; size?: number; className?: string }) {
  const mouth = ["M8.5 16.5c2-2 5-2 7 0", "M8.5 15.5h7", "M8.5 14.5c2 1.5 5 1.5 7 0", "M8 14c2 3.5 6 3.5 8 0"][mood];
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M9 9.5v1M15 9.5v1" />
      <path d={mouth} />
    </Icon>
  );
}

/** The logo: a little submarine. Drawn in fixed brand colours. */
export function Submarine({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 34) / 48} viewBox="0 0 48 34" fill="none" aria-hidden="true">
      <g stroke="#E6F1F2" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M23 10V4h6" />
        <path d="M19 10h10v4H19z" fill="#173A3E" />
        <rect x="6" y="13" width="34" height="17" rx="8.5" fill="#2CB5AC" />
        <path d="M40 21.5h3M45 16v11" />
        <circle cx="16" cy="21.5" r="3" fill="#0B1A22" />
        <circle cx="26" cy="21.5" r="3" fill="#0B1A22" />
      </g>
    </svg>
  );
}
