import { Skeleton } from "@/components/Spinner";

/** Skeleton shown while a Control Room page loads. Used by loading.tsx ONLY in routes without a role guard: a loading.tsx above a page that calls redirect("/") turns the 307 into a 200 (part 9 finding, security-test "page /users redirects ..."). Sits inside the app shell, so the sidebar and header stay put. */
export function RouteLoading() {
  return (
    <div role="status" aria-busy="true" className="space-y-4" data-testid="route-loading">
      <span className="sr-only">Loading page…</span>
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
