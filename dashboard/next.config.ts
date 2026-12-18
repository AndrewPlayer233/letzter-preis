import type { NextConfig } from "next";

// The dashboard runs fully in the browser (data comes live from Convex),
// so a static export is all Netlify needs to serve.
const nextConfig: NextConfig = {
  output: "export",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
