"use client";
import { createContext, useContext, type ReactNode } from "react";
import { usePoll } from "@/lib/client";
import type { StationResponse } from "@/lib/types";

const Ctx = createContext<{ data: StationResponse | null; error: string | null; reload: () => void }>({ data: null, error: null, reload: () => {} });
export const useStation = () => useContext(Ctx);

export function StationProvider({ children }: { children: ReactNode }) {
  const { data, error, reload } = usePoll<StationResponse>("/api/station", 5000);
  return <Ctx.Provider value={{ data, error, reload }}>{children}</Ctx.Provider>;
}
