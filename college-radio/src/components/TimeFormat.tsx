import { fmt12 } from "@/lib/time";

export function Time({ value }: { value: string }) {
  return <>{fmt12(value)}</>;
}
export function Slot({ start, end }: { start: string; end: string }) {
  return <>{`${fmt12(start)} to ${fmt12(end)}`}</>;
}
