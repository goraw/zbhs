import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  eslint: {
    ignoreDuringBuilds: true
  },
  typescript: {
    ignoreBuildErrors: true
  },
  experimental: {
    cpus: 1, // Bound build workers on the shared, small Lightsail host.
    serverActions: {
      bodySizeLimit: "2mb"
    }
  }
};

export default nextConfig;
