import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.0.252"],
  serverExternalPackages: ["sharp", "@prisma/client"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
