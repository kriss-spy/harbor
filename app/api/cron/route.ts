import { advanceUpdate } from "@/lib/updates";
import { refreshDueDistributions } from "@/lib/distribution-sync";
import { syncDueIntegrations } from "@/lib/integrations";
import { sameSecret } from "@/lib/auth";
import { refreshDue } from "@/lib/github";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (
    !token ||
    !process.env.CRON_SECRET ||
    !sameSecret(token, process.env.CRON_SECRET)
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  const [refreshed, integrations, downloads] = await Promise.all([
    refreshDue(),
    syncDueIntegrations(),
    refreshDueDistributions(),
    advanceUpdate().catch(() => undefined),
  ]);
  return Response.json({ refreshed, integrations, downloads });
}
