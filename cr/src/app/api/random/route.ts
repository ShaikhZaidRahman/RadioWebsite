import { NextResponse } from "next/server";
import { backend } from "@/lib/adapters/announcement";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, oneOf } from "@/lib/http";
import { nextDueAfter, validateRandomSettings } from "@/lib/random";
import { CATEGORIES, DESTINATIONS, type Destination } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Random announcements: read (operator, admin) and change (admin). Disabled by default. Docs: docs/RANDOM_ANNOUNCEMENTS.md */
export async function GET() {
  return handle(async () => {
    const g = await guard("random:view");
    if (!g.ok) return g.res;
    const [settings, categories, clips, recent] = await Promise.all([storage.getRandomSettings(), storage.listRandomCategories(), storage.listAnnouncements(false),
      storage.listLogs({ action: "random_trigger", limit: 10 })]);
    return NextResponse.json({
      settings, categories, recent,
      clips: clips.filter((a) => a.status === "active").map((a) => ({ id: a.id, title: a.title, category: a.category, random_enabled: a.random_enabled === 1 })),
      backend: { name: backend.name, simulated: backend.simulated },
    });
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard("random:manage", { mutating: true });
    if (!g.ok) return g.res;
    const body = await readJson(req);
    const v = validateRandomSettings(body);
    const prev = await storage.getRandomSettings();
    const patch: Parameters<typeof storage.updateRandomSettings>[0] = { ...v };
    // Switching on starts a fresh random countdown: nothing fires the instant it is enabled.
    if (v.enabled && !prev.enabled) { patch.next_due_at = nextDueAfter(Date.now(), v, Math.random); patch.last_skip_reason = null; }
    if (body.categories !== undefined) {
      if (!Array.isArray(body.categories)) throw new HttpError(400, "categories must be a list");
      const seen = new Set<string>();
      const rules = body.categories.map((c: unknown) => {
        const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
        const category = oneOf(o.category, "category", CATEGORIES);
        if (seen.has(category)) throw new HttpError(400, `category '${category}' appears twice`);
        seen.add(category);
        if (typeof o.enabled !== "boolean") throw new HttpError(400, "category enabled must be true or false");
        return { category, enabled: o.enabled, destination: oneOf(o.destination, "destination", DESTINATIONS) as Destination };
      });
      for (const r of rules) await storage.setRandomCategory(r.category, r.enabled, r.destination);
      await storage.addLog({ operator: g.user.displayName, action: "random_categories", status: "success",
        detail: "Allowed categories: " + (rules.filter((r) => r.enabled).map((r) => `${r.category} -> ${r.destination}`).join(", ") || "none") });
    }
    await storage.updateRandomSettings(patch, g.user.displayName);
    await storage.addLog({ operator: g.user.displayName, action: "random_settings", status: "success",
      detail: `Random announcements ${v.enabled ? "ENABLED" : "disabled"}; hours ${v.allowed_from}-${v.allowed_to} ${v.timezone}; gap ${v.min_gap_minutes}-${v.max_gap_minutes} min; during live RJ: ${v.allow_during_live_dj ? "ALLOWED" : "not allowed"}` });
    return NextResponse.json({ settings: await storage.getRandomSettings(), categories: await storage.listRandomCategories() });
  });
}
