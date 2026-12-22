"use client";
import { api, usePoll } from "@/lib/client";
import { ROLE_LABEL } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { useNotify } from "./NotificationSystem";

interface U { id: number; username: string; displayName: string; role: Role; canForce: boolean; forceEligible: boolean }

export function UsersView() {
  const { data, error, reload } = usePoll<{ users: U[] }>("/api/users", 15000);
  const notify = useNotify();
  const set = async (u: U, canForce: boolean) => {
    try { await api(`/api/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ canForce }) }); notify("success", `${u.displayName}: forced announcements ${canForce ? "granted" : "revoked"}. Recorded in the activity log.`); reload(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Could not change the permission"); }
  };
  return (
    <section className="panel" aria-label="Users and permissions">
      <div className="panel-h"><span>Forced-announcement permission</span></div>
      <div className="space-y-3 p-4">
        <p className="text-sm text-muted">A forced (priority) announcement cuts in on the chosen outputs. It is limited to <strong className="text-on-surface">named users</strong>: by default only administrators. Operators can be granted it here; RJs cannot. Every grant, revoke and forced send is written to the activity log with the user&apos;s name.</p>
        {error && <p role="alert" className="text-sm text-red-text">{error}</p>}
        <table className="rtable w-full text-left text-sm">
          <thead><tr><th className="th">User</th><th className="th">Role</th><th className="th">May send forced announcements</th></tr></thead>
          <tbody>
            {(data?.users ?? []).map((u) => (
              <tr key={u.id} className="border-t border-line" data-user={u.username}>
                <td data-label="User" className="td">{u.displayName} <span className="text-xs text-subtle">({u.username})</span></td>
                <td data-label="Role" className="td">{ROLE_LABEL[u.role]}</td>
                <td data-label="Forced" className="td">
                  {u.forceEligible ? (
                    <label className="inline-flex items-center gap-2"><input type="checkbox" checked={u.canForce} onChange={(e) => set(u, e.target.checked)} aria-label={`${u.username} may send forced announcements`} />{u.canForce ? <span className="badge bg-secondary text-secondary-soft">Allowed</span> : <span className="text-muted">Not allowed</span>}</label>
                  ) : <span className="text-subtle">Not available for this role</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
