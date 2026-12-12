import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit", display: "swap" });

export const metadata: Metadata = {
  title: "SpotScore: find a great spot for your shop",
  description:
    "Tap a spot in Seattle, say what you want to open, and see who is nearby and how to beat them. Every number links to where it came from.",
};

export const viewport: Viewport = { themeColor: "#0b1a22" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={outfit.variable}>
      <body>{children}</body>
    </html>
  );
}
