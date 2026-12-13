import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const rootEnv = path.join(__dirname, "../../.env");
if (fs.existsSync(rootEnv)) {
  for (const line of fs.readFileSync(rootEnv, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

const nextConfig: NextConfig = {
  transpilePackages: ["@bo/shared", "@bo/db", "@bo/agents"],
  poweredByHeader: false,
  devIndicators: false,
  async redirects() {
    return [{ source: "/app/dashboard", destination: "/app", permanent: true }];
  },
  eslint: {
    dirs: ["src"],
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
