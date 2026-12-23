import { getSiteContent } from "@/lib/siteContent";
/** Marks the built-in RJs and shows as demo data until the control room supplies real ones. */
export async function SampleNote() {
  const c = await getSiteContent();
  if (c.source !== "sample" && !c.data.demo) return null;
  return <p role="note" className="mb-gutter-lg w-fit rounded-full bg-secondary px-gutter-lg py-gutter-sm text-body-sm">Includes demo shows, RJs or podcasts, for preview only.</p>;
}
