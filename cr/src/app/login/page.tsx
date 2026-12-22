"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { Logo } from "@/components/Logo";
import { BRAND } from "@/lib/brand";
import { api } from "@/lib/client";
import { Spinner } from "@/components/Spinner";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify({ username: f.get("username"), password: f.get("password") }) });
      router.push("/"); router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Sign-in failed"); setBusy(false); }
  };
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex min-h-14 items-center justify-between gap-3 border-b border-line bg-surface-low px-4 md:px-6">
        <div className="flex items-center gap-3"><Logo /><span className="kicker border-l border-line pl-3">Control Room</span></div>
        <span className="hidden font-mono text-xs text-muted sm:block">{BRAND.college}</span>
      </header>
      <main className="flex flex-1 items-center justify-center p-4">
        <form onSubmit={submit} className="panel w-full max-w-md p-6">
          <h1 className="text-[22px] font-bold text-on-surface">Staff sign in</h1>
          <p className="mt-1 border-b border-line pb-4 text-[13px] text-muted">Enter your iLEAD Radio Control Room username and password.</p>
          <div className="mt-4 space-y-4">
            {error && <p role="alert" className="note flex gap-2 border-status-red bg-red-bg text-red-text"><AlertCircle size={18} className="mt-0.5 shrink-0" />{error}</p>}
            <div><label htmlFor="username" className="label">Username</label><input id="username" name="username" className="input" autoComplete="username" required autoFocus /></div>
            <div><label htmlFor="password" className="label">Password</label><input id="password" name="password" type="password" className="input" autoComplete="current-password" required /></div>
            <button className="btn-primary w-full" disabled={busy}>{busy ? <><Spinner size={14} />Signing in…</> : "Sign in"}</button>
            <p className="border-t border-line pt-3 text-xs text-subtle">Roles: Administrator · Operator · RJ. Demo accounts are listed in the README.</p>
          </div>
        </form>
      </main>
      <footer className="border-t border-line bg-surface-low px-4 py-2 text-[13px] text-muted md:px-6">{BRAND.station} student broadcast station · Kolkata</footer>
    </div>
  );
}
