/** Compact staff footer: one short line, wraps on narrow screens, no scripts. Values come from the server layout; the website link appears only when PUBLIC_WEBSITE_URL is set. */
export function Footer({ station, version, year, siteUrl }: { station: string; version: string; year: number; siteUrl: string }) {
  const dot = <span aria-hidden className="text-outline">·</span>;
  return (
    <div className="mt-auto pt-6">
      <footer className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line py-2 text-xs text-muted" data-testid="app-footer">
        <span className="font-semibold text-on-surface">{station}</span>{dot}
        <span>Control Room{version ? ` v${version}` : ""}</span>{dot}
        <span>© {year}</span>{dot}
        {siteUrl && <><a href={siteUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-on-surface">Public website</a>{dot}</>}
        <span>Staff only</span>
      </footer>
    </div>
  );
}
