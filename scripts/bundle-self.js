// Some hosts (Vercel) cannot require() an ES module, and @selfxyz/agent-sdk requires one
// (@noble/ed25519). Pre-package the SDK into a single CommonJS file at build time.
const path = require("path");
require("esbuild")
  .build({
    entryPoints: [require.resolve("@selfxyz/agent-sdk")],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    outfile: path.join(__dirname, "..", "service", "vendor", "self-agent-sdk.cjs"),
    logLevel: "warning",
  })
  .catch(() => process.exit(1));
