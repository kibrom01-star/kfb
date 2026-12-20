import React, { useCallback, useEffect, useState } from "react";
import { Cloud, Copy, LogOut, RefreshCw, Trash2, UserPlus, Users } from "lucide-react";
import { Button } from "../common/Button";
import { useAuth } from "../../context/AuthContext";
import { useData } from "../../context/DataContext";
import {
  inviteStaffEmail,
  listWorkspaceTeam,
  removeWorkspaceMember,
  revokeInvite,
  type WorkspaceInviteRecord,
  type WorkspaceMemberRecord,
} from "../../lib/firestoreSync";
import { notify } from "../../lib/notify";

export const CloudSyncSettingsCard: React.FC = () => {
  const {
    user,
    workspaceId,
    isWorkspaceOwner,
    openAuthModal,
    signOutCloud,
    joinWorkspace,
    switchToPersonalWorkspace,
  } = useAuth();
  const { syncState, triggerCloudSyncNow } = useData();

  const [members, setMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [invites, setInvites] = useState<WorkspaceInviteRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"manager" | "cashier">("manager");
  const [joinIdInput, setJoinIdInput] = useState("");
  const [busy, setBusy] = useState(false);

  const loadTeam = useCallback(async () => {
    if (!user || !workspaceId || !isWorkspaceOwner) {
      setMembers([]);
      setInvites([]);
      return;
    }
    try {
      const team = await listWorkspaceTeam(workspaceId);
      setMembers(team.members);
      setInvites(team.invites);
    } catch {
      // Offline or rules not deployed yet
    }
  }, [user, workspaceId, isWorkspaceOwner]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const handleCopyWorkspaceId = async () => {
    if (!workspaceId) return;
    try {
      await navigator.clipboard.writeText(workspaceId);
      notify.success("Workspace ID copied. Share it with invited staff.");
    } catch {
      notify.info(`Workspace ID: ${workspaceId}`);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !workspaceId || !inviteEmail.trim()) return;
    setBusy(true);
    try {
      await inviteStaffEmail({
        workspaceId,
        email: inviteEmail,
        role: inviteRole,
        invitedBy: user.uid,
      });
      setInviteEmail("");
      notify.success("Staff email invited. Share your Workspace ID so they can connect.");
      await loadTeam();
    } catch (err) {
      notify.error(err instanceof Error ? "Could not send invite. Check connection and permissions." : "Invite failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinIdInput.trim()) return;
    setBusy(true);
    try {
      const res = await joinWorkspace(joinIdInput);
      if (res.ok) {
        setJoinIdInput("");
      } else if (res.error) {
        notify.error(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const statusBadge = (() => {
    switch (syncState.status) {
      case "synced":
        return {
          text: syncState.fromCache ? "Synced (Cached)" : "Real-Time Synced",
          cls: "bg-emerald-50 border-emerald-300 text-emerald-800",
        };
      case "syncing":
      case "connecting":
        return {
          text: syncState.status === "connecting" ? "Connecting..." : "Syncing Changes...",
          cls: "bg-sky-50 border-sky-300 text-sky-800",
        };
      case "offline":
        return {
          text: syncState.pendingWrites ? "Offline — Changes Queued" : "Offline — Using Local Cache",
          cls: "bg-amber-50 border-amber-300 text-amber-800",
        };
      case "error":
        return {
          text: "Sync Needs Attention",
          cls: "bg-rose-50 border-rose-300 text-rose-800",
        };
      default:
        return {
          text: "Not Connected",
          cls: "bg-slate-100 border-slate-300 text-slate-700",
        };
    }
  })();

  return (
    <div className="app-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-3">
        <div>
          <h3 className="text-base font-bold text-foreground inline-flex items-center gap-2">
            <Cloud className="w-4 h-4 text-sky-600" aria-hidden="true" />
            <span>Multi-Phone Cloud Sync</span>
          </h3>
          <p className="text-xs text-muted-foreground">
            Sync sales, production, stock, and payments in real time across phones with automatic offline caching.
          </p>
        </div>
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded text-[11px] font-bold border ${statusBadge.cls}`}>
          {statusBadge.text}
        </span>
      </div>

      {!user ? (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50">
          <p className="text-xs text-muted-foreground max-w-xl">
            Sign in with Google on each phone using the same account (or invite staff emails below) to keep all devices synchronized automatically. Offline entries queue safely on the device.
          </p>
          <Button type="button" onClick={openAuthModal} className="cursor-pointer text-xs font-bold shrink-0">
            Connect Google Cloud Sync
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 min-w-0">
              <p className="text-[11px] text-muted-foreground font-semibold">Signed-In Account</p>
              <p className="font-bold text-foreground truncate mt-0.5">{user.displayName || user.email}</p>
              <p className="text-[10px] text-muted-foreground truncate mt-0.5">{user.email}</p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 min-w-0">
              <p className="text-[11px] text-muted-foreground font-semibold">Workspace ID</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="font-mono text-[11px] font-bold text-foreground truncate">
                  {workspaceId || "Resolving..."}
                </span>
                {workspaceId && (
                  <button
                    type="button"
                    onClick={() => void handleCopyWorkspaceId()}
                    title="Copy Workspace ID"
                    className="p-1 rounded hover:bg-slate-200 cursor-pointer shrink-0"
                  >
                    <Copy className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {isWorkspaceOwner ? "Owner Workspace" : "Shared Staff Workspace"}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
              <p className="text-[11px] text-muted-foreground font-semibold">Last Sync Activity</p>
              <p className="font-bold text-foreground mt-0.5">
                {syncState.lastSyncedAt ? new Date(syncState.lastSyncedAt).toLocaleTimeString() : "Waiting..."}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {syncState.pendingWrites ? "Changes queued for upload" : "All changes saved"}
              </p>
            </div>
          </div>

          {syncState.errorMessage && (
            <div className="p-2.5 rounded-lg border border-rose-300 bg-rose-50 text-xs text-rose-800">
              {syncState.errorMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void triggerCloudSyncNow()}
              className="cursor-pointer text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sync Now</span>
            </Button>

            {!isWorkspaceOwner && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void switchToPersonalWorkspace()}
                className="cursor-pointer text-xs font-bold"
              >
                Switch to My Workspace
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => void signOutCloud()}
              className="cursor-pointer text-xs font-bold text-rose-700 border-rose-300 hover:bg-rose-50 inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </Button>
          </div>

          {/* Join Another Owner's Shared Workspace */}
          <form onSubmit={handleJoin} className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row gap-2 sm:items-end">
            <div className="flex-1">
              <label className="app-label">Join Another Factory Workspace (Paste Owner Workspace ID)</label>
              <input
                type="text"
                value={joinIdInput}
                onChange={(e) => setJoinIdInput(e.target.value)}
                placeholder="Enter Workspace ID provided by the owner..."
                className="app-input font-mono text-xs"
              />
            </div>
            <Button type="submit" variant="outline" disabled={busy || !joinIdInput.trim()} className="cursor-pointer text-xs font-bold shrink-0">
              Join Workspace
            </Button>
          </form>

          {/* Owner Team Management */}
          {isWorkspaceOwner && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-600" aria-hidden="true" />
                <h4 className="text-xs font-black uppercase tracking-wider text-foreground">
                  Authorized Staff Accounts ({members.length} active · {invites.length} invited)
                </h4>
              </div>

              <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                <div className="sm:col-span-2">
                  <label className="app-label">Invite Staff Google Email</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="staff@gmail.com"
                    className="app-input text-xs"
                  />
                </div>
                <div>
                  <label className="app-label">Access Role</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value === "cashier" ? "cashier" : "manager")}
                    className="app-input text-xs"
                  >
                    <option value="manager">Manager</option>
                    <option value="cashier">Cashier</option>
                  </select>
                </div>
                <Button type="submit" disabled={busy} className="cursor-pointer text-xs font-bold inline-flex items-center justify-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Invite</span>
                </Button>
              </form>

              {(members.length > 0 || invites.length > 0) && (
                <div className="divide-y divide-slate-200 rounded border border-slate-300 bg-slate-50 text-xs">
                  {members.map((m) => (
                    <div key={m.uid} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-foreground truncate">{m.displayName || m.email}</p>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {m.email} · {m.role.toUpperCase()}
                        </p>
                      </div>
                      {m.uid !== user.uid && workspaceId && (
                        <button
                          type="button"
                          onClick={async () => {
                            await removeWorkspaceMember(workspaceId, m.uid);
                            notify.success("Member access removed.");
                            await loadTeam();
                          }}
                          className="p-1.5 rounded text-rose-700 hover:bg-rose-100 cursor-pointer"
                          title="Remove member"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                  {invites.map((inv) => (
                    <div key={inv.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{inv.email}</p>
                        <p className="text-[10px] text-amber-700">Pending Invite · {inv.role.toUpperCase()}</p>
                      </div>
                      {workspaceId && (
                        <button
                          type="button"
                          onClick={async () => {
                            await revokeInvite(workspaceId, inv.id);
                            notify.success("Invite revoked.");
                            await loadTeam();
                          }}
                          className="p-1.5 rounded text-rose-700 hover:bg-rose-100 cursor-pointer"
                          title="Revoke invite"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
