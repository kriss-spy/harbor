import { z } from "zod";
import { DomainError } from "./errors";

const videoId = z.union([
  z.object({ bvid: z.string().regex(/^BV[a-zA-Z0-9]{10}$/) }).strict(),
  z.object({ aid: z.string().regex(/^[1-9]\d{0,18}$/) }).strict(),
]);
const id = z.number().int().positive().safe();
const pages = z.array(z.object({ page: id, cid: id }));
const metadata = z.object({
  code: z.literal(0),
  data: z.object({
    aid: id,
    bvid: z.string(),
    pages,
  }),
});

// The embed can serve a playable error.mp4 when its own part lookup fails.
export async function bilibiliPart(
  params: URLSearchParams,
  signal: AbortSignal,
) {
  const video = videoId.parse({
    ...(params.has("bvid") && { bvid: params.get("bvid") }),
    ...(params.has("aid") && { aid: params.get("aid") }),
  });
  const page = Number(
    z
      .string()
      .regex(/^[1-9]\d{0,3}$/)
      .parse(params.get("p") ?? "1"),
  );
  const query = new URLSearchParams(video);
  async function lookup(endpoint: string) {
    const url = new URL(endpoint, "https://api.bilibili.com");
    url.search = query.toString();
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(2800)]),
    });
    if (!response.ok) throw new Error("Bilibili lookup failed");
    return response.json();
  }

  let parts: z.infer<typeof pages>;
  let aid: number | undefined;
  try {
    const { data } = metadata.parse(await lookup("/x/web-interface/view"));
    if (
      "bvid" in video
        ? video.bvid !== data.bvid
        : video.aid !== String(data.aid)
    )
      throw new Error("Unexpected Bilibili video");
    parts = data.pages;
    aid = data.aid;
  } catch {
    // The smaller part list also works when the video details are unavailable.
    try {
      const listing = await lookup("/x/player/pagelist");
      parts = z.object({ code: z.literal(0), data: pages }).parse(listing).data;
    } catch {
      throw new DomainError(502, "Could not load Bilibili video details.");
    }
  }
  const part = parts.find((part) => part.page === page);
  if (!part) throw new DomainError(404, "Bilibili video part not found.");
  return { aid, cid: part.cid };
}
