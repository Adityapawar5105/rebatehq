import type { NextConfig } from "next";

// Open Playground (blueprint section 22, item 44): PLAYGROUND_BUILD=1 builds only the files ending in .try.tsx
// (app/layout.try.tsx and app/page.try.tsx) as a static export for try.rebatehq.app. Every app route, route handler,
// proxy.ts and the offline worker are left out, because pageExtensions decides which files are routes.
// scripts/build-playground.mjs runs it and adds the engine files and the security headers.
const playground: NextConfig = {
  output: "export",
  distDir: ".next-playground",
  // Two entries on purpose: Next passes a one-entry list to its app loader as a plain string, which it cannot read.
  pageExtensions: ["try.tsx", "try.ts"],
  poweredByHeader: false,
  images: { unoptimized: true },
};

const nextConfig: NextConfig = process.env.PLAYGROUND_BUILD === "1" ? playground : {
  env: { NEXT_PUBLIC_BUILD_REVISION: process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || "unknown" },
  poweredByHeader: false,
  serverExternalPackages: ["pg"],
  // The restricted database login verifies Supabase's certificate from this file (sslrootcert=/var/task/certs/...).
  // Netlify ships it through netlify.toml included_files; this ships it on Vercel and any other Node host.
  outputFileTracingIncludes: { "/**": ["./certs/supabase-root-ca.crt"] },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }
      ]
    }, {
      // The engine files (worker, DuckDB-Wasm) are same-origin only, as netlify.toml sets for Netlify.
      source: "/spike/:path*",
      headers: [{ key: "Cross-Origin-Resource-Policy", value: "same-origin" }]
    }];
  }
};

export default nextConfig;
