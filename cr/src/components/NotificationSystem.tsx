"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

type Kind = "success" | "error" | "info";
interface Toast { id: number; kind: Kind; text: string }
const Ctx = createContext<(kind: Kind, text: string) => void>(() => {});
export const useNotify = () => useContext(Ctx);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));
  const notify = useCallback((kind: Kind, text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 8000 : 4500);
  }, []);
  const tone = { success: "border-status-green bg-green-bg text-green-text", error: "border-status-red bg-red-bg text-red-text", info: "border-outline bg-secondary text-on-surface" };
  const icon = { success: <CheckCircle2 size={16} className="text-green-text" />, error: <AlertTriangle size={16} className="text-red-text" />, info: <Info size={16} className="text-secondary-soft" /> };
  return (
    <Ctx.Provider value={notify}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast-in flex items-start gap-2 rounded-lg border p-3 text-sm shadow-lg ${tone[t.kind]}`}>
            <span className="mt-0.5">{icon[t.kind]}</span>
            <span className="flex-1">{t.text}</span>
            <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="opacity-80 hover:opacity-100"><X size={14} /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
