import { fileURLToPath } from "node:url";

export default {
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: { root: fileURLToPath(new URL(".", import.meta.url)) },
  outputFileTracingExcludes: {
    "/*": ["./.local/**/*", "./roster.local.json"],
    "next-server": ["./.local/**/*", "./roster.local.json"],
  },
};
