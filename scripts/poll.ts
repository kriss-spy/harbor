import { loadEnvFile } from "node:process";
try {
  loadEnvFile(process.env.HARBOR_CONFIG_FILE ?? ".env.local");
} catch {
  /* deployment can inject environment directly */
}
const url = process.env.HARBOR_BASE_URL,
  secret = process.env.CRON_SECRET;
if (!url || !secret)
  throw new Error(
    "Configure HARBOR_BASE_URL and CRON_SECRET in the private environment file.",
  );
const response = await fetch(url.replace(/\/$/, "") + "/api/cron", {
  headers: { Authorization: "Bearer " + secret },
  signal: AbortSignal.timeout(300000),
});
if (!response.ok) throw new Error("Harbor polling returned " + response.status);
const result = await response.json();
console.log(
  "GitHub polling completed; repositories checked: " + result.refreshed.length,
);
