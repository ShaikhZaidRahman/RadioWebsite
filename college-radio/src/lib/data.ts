// Types, helpers and SAMPLE data. The sample data below is only the labelled fallback: pages read through src/lib/siteContent.ts,
// which uses the Control Room when CONTROL_ROOM_API_URL and CONTROL_ROOM_READ_KEY are set and reachable.
export type Programme = { id: string; slug: string; name: string; rj: string; day: number; start: string; end: string; description: string; hue: number; art?: string };
export type RJ = { id: string; photo?: string; name: string; show: string; showSlug?: string; bio: string; social: { label: string; href: string }[] };
export type Episode = { id: string; art?: string; host: string; duration?: number; title: string; show: string; description: string; date: string; category: string; audioUrl?: string };
export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
export const days = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
export const rjs: RJ[] = [
  { id: "aanya", photo: "/demo/rj-aanya.svg", name: "Aanya Sen", show: "Morning Static", showSlug: "morning-static", bio: "Survives 8 a.m. lectures on chai and indie music, and brings you the campus gossip worth hearing.", social: [] },
  { id: "rohan", photo: "/demo/rj-rohan.svg", name: "Rohan Das", show: "Night Shift", showSlug: "night-shift", bio: "Stays up with everyone cramming for tomorrow’s paper. Lo-fi, pep talks and your requests.", social: [] },
  { id: "meera", photo: "/demo/rj-meera.svg", name: "Meera Iyer", show: "The Syllabus", showSlug: "the-syllabus", bio: "Asks seniors and faculty how they got through exams, internships and that first-year panic.", social: [] },
  { id: "kabir", photo: "/demo/rj-kabir.svg", name: "Kabir Roy", show: "Full Time", showSlug: "full-time", bio: "Lives for fest week and match day. Scores, banter and the players’ side of the story.", social: [] },
];
const p = (id: string, name: string, rj: string, day: number, start: string, end: string, description: string, hue: number): Programme => ({ id, slug: slugify(name), name, rj, day, start, end, description, hue, art: `/demo/show-${slugify(name)}.svg` });
export const programmes: Programme[] = [
  ...[0,1,2,3,4].map(d => p(`ms${d}`, "Morning Static", "Aanya Sen", d, "08:00", "09:00", "Indie tracks and the day's campus headlines.", 190)),
  p("ns1", "Night Shift", "Rohan Das", 1, "21:00", "23:00", "Lo-fi, late-night chat and listener requests.", 265),
  p("sy3", "The Syllabus", "Meera Iyer", 3, "17:00", "18:00", "Faculty and alumni on study, careers and mistakes.", 230),
  p("ft5", "Full Time", "Kabir Roy", 5, "16:00", "17:30", "Match talk and results from inter-college fixtures.", 150),
  p("ns6", "Night Shift", "Rohan Das", 6, "21:00", "23:00", "Weekend edition with extended sets.", 265),
];
export const episodes: Episode[] = [
  { id: "e1", art: "/demo/ep-orientation.svg", host: "Meera Iyer", duration: 40, audioUrl: "/demo/sample-episode.mp3", title: "Orientation week, explained", show: "The Syllabus", description: "Your first week at iLEAD: finding your people, your classes and your feet.", date: "2026-11-20", category: "Campus" },
  { id: "e2", art: "/demo/ep-finals.svg", host: "Kabir Roy", duration: 1980, title: "Inside the inter-college finals", show: "Full Time", description: "Full-time whistle: the winning captain on nerves, noise and celebrating after.", date: "2026-11-14", category: "Sports" },
  { id: "e3", art: "/demo/ep-rainy.svg", host: "Aanya Sen", duration: 3300, title: "Rainy day playlist", show: "Morning Static", description: "An hour of songs to breathe to between revision sessions.", date: "2026-11-02", category: "Music" },
];
export const getRJ = (id: string) => rjs.find(r => r.id === id);
export const getEpisode = (id: string) => episodes.find(e => e.id === id);
/** Everything the public pages render. Same shape for sample data and for Control Room data. */
export type SiteData = { programmes: Programme[]; rjs: RJ[]; shows: Show[]; episodes: Episode[]; demo?: { shows: boolean; rjs: boolean; episodes: boolean } };
export const pick = {
  rj: (d: SiteData, id: string) => d.rjs.find(r => r.id === id),
  show: (d: SiteData, slug: string) => d.shows.find(s => s.slug === slug),
  episode: (d: SiteData, id: string) => d.episodes.find(e => e.id === id),
  slotsOf: (d: SiteData, slug: string) => d.programmes.filter(p => p.slug === slug).sort((a, b) => a.day - b.day || a.start.localeCompare(b.start)),
  showsOfRj: (d: SiteData, rjName: string) => d.programmes.filter(p => p.rj === rjName),
};

export type Show = { slug: string; name: string; rjId: string; category: string; description: string; hue: number; art?: string; social: { label: string; href: string }[] };
export const shows: Show[] = [
  { slug: "morning-static", art: "/demo/show-morning-static.svg", name: "Morning Static", rjId: "aanya", category: "Music", hue: 190, description: "Your wake-up before the first lecture: fresh tracks, fest plans and what’s buzzing at iLEAD.", social: [] },
  { slug: "night-shift", art: "/demo/show-night-shift.svg", name: "Night Shift", rjId: "rohan", category: "Talk and chill", hue: 265, description: "Exam tomorrow? Study with us. Calm sets, honest talk about stress and songs you ask for.", social: [{ label: "Instagram", href: "https://instagram.com" }, { label: "YouTube", href: "https://youtube.com" }] },
  { slug: "the-syllabus", art: "/demo/show-the-syllabus.svg", name: "The Syllabus", rjId: "meera", category: "Campus", hue: 230, description: "The way out of the exam maze: study tricks, career talk and advice from people who’ve been there.", social: [] },
  { slug: "full-time", art: "/demo/show-full-time.svg", name: "Full Time", rjId: "kabir", category: "Sports", hue: 150, description: "The fun side of iLEAD: matches, fests, rivalries and the moments everyone replays.", social: [] },
];
export const getShow = (slug: string) => shows.find(s => s.slug === slug);
export const sampleData: SiteData = { programmes, rjs, shows, episodes };
export const slotsOf = (showName: string) => programmes.filter(p => p.name === showName).sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
export const sampleHistory = [{ title: "Sample Track One", artist: "Sample Artist" }, { title: "Sample Track Two", artist: "Sample Artist" }, { title: "Sample Track Three", artist: "Sample Artist" }];
export const fmtDuration = (s: number) => { const t = Math.max(0, Math.floor(s)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`; };
