import { useEffect, useState } from "react";
import { Check, Copy, LogOut, Plus, ShieldCheck, Trash2, UserPlus, Users, X, Activity, KeyRound } from "lucide-react";
import type { AuditLogItem, CloudItem, CloudSession, TeamInvitation, TeamMember, TeamRole } from "../../../../packages/request-core/types";

type Tab = "members" | "teams" | "audit" | "usage";

interface Props {
  open: boolean;
  initialTab?: Tab;
  onClose: () => void;
  session: CloudSession;
  workspaces: CloudItem[];
  activeWorkspaceId: string;
  onSelectWorkspace: (id: string) => void;
  onCreateWorkspace: (name: string) => Promise<void>;
  onOpenCloudSignIn: () => void;
  onSignOut: () => void;
  stats: { requests: number; collections: number; environments: number };
}

export function TeamManagementModal({
  open,
  initialTab = "members",
  onClose,
  session,
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onCreateWorkspace,
  onOpenCloudSignIn,
  onSignOut,
  stats,
}: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<TeamInvitation[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Exclude<TeamRole, "owner">>("member");
  const [lastToken, setLastToken] = useState("");
  const [copied, setCopied] = useState(false);
  const [newTeamName, setNewTeamName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open || !session.connected || !activeWorkspaceId || !window.apiPilot) return;
    setErr("");
    void Promise.all([
      window.apiPilot.cloud.cloudListMembers(activeWorkspaceId).then(setMembers),
      window.apiPilot.cloud.cloudListInvitations(activeWorkspaceId).then(setInvites),
      window.apiPilot.cloud.cloudListAuditLogs(activeWorkspaceId).then(setLogs),
    ]).catch((e) => setErr(e instanceof Error ? e.message : "Could not load team data"));
  }, [open, session.connected, activeWorkspaceId]);

  if (!open) return null;

  const activeTeam = workspaces.find((w) => w.id === activeWorkspaceId);

  async function sendInvite() {
    if (!window.apiPilot || !activeWorkspaceId || !inviteEmail.trim()) return;
    setBusy(true); setErr(""); setLastToken("");
    try {
      const inv = await window.apiPilot.cloud.cloudInviteMember(activeWorkspaceId, inviteEmail.trim(), inviteRole);
      setInvites((list) => [inv, ...list]);
      setLastToken(inv.inviteToken ?? "");
      setInviteEmail("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not invite member"); }
    finally { setBusy(false); }
  }

  async function changeRole(userId: string, role: Exclude<TeamRole, "owner">) {
    if (!window.apiPilot || !activeWorkspaceId) return;
    setErr("");
    try {
      await window.apiPilot.cloud.cloudUpdateMemberRole(activeWorkspaceId, userId, role);
      setMembers((list) => list.map((m) => (m.user_id === userId ? { ...m, role } : m)));
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not update role"); }
  }

  async function removeMember(userId: string) {
    if (!window.apiPilot || !activeWorkspaceId) return;
    setErr("");
    try {
      await window.apiPilot.cloud.cloudRemoveMember(activeWorkspaceId, userId);
      setMembers((list) => list.filter((m) => m.user_id !== userId));
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not remove member"); }
  }

  async function revokeInvite(inviteId: string) {
    if (!window.apiPilot || !activeWorkspaceId) return;
    setErr("");
    try {
      await window.apiPilot.cloud.cloudRevokeInvitation(activeWorkspaceId, inviteId);
      setInvites((list) => list.filter((i) => i.id !== inviteId));
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not revoke invitation"); }
  }

  async function createTeam() {
    if (!newTeamName.trim()) return;
    setBusy(true); setErr("");
    try {
      await onCreateWorkspace(newTeamName.trim());
      setNewTeamName("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not create team"); }
    finally { setBusy(false); }
  }

  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="curl-import-panel wide-modal" onClick={(e) => e.stopPropagation()}>
        <header className="cloud-panel-header">
          <div>
            <Users size={18} />
            <span>
              <strong>Team &amp; account management</strong>
              <small>{session.connected ? `${activeTeam?.name ?? "Team"} · ${session.email}` : "Local mode · Connect cloud to collaborate"}</small>
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            {session.connected && (
              <button className="outline-button" onClick={onSignOut}><LogOut size={13} /> Sign out</button>
            )}
            <button className="icon-button" onClick={onClose}><X size={16} /></button>
          </div>
        </header>

        <div className="ai-tab-bar" style={{ padding: "8px 16px" }}>
          <button className={tab === "members" ? "active" : ""} onClick={() => setTab("members")}>Members &amp; Invite</button>
          <button className={tab === "teams" ? "active" : ""} onClick={() => setTab("teams")}>Switch Team</button>
          <button className={tab === "audit" ? "active" : ""} onClick={() => setTab("audit")}>Audit Logs</button>
          <button className={tab === "usage" ? "active" : ""} onClick={() => setTab("usage")}>Usage &amp; Plan</button>
        </div>

        <div className="curl-import-content" style={{ minHeight: 320 }}>
          {err && <div className="cloud-error" style={{ margin: 0 }}>{err}</div>}

          {!session.connected && tab !== "usage" && (
            <div className="team-empty-card">
              <Users size={26} />
              <strong>Sign in to manage teams &amp; invitations</strong>
              <p>Connect to your API Pilot Cloud server to create teams, invite members by email, assign RBAC roles, and view audit logs.</p>
              <button className="cloud-primary" style={{ padding: "0 16px" }} onClick={() => { onClose(); onOpenCloudSignIn(); }}>
                Connect Cloud Account
              </button>
            </div>
          )}

          {session.connected && tab === "members" && (
            <>
              <div className="modal-toolbar">
                <input
                  className="compact-input"
                  style={{ flex: 1 }}
                  type="email"
                  placeholder="teammate@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
                <select className="compact-select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Exclude<TeamRole, "owner">)}>
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer (read-only)</option>
                </select>
                <button className="cloud-primary" style={{ padding: "0 14px" }} disabled={busy || !inviteEmail.trim()} onClick={() => void sendInvite()}>
                  <UserPlus size={14} /> Invite
                </button>
              </div>

              {lastToken && (
                <div className="vault-status" style={{ justifyContent: "space-between" }}>
                  <span>Invite created! Token: <code>{lastToken.slice(0, 18)}…</code></span>
                  <button className="outline-button" onClick={() => { void navigator.clipboard.writeText(lastToken); setCopied(true); window.setTimeout(() => setCopied(false), 1400); }}>
                    {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy token"}
                  </button>
                </div>
              )}

              <div className="kv-heading"><span>TEAM MEMBERS ({members.length})</span></div>
              <div className="cookie-list">
                {members.map((m) => (
                  <div className="cookie-row" key={m.user_id}>
                    <strong>{m.email}</strong>
                    <span className="palette-group">{m.role}</span>
                    {m.role !== "owner" && (
                      <>
                        <select className="compact-select" value={m.role} onChange={(e) => void changeRole(m.user_id, e.target.value as Exclude<TeamRole, "owner">)}>
                          <option value="admin">Admin</option>
                          <option value="member">Member</option>
                          <option value="viewer">Viewer</option>
                        </select>
                        <button className="row-remove" title="Remove member" onClick={() => void removeMember(m.user_id)}><Trash2 size={14} /></button>
                      </>
                    )}
                  </div>
                ))}
                {members.length === 0 && <div className="muted-empty" style={{ minHeight: 60 }}>No members loaded yet.</div>}
              </div>

              {invites.length > 0 && (
                <>
                  <div className="kv-heading"><span>PENDING INVITATIONS ({invites.length})</span></div>
                  <div className="cookie-list">
                    {invites.map((inv) => (
                      <div className="cookie-row" key={inv.id}>
                        <strong>{inv.email}</strong>
                        <span className="palette-group">{inv.role}</span>
                        <span>Expires {new Date(inv.expires_at).toLocaleDateString()}</span>
                        <button className="row-remove" title="Revoke invitation" onClick={() => void revokeInvite(inv.id)}><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          {session.connected && tab === "teams" && (
            <>
              <div className="modal-toolbar">
                <input className="compact-input" style={{ flex: 1 }} placeholder="New team / workspace name" value={newTeamName} onChange={(e) => setNewTeamName(e.target.value)} />
                <button className="cloud-primary" style={{ padding: "0 14px" }} disabled={busy || !newTeamName.trim()} onClick={() => void createTeam()}>
                  <Plus size={14} /> Add team
                </button>
              </div>
              <div className="cookie-list">
                {workspaces.map((ws) => (
                  <button
                    key={ws.id}
                    className={`palette-item ${ws.id === activeWorkspaceId ? "team-active" : ""}`}
                    onClick={() => onSelectWorkspace(ws.id)}
                  >
                    <span className="palette-icon"><Users size={14} /></span>
                    <span className="palette-label">
                      <strong>{ws.name}</strong>
                      <small>Role: {ws.role ?? "member"}</small>
                    </span>
                    {ws.id === activeWorkspaceId && <Check size={16} style={{ color: "var(--green)" }} />}
                  </button>
                ))}
              </div>
            </>
          )}

          {session.connected && tab === "audit" && (
            <div className="cookie-list" style={{ maxHeight: 340 }}>
              {logs.length === 0 && <div className="muted-empty" style={{ minHeight: 80 }}><Activity size={15} style={{ marginRight: 6 }} /> No audit events recorded yet.</div>}
              {logs.map((log) => (
                <div className="cookie-row" key={log.id}>
                  <strong>{log.action}</strong>
                  <span>{log.actor_email ?? "System"}</span>
                  <span>{new Date(log.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}

          {tab === "usage" && (
            <div className="usage-grid">
              <div className="usage-card">
                <ShieldCheck size={18} />
                <span>Plan</span>
                <strong>Free Plan</strong>
              </div>
              <div className="usage-card">
                <KeyRound size={18} />
                <span>Requests</span>
                <strong>{stats.requests}</strong>
              </div>
              <div className="usage-card">
                <Users size={18} />
                <span>Collections</span>
                <strong>{stats.collections}</strong>
              </div>
              <div className="usage-card">
                <Activity size={18} />
                <span>Environments</span>
                <strong>{stats.environments}</strong>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
