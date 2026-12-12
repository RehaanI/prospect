import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The demo cache is read at runtime, so it has to ship with the serverless function.
  outputFileTracingIncludes: { "/api/analyze": ["./data/**"] },
};

export default nextConfig;
