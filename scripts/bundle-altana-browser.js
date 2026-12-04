// Pre-package the Altana SDK for the browser (passkey wallet page): web/vendor/altana-browser.js
const path = require("path");
require("esbuild")
  .build({
    stdin: {
      contents: `export { createClient, CELO_SEPOLIA, CELO, createPasskeyWallet, recoverFromPasskey, serializeSession, deserializeSession, signerFromPrivateKey } from "@altananetwork/sdk";`,
      resolveDir: path.join(__dirname, ".."),
    },
    bundle: true,
    platform: "browser",
    format: "esm",
    target: "es2022",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
    outfile: path.join(__dirname, "..", "web", "vendor", "altana-browser.js"),
    logLevel: "warning",
  })
  .then(() => console.log("web/vendor/altana-browser.js written"))
  .catch(() => process.exit(1));
