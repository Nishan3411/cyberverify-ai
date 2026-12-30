import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export",
  // A running server serves `out`. A preview build goes beside it.
  ...(process.env.OUT ? { distDir: process.env.OUT } : {}),
  trailingSlash: true,
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
};

export default config;
