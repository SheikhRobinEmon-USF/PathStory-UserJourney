import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export",
  agentRules: false,
  trailingSlash: true,
  basePath: process.env.PATHSTORY_BASE_PATH ?? "",
  transpilePackages: ["@pathstory/web", "@pathstory/contracts"],
  experimental: { cpus: 2 },
  devIndicators: false,
  poweredByHeader: false,
};

export default config;
