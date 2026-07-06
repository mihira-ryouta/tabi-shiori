import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit a self-contained server bundle for containerized deploy (Cloud Run).
  output: "standalone",
};

export default nextConfig;
