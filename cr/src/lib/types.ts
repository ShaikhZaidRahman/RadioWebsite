export type Role = "admin" | "operator" | "rj";
export type Destination = "PA_ONLY" | "WEB_ONLY" | "BOTH";
export type Priority = "normal" | "priority";
export type AnnouncementStatus = "draft" | "active" | "archived";
export type QueueStatus = "pending" | "playing" | "completed" | "cancelled" | "failed";

export const DESTINATIONS: Destination[] = ["PA_ONLY", "WEB_ONLY", "BOTH"];
export const PRIORITIES: Priority[] = ["normal", "priority"];
export const DESTINATION_LABEL: Record<Destination, string> = {
  PA_ONLY: "PA only",
  WEB_ONLY: "Web radio only",
  BOTH: "PA + web radio",
};
export const CATEGORIES = ["General", "Campus notice", "Events", "Academic", "Safety", "Station ID", "Sponsor"];

/** canForce: this user was granted the forced-announcement permission (users.can_force). Read from the database on every request. */
export interface SessionUser { id: number; username: string; displayName: string; role: Role; canForce: boolean; canMic?: boolean }

export interface AnnouncementRow {
  id: number; title: string; description: string; category: string; filename: string; mime: string;
  size_bytes: number; duration_sec: number | null; status: AnnouncementStatus; source: "upload" | "tts" | "sample";
  created_by: string; created_at: string;
  /** 1 = may be chosen by the random announcements feature (also needs its category enabled). Default 0. */
  random_enabled: number;
  /** Last day the clip may be played, 'YYYY-MM-DD' in the station time zone (inclusive). null = never expires. */
  expires_on: string | null;
  /** Added by GET /api/announcements: true once the local date (station time zone) is after expires_on. */
  expired?: boolean;
}
export interface AnnouncementFilter { q?: string; category?: string; status?: AnnouncementStatus }
export interface DestinationPreset { id: number; name: string; destination: Destination; created_by: string; created_at: string }
export interface PronunciationEntry { id: number; word: string; spoken: string; created_by: string; created_at: string }
export interface QuietDate { date: string; note: string; created_by: string; created_at: string }
export interface EventDay { date: string; clips: { id: number; title: string }[] }
export interface QueueRow {
  id: number; announcement_id: number | null; title: string; destination: Destination; priority: Priority;
  requested_by: string; created_at: string; status: QueueStatus; result: string | null; duration_sec: number;
  mode: "simulated" | "live"; started_at: string | null; finished_at: string | null; dispatched_at: string | null;
}
export interface ScheduleRow {
  id: number; announcement_id: number | null; title: string; destination: Destination; priority: Priority;
  run_at: string; created_by: string; created_at: string; status: "scheduled" | "queued" | "cancelled" | "skipped";
  created_by_user_id?: number | null;
}
export interface LogRow {
  id: number; ts: string; operator: string; action: string; announcement_title: string | null;
  destination: Destination | null; priority: Priority | null; status: string; detail: string | null;
}
export interface LogFilter { from?: string; to?: string; operator?: string; action?: string; status?: string; limit?: number }

export interface TrackInfo { artist: string; title: string; album: string; playlist: string; elapsed: number; duration: number; /** Absolute http(s) artwork URL from AzuraCast song.art, or null/absent when none. */ art?: string | null }
export interface StationSnapshot {
  mode: "live" | "demo";
  reason: string | null;
  online: boolean;
  stationName: string;
  nowPlaying: TrackInfo | null;
  history: { artist: string; title: string; playedAt: string }[];
  isLiveDj: boolean;
  djName: string | null;
  listeners: number | null;
  streamUrl: string | null;
  streamOk: boolean | null;
  uptime: string | null;
  fallbackActive: boolean | null;
  fetchedAt: string;
}
export interface StationResponse {
  station: StationSnapshot;
  announcement: { playing: QueueRow | null; pending: number };
  backend: { name: string; simulated: boolean; note: string | null; reachable: boolean | null; reachableMessage: string | null };
  azuraConfigured: boolean;
  /** Origin of the configured AzuraCast (no credentials, no key), or null when not configured. */
  azuraOrigin: string | null;
  worker: { mode: "embedded" | "external" | "off"; running: boolean; lastBeatAt: string | null };
}

// ---- website contract (E) ----
export type RequestStatus = "pending" | "approved" | "rejected" | "played";
export const REQUEST_STATUSES: RequestStatus[] = ["pending", "approved", "rejected", "played"];
/** Allowed moderation moves. "played" is only a label an operator sets by hand: nothing here plays a song. */
export const REQUEST_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = { pending: ["approved", "rejected"], approved: ["played", "rejected"], rejected: ["pending"], played: [] };
export interface SongRequestRow {
  id: number; song: string; artist: string; requester_name: string; message: string; contact: string; status: RequestStatus;
  created_at: string; moderated_by: string | null; moderated_at: string | null; note: string | null;
}
export type ContentKind = "shows" | "rjs" | "podcasts";
export const CONTENT_KINDS: ContentKind[] = ["shows", "rjs", "podcasts"];
/** Writable text columns per kind (whitelist: column names are never taken from a request). Every kind also has slug, status, id, updated_at. */
export const CONTENT_FIELDS: Record<ContentKind, { name: string; max: number; required: boolean }[]> = {
  shows: [{ name: "title", max: 120, required: true }, { name: "description", max: 2000, required: false }, { name: "schedule_text", max: 200, required: false },
    { name: "rj_slug", max: 60, required: false }, { name: "category", max: 40, required: false }, { name: "social", max: 500, required: false }],
  rjs: [{ name: "name", max: 120, required: true }, { name: "bio", max: 2000, required: false }, { name: "social", max: 500, required: false }],
  podcasts: [{ name: "title", max: 120, required: true }, { name: "description", max: 2000, required: false }, { name: "url", max: 500, required: false },
    { name: "show_slug", max: 60, required: false }, { name: "rj_slug", max: 60, required: false }, { name: "category", max: 40, required: false },
    { name: "published_on", max: 10, required: false }, { name: "duration_sec", max: 6, required: false }],
};
export type ContentRow = { id: number; slug: string; status: "published" | "hidden"; updated_at: string } & Record<string, string | number>;

// ---- emergency output (migration 011) ----
export interface EmergencySettings { enabled: boolean; announcement_id: number | null; announcement_title: string | null; updated_by: string; updated_at: string }
export type EmergencyState = "active" | "stopped" | "completed" | "lost";
export interface EmergencyEvent { id: number; announcement_id: number | null; title: string; started_by: string; started_at: string; mode: "simulated" | "live"; state: EmergencyState; ended_at: string | null; ended_by: string | null; result: string | null }

// ---- random announcements (migration 007) ----
export interface RandomSettings {
  enabled: boolean; paused: boolean; timezone: string; allowed_from: string; allowed_to: string;
  min_gap_minutes: number; max_gap_minutes: number; allow_during_live_dj: boolean;
  next_due_at: number; last_trigger_at: number; last_announcement_id: number | null; last_skip_reason: string | null;
  updated_by: string; updated_at: string;
}
export interface RandomCategoryRule { category: string; enabled: boolean; destination: Destination }
