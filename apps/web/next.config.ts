import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@arcred/config", "@arcred/sdk"],
};

export default nextConfig;
