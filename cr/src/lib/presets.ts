import { storage } from "./adapters/storage";
import { HttpError, int, oneOf } from "./http";
import { DESTINATIONS, type Destination, type DestinationPreset } from "./types";

/**
 * Where an announcement goes: either a saved preset (`presetId`) or an explicit `destination`.
 * With a preset the destination always comes from the SERVER's copy of the preset; if the request also names a destination it must match, so a stale page cannot send somewhere unexpected.
 * A preset never carries priority or forcing: those rules are checked by the caller exactly as before.
 */
export async function resolveDestination(body: Record<string, unknown>): Promise<{ destination: Destination; preset: DestinationPreset | null }> {
  if (body.presetId === undefined || body.presetId === null) return { destination: oneOf(body.destination, "destination", DESTINATIONS), preset: null };
  const preset = await storage.getPreset(int(body.presetId, "presetId"));
  if (!preset) throw new HttpError(404, "Preset not found (it may have been deleted). Choose a destination again.");
  if (body.destination !== undefined && body.destination !== preset.destination) throw new HttpError(400, `Preset '${preset.name}' now sends to ${preset.destination}, not ${String(body.destination).slice(0, 20)}. Reload the page.`);
  return { destination: preset.destination, preset };
}
