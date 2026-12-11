import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@bo/shared", "@bo/db", "@bo/agents"],
  poweredByHeader: false,
  eslint: {
    dirs: ["src"],
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
