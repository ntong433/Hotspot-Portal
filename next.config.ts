import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // The portal designer accepts a 1 MB logo and a 2 MB background.
      // Leave room for multipart/form-data overhead and the other fields;
      // imageDataUrl() still enforces the per-file limits server-side.
      bodySizeLimit: "6mb",
    },
  },
};

export default nextConfig;
