import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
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
