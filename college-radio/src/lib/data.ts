// Types, helpers and SAMPLE data. The sample data below is only the labelled fallback: pages read through src/lib/siteContent.ts,
// which uses the Control Room when CONTROL_ROOM_API_URL and CONTROL_ROOM_READ_KEY are set and reachable.
export type Programme = { id: string; slug: string; name: string; rj: string; day: number; start: string; end: string; description: string; hue: number; art?: string };
export type RJ = { id: string; photo?: string; name: string; show: string; showSlug?: string; bio: string; social: { label: string; href: string }[] };
export type Episode = { id: string; art?: string; host: string; duration?: number; title: string; show: string; description: string; date: string; category: string; audioUrl?: string };
export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
export const days = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
export const rjs: RJ[] = [
  { id: "aanya", name: "Aanya Sen", show: "Morning Static", showSlug: "morning-static", bio: "Third-year English major who plays indie and talks campus news before first lecture.", social: [{ label: "Instagram", href: "https://instagram.com" }] },
  { id: "rohan", name: "Rohan Das", show: "Night Shift", showSlug: "night-shift", bio: "Mass communication student. Late-night conversations and lo-fi sets.", social: [{ label: "Instagram", href: "https://instagram.com" }] },
  { id: "meera", name: "Meera Iyer", show: "The Syllabus", showSlug: "the-syllabus", bio: "Interviews faculty and alumni about what they wish they knew in first year.", social: [{ label: "LinkedIn", href: "https://linkedin.com" }] },
  { id: "kabir", name: "Kabir Roy", show: "Full Time", showSlug: "full-time", bio: "Covers inter-college sports with live match talk and player interviews.", social: [{ label: "X", href: "https://x.com" }] },
];
const p = (id: string, name: string, rj: string, day: number, start: string, end: string, description: string, hue: number): Programme => ({ id, slug: slugify(name), name, rj, day, start, end, description, hue });
export const programmes: Programme[] = [
  ...[0,1,2,3,4].map(d => p(`ms${d}`, "Morning Static", "Aanya Sen", d, "08:00", "09:00", "Indie tracks and the day's campus headlines.", 190)),
  p("ns1", "Night Shift", "Rohan Das", 1, "21:00", "23:00", "Lo-fi, late-night chat and listener requests.", 265),
  p("sy3", "The Syllabus", "Meera Iyer", 3, "17:00", "18:00", "Faculty and alumni on study, careers and mistakes.", 230),
  p("ft5", "Full Time", "Kabir Roy", 5, "16:00", "17:30", "Match talk and results from inter-college fixtures.", 150),
  p("ns6", "Night Shift", "Rohan Das", 6, "21:00", "23:00", "Weekend edition with extended sets.", 265),
];
export const episodes: Episode[] = [
  { id: "e1", host: "Meera Iyer", duration: 40, audioUrl: "/demo/sample-episode.mp3", title: "Orientation week, explained", show: "The Syllabus", description: "What first-years should actually do in week one. (Demo audio: a 40-second test tone, not a real recording.)", date: "2026-11-20", category: "Campus" },
  { id: "e2", host: "Kabir Roy", duration: 1980, title: "Inside the inter-college finals", show: "Full Time", description: "Post-match reactions with the winning captain.", date: "2026-11-14", category: "Sports" },
  { id: "e3", host: "Aanya Sen", duration: 3300, title: "Rainy day playlist", show: "Morning Static", description: "An hour of songs for the monsoon commute.", date: "2026-11-02", category: "Music" },
];
export const getRJ = (id: string) => rjs.find(r => r.id === id);
export const getEpisode = (id: string) => episodes.find(e => e.id === id);
/** Everything the public pages render. Same shape for sample data and for Control Room data. */
export type SiteData = { programmes: Programme[]; rjs: RJ[]; shows: Show[]; episodes: Episode[] };
export const pick = {
  rj: (d: SiteData, id: string) => d.rjs.find(r => r.id === id),
  show: (d: SiteData, slug: string) => d.shows.find(s => s.slug === slug),
  episode: (d: SiteData, id: string) => d.episodes.find(e => e.id === id),
  slotsOf: (d: SiteData, slug: string) => d.programmes.filter(p => p.slug === slug).sort((a, b) => a.day - b.day || a.start.localeCompare(b.start)),
  showsOfRj: (d: SiteData, rjName: string) => d.programmes.filter(p => p.rj === rjName),
};

export type Show = { slug: string; name: string; rjId: string; category: string; description: string; hue: number; art?: string; social: { label: string; href: string }[] };
export const shows: Show[] = [
  { slug: "morning-static", name: "Morning Static", rjId: "aanya", category: "Music", hue: 190, description: "Your weekday wake-up: indie and alternative tracks, a quick roundup of campus headlines, and the occasional guest from the canteen queue.", social: [{ label: "Instagram", href: "https://instagram.com" }] },
  { slug: "night-shift", name: "Night Shift", rjId: "rohan", category: "Talk and chill", hue: 265, description: "Lo-fi sets, late-night conversations and listener requests for anyone still awake after hostel curfew.", social: [{ label: "Instagram", href: "https://instagram.com" }, { label: "YouTube", href: "https://youtube.com" }] },
  { slug: "the-syllabus", name: "The Syllabus", rjId: "meera", category: "Campus", hue: 230, description: "Faculty and alumni talk about study habits, careers and the mistakes they would not repeat.", social: [{ label: "LinkedIn", href: "https://linkedin.com" }] },
  { slug: "full-time", name: "Full Time", rjId: "kabir", category: "Sports", hue: 150, description: "Match talk, results and player interviews from inter-college fixtures.", social: [{ label: "X", href: "https://x.com" }] },
];
export const getShow = (slug: string) => shows.find(s => s.slug === slug);
export const sampleData: SiteData = { programmes, rjs, shows, episodes };
export const slotsOf = (showName: string) => programmes.filter(p => p.name === showName).sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
export const sampleHistory = [{ title: "Sample Track One", artist: "Sample Artist" }, { title: "Sample Track Two", artist: "Sample Artist" }, { title: "Sample Track Three", artist: "Sample Artist" }];
export const fmtDuration = (s: number) => { const t = Math.max(0, Math.floor(s)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`; };
