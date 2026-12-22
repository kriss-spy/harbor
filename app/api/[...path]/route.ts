import { after } from "next/server";
import { handleApi } from "@/lib/api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
type Context = { params: Promise<{ path: string[] }> };
const route = async (req: Request, context: Context) =>
  handleApi(req, (await context.params).path, (work) => after(work));
export { route as GET, route as POST, route as PATCH, route as DELETE };
