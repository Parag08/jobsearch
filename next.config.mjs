import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    // The consent screen must never be framed by another site.
    return [{ source: "/oauth/authorize", headers: [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    ] }];
  },
  webpack(config) {
    config.module.rules.push({
      include: fileURLToPath(new URL("./lib/mcp/skills/", import.meta.url)),
      test: /\.md$/,
      resourceQuery: /^\?raw$/,
      type: "asset/source",
    });
    return config;
  },
};

export default nextConfig;
