import { storage } from "@/lib/adapters/storage";
import { handle } from "@/lib/guard";
import { imageResponse } from "@/lib/images";
import { CONTENT_KINDS } from "@/lib/types";
import { websiteAuth } from "@/lib/website";

export const dynamic = "force-dynamic";

/** Picture bytes for the website's server (read key). Only pictures of PUBLISHED items are served. */
export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  return handle(async () => {
    const denied = await websiteAuth(req, "read");
    if (denied) return denied;
    const { name } = await ctx.params;
    const lists = await Promise.all(CONTENT_KINDS.map((k) => storage.listContent(k, true)));
    return imageResponse(lists.flat().some((i) => i.image === name) ? name : null);
  });
}
