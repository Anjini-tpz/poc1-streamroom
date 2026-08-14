import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { authApi, type UserInfo } from "../lib/auth";
import { api, mediaWsUrl, type Stream } from "../lib/api";
import { decodeFrame } from "../lib/protocol";
import { StreamTilePlayer } from "../lib/streamPlayer";

import ChangePasswordModal from "../components/ChangePasswordModal";
import { ClaySignalLight } from "../components/ClaySignalLight";
import { ToastContainer, type ToastMessage } from "../components/Toast";

type TileMeta = {
  streamId: string;
  identity: string;
  seq: string;
};

function StreamTile({
  meta,
  onCanvas,
  onToggleMute,
  onExpand,
  isMuted,
  audioLevel,
}: {
  meta: TileMeta;
  onCanvas: (streamId: string, el: HTMLCanvasElement | null) => void;
  onToggleMute: (streamId: string) => void;
  onExpand?: (streamId: string) => void;
  isMuted: boolean;
  audioLevel: number;
}) {
  return (
    <div className="panel" style={{ position: "relative" }}>
      <canvas
        className="video-frame"
        style={{ cursor: onExpand ? "pointer" : "default" }}
        onClick={() => onExpand?.(meta.streamId)}
        ref={(el) => {
          onCanvas(meta.streamId, el);
        }}
      />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.5rem" }}>
        <div>
          <p style={{ margin: 0, fontWeight: 600, fontSize: 13 }}>{meta.identity}</p>
          <p className="mono" style={{ margin: 0, fontSize: 11, opacity: 0.55 }}>
            seq {meta.seq}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.3rem" }}>
          {onExpand && (
            <button
              className="btn secondary"
              style={{ padding: "0.2rem 0.5rem", fontSize: 11 }}
              onClick={() => onExpand(meta.streamId)}
            >
              Zoom
            </button>
          )}
          <button
            className="btn secondary"
            style={{ padding: "0.2rem 0.5rem", fontSize: 11 }}
            onClick={() => onToggleMute(meta.streamId)}
          >
            {isMuted ? "Unmute" : "Mute"}
          </button>
        </div>
      </div>

      {/* Visual Audio Level Meter */}
      <div style={{ marginTop: "0.4rem", height: 4, background: "rgba(255,255,255,0.1)", borderRadius: 2, overflow: "hidden" }}>
        <div
          style={{
            height: "100%",
            width: `${Math.round(audioLevel * 100)}%`,
            background: isMuted ? "rgba(255,255,255,0.3)" : "#3FAE7C",
            transition: "width 80ms ease-out",
          }}
        />
      </div>
    </div>
  );
}

export function AdminPage() {
  const { user, logout } = useAuth();
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [resetPwdUserId, setResetPwdUserId] = useState<number | null>(null);
  const [resetPwdInput, setResetPwdInput] = useState("");
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [tileMeta, setTileMeta] = useState<Record<string, TileMeta>>({});
  const streamsRef = useRef<Stream[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [expandedStreamId, setExpandedStreamId] = useState<string | null>(null);
  const [streamSearch, setStreamSearch] = useState("");
  const [gridPage, setGridPage] = useState(1);

  const addToast = (type: "success" | "error" | "info", message: string) => {
    const id = String(Date.now() + Math.random());
    setToasts((prev) => [...prev, { id, type, message }]);
  };

  // User Management State
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [showUserMgmt, setShowUserMgmt] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newEmpId, setNewEmpId] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("participant");
  const [newEmail, setNewEmail] = useState("");
  const [userMsg, setUserMsg] = useState<string | null>(null);
  const [userErr, setUserErr] = useState<string | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);

  useEffect(() => {
    streamsRef.current = streams;
  }, [streams]);

  useEffect(() => {
    void api.listStreams("live").then(setStreams).catch(() => undefined);
    const id = window.setInterval(() => {
      void api.listStreams("live").then(setStreams).catch(() => undefined);
    }, 5000);
    return () => {
      window.clearInterval(id);
      wsRef.current?.close();
      for (const p of Object.values(players.current)) p.close();
      players.current = {};
      pending.current = {};
    };
  }, []);

  // Fetch users when User Management section is opened
  useEffect(() => {
    if (showUserMgmt) {
      void loadUsers();
    }
  }, [showUserMgmt]);

  async function loadUsers() {
    try {
      const res = await authApi.listUsers();
      setUsers(res.users);
    } catch (err) {
      setUserErr(err instanceof Error ? err.message : "Failed to load users");
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    if (!newUsername.trim() || !newPassword) return;
    setCreatingUser(true);
    setUserMsg(null);
    setUserErr(null);
    try {
      await authApi.register({
        username: newUsername.trim(),
        emp_id: newEmpId.trim() || undefined,
        password: newPassword,
        email: newEmail.trim() || undefined,
        role: newRole,
      });
      setUserMsg(`User '${newUsername.trim()}' created successfully as ${newRole}!`);
      addToast("success", `User '${newUsername.trim()}' created successfully!`);
      setNewUsername("");
      setNewEmpId("");
      setNewPassword("");
      setNewEmail("");
      void loadUsers();
    } catch (err) {
      let msg = "Failed to create user.";
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message);
          msg = parsed.detail || err.message;
        } catch {
          msg = err.message;
        }
      }
      setUserErr(msg);
      addToast("error", msg);
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleToggleActive(u: UserInfo) {
    try {
      const nextActive = !u.is_active;
      await authApi.manageUser(u.id, { is_active: nextActive });
      addToast("info", `User '${u.username}' ${nextActive ? "activated" : "deactivated"}.`);
      void loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update user";
      setUserErr(msg);
      addToast("error", msg);
    }
  }

  async function handleAdminResetPassword(u: UserInfo) {
    if (!resetPwdInput || resetPwdInput.length < 8) {
      setUserErr("New password must be at least 8 characters long.");
      addToast("error", "New password must be at least 8 characters long.");
      return;
    }
    setUserMsg(null);
    setUserErr(null);
    try {
      await authApi.manageUser(u.id, { password: resetPwdInput });
      setUserMsg(`Successfully reset password for user '${u.username}'!`);
      addToast("success", `Password reset for '${u.username}'!`);
      setResetPwdUserId(null);
      setResetPwdInput("");
      void loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reset password";
      setUserErr(msg);
      addToast("error", msg);
    }
  }

  function identityFor(streamId: string) {
    const meta = streamsRef.current.find((s) => s.id === streamId);
    return meta?.display_name || meta?.identity || streamId.slice(0, 8);
  }

  function upsertTile(streamId: string, seq?: string) {
    setTileMeta((prev) => {
      const existing = prev[streamId];
      const identity = identityFor(streamId);
      if (existing && (!seq || existing.seq === seq) && existing.identity === identity) return prev;
      return {
        ...prev,
        [streamId]: {
          streamId,
          identity,
          seq: seq ?? existing?.seq ?? "0",
        },
      };
    });
  }

  function removeStream(id: string) {
    players.current[id]?.close();
    delete players.current[id];
    delete pending.current[id];
    setTileMeta((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  const [tileMutedState, setTileMutedState] = useState<Record<string, boolean>>({});
  const [tileAudioLevels, setTileAudioLevels] = useState<Record<string, number>>({});

  function toggleTileMute(streamId: string) {
    const player = players.current[streamId];
    if (!player) return;
    const nextMuted = !player.muted;
    player.setMuted(nextMuted);
    setTileMutedState((prev) => ({ ...prev, [streamId]: nextMuted }));
  }

  function onCanvas(streamId: string, el: HTMLCanvasElement | null) {
    if (!el) return;
    if (players.current[streamId]) return;
    const player = new StreamTilePlayer(el, {
      onSeq: (seq) => upsertTile(streamId, seq),
      onAudioLevel: (level) => {
        setTileAudioLevels((prev) => ({ ...prev, [streamId]: level }));
      },
      onError: (message) => setError(message),
    });
    setTileMutedState((prev) => ({ ...prev, [streamId]: player.muted }));
    players.current[streamId] = player;
    const queued = pending.current[streamId] || [];
    delete pending.current[streamId];
    for (const buf of queued) player.handleBinary(buf);
  }

  function routeBinary(buf: ArrayBuffer) {
    const frame = decodeFrame(buf);
    if (!frame) return;
    const streamId = frame.streamId;
    upsertTile(streamId, String(frame.seq));
    const player = players.current[streamId];
    if (player) {
      player.handleBinary(buf);
      return;
    }
    const q = pending.current[streamId] || (pending.current[streamId] = []);
    if (q.length > 90) q.shift();
    q.push(buf);
  }

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      if (typeof VideoDecoder === "undefined") {
        throw new Error("WebCodecs VideoDecoder unavailable — open Admin in Chromium");
      }
      const session = await api.createSession({
        role: "admin",
        display_name: user?.display_name || user?.username || "Admin",
        identity: user?.username || undefined,
      });
      const { gateway_token } = await api.adminSubscribeToken(session.identity);
      const ws = new WebSocket(mediaWsUrl(gateway_token));
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        void new AudioContext().resume().catch(() => undefined);
        ws.send(JSON.stringify({ type: "subscribe_all" }));
      };
      ws.onclose = () => setConnected(false);
      ws.onerror = () => setError("Admin websocket error");
      ws.onmessage = (ev) => {
        if (typeof ev.data === "string") {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === "stream_ended" && msg.stream_id) {
              removeStream(msg.stream_id as string);
            }
          } catch {
            /* ignore */
          }
          return;
        }
        routeBinary(ev.data as ArrayBuffer);
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function handleExpandStream(streamId: string | null) {
    if (expandedStreamId && players.current[expandedStreamId]) {
      players.current[expandedStreamId].setMuted(tileMutedState[expandedStreamId] ?? true);
    }
    setExpandedStreamId(streamId);
    if (streamId && players.current[streamId]) {
      players.current[streamId].setMuted(false);
    }
  }

  const allTiles = Object.values(tileMeta).filter(
    (t) =>
      !streamSearch ||
      t.identity.toLowerCase().includes(streamSearch.toLowerCase()) ||
      t.streamId.toLowerCase().includes(streamSearch.toLowerCase())
  );
  const pageSize = 12;
  const totalPages = Math.max(1, Math.ceil(allTiles.length / pageSize));
  const paginatedTiles = allTiles.slice((gridPage - 1) * pageSize, gridPage * pageSize);

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: "1.5rem 1.25rem" }}>
      {/* Slim Raised Clay Header Bar */}
      <div
        className="clay-card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "0.85rem 1.5rem",
          borderRadius: 20,
          marginBottom: "1.75rem",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <span className="font-display" style={{ color: "var(--signal-violet)", letterSpacing: "0.15em", fontSize: 13, fontWeight: 700 }}>
          POC1 ADMIN
        </span>
        {user && (
          <div style={{ display: "flex", gap: "0.65rem", alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
            <span style={{ color: "var(--ink-muted)" }}>
              Logged in as <strong>{user.display_name || user.username}</strong> ({user.role} · <span className="mono">{user.emp_id || "N/A"}</span>)
            </span>
            <button className="btn secondary" style={{ padding: "0.35rem 0.75rem", fontSize: 12 }} onClick={() => setShowPasswordModal(true)}>
              Change Password
            </button>
            <button className="btn secondary" style={{ padding: "0.35rem 0.75rem", fontSize: 12 }} onClick={() => void logout()}>
              Sign Out
            </button>
          </div>
        )}
      </div>

      <ChangePasswordModal isOpen={showPasswordModal} onClose={() => setShowPasswordModal(false)} />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h1 style={{ margin: "0 0 0.35rem", fontSize: "2rem", color: "var(--ink)" }}>Admin Monitoring</h1>
          <p style={{ color: "var(--ink-muted)", margin: 0, fontSize: 14 }}>
            Real-time multi-stream decode grid. WebCodecs VP8 + Opus. <Link to="/" style={{ color: "var(--signal-blue)" }}>Participant Join</Link>
          </p>
        </div>
        <button
          className="btn violet"
          style={{ fontSize: 13, padding: "0.5rem 1rem" }}
          onClick={() => setShowUserMgmt(!showUserMgmt)}
        >
          {showUserMgmt ? "Hide User Management" : "Manage Users"}
        </button>
      </div>

      {/* User Management Section */}
      {showUserMgmt && (
        <div className="clay-card" style={{ marginBottom: "1.5rem" }}>
          <h2 style={{ margin: "0 0 1rem", fontSize: "1.2rem" }}>User Management</h2>

          {/* Create User Form */}
          <form onSubmit={(e) => void handleCreateUser(e)} style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1.5rem" }}>
            <input
              placeholder="Username *"
              required
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              style={{ flex: "1 1 130px" }}
            />
            <input
              placeholder="Emp ID (e.g. EMP001)"
              value={newEmpId}
              onChange={(e) => setNewEmpId(e.target.value)}
              style={{ flex: "1 1 130px" }}
            />
            <input
              type="password"
              placeholder="Password (min 8 chars) *"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              style={{ flex: "1 1 150px" }}
            />
            <input
              type="email"
              placeholder="Email (optional)"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              style={{ flex: "1 1 150px" }}
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              style={{ flex: "0 0 130px" }}
            >
              <option value="participant">Participant</option>
              <option value="admin">Admin</option>
            </select>
            <button className="btn violet" type="submit" disabled={creatingUser}>
              {creatingUser ? "Creating…" : "+ Add User"}
            </button>
          </form>

          {userMsg && <p style={{ color: "var(--live-green)", fontSize: 13, margin: "0 0 0.75rem" }}>{userMsg}</p>}
          {userErr && <p style={{ color: "var(--alert-coral)", fontSize: 13, margin: "0 0 0.75rem" }}>{userErr}</p>}

          {/* User List Table */}
          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: "0 0.5rem", fontSize: 13, textAlign: "left" }}>
            <thead>
              <tr style={{ color: "var(--ink-muted)", opacity: 0.8 }}>
                <th style={{ padding: "0.5rem 1rem" }}>Username</th>
                <th style={{ padding: "0.5rem 1rem" }}>Emp ID</th>
                <th style={{ padding: "0.5rem 1rem" }}>Role</th>
                <th style={{ padding: "0.5rem 1rem" }}>Status</th>
                <th style={{ padding: "0.5rem 1rem" }}>Joined</th>
                <th style={{ padding: "0.5rem 1rem", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ background: "var(--clay-surface-sunken)", borderRadius: 14, boxShadow: "var(--shadow-clay-sunken)" }}>
                  <td style={{ padding: "0.75rem 1rem", fontWeight: 600 }}>{u.username} {u.id === user?.id ? "(you)" : ""}</td>
                  <td style={{ padding: "0.75rem 1rem" }}>
                    <span className="mono" style={{ fontSize: 12 }}>{u.emp_id || "N/A"}</span>
                  </td>
                  <td style={{ padding: "0.75rem 1rem" }}>
                    <span style={{
                      padding: "0.2rem 0.6rem",
                      borderRadius: 12,
                      fontSize: 11,
                      fontWeight: 600,
                      background: u.role === "admin" ? "var(--signal-violet)" : "var(--clay-surface)",
                      color: u.role === "admin" ? "#fff" : "var(--ink)"
                    }}>
                      {u.role}
                    </span>
                  </td>
                  <td style={{ padding: "0.5rem" }}>
                    <span style={{ color: u.is_active ? "#4caf50" : "#f44336" }}>
                      {u.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td style={{ padding: "0.5rem", opacity: 0.6, fontSize: 12 }}>
                    {new Date(u.date_joined).toLocaleDateString()}
                  </td>
                  <td style={{ padding: "0.5rem", textAlign: "right" }}>
                    <div style={{ display: "flex", gap: "0.4rem", justifyContent: "flex-end", alignItems: "center" }}>
                      {resetPwdUserId === u.id ? (
                        <div style={{ display: "flex", gap: "0.3rem" }}>
                          <input
                            type="password"
                            placeholder="New pwd"
                            value={resetPwdInput}
                            onChange={(e) => setResetPwdInput(e.target.value)}
                            style={{ padding: "0.2rem 0.4rem", fontSize: 11, width: 100, borderRadius: 4, border: "1px solid #aaa" }}
                          />
                          <button
                            className="btn"
                            style={{ padding: "0.2rem 0.4rem", fontSize: 11 }}
                            onClick={() => void handleAdminResetPassword(u)}
                          >
                            Save
                          </button>
                          <button
                            className="btn secondary"
                            style={{ padding: "0.2rem 0.4rem", fontSize: 11 }}
                            onClick={() => { setResetPwdUserId(null); setResetPwdInput(""); }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          className="btn secondary"
                          style={{ padding: "0.2rem 0.5rem", fontSize: 11 }}
                          onClick={() => { setResetPwdUserId(u.id); setResetPwdInput(""); }}
                        >
                          Reset Password
                        </button>
                      )}
                      {u.id !== user?.id && (
                        confirmDeactivateId === u.id ? (
                          <div style={{ display: "flex", gap: "0.3rem", alignItems: "center" }}>
                            <span style={{ fontSize: 11, color: "#e05050" }}>Deactivate?</span>
                            <button
                              className="btn"
                              style={{ padding: "0.15rem 0.35rem", fontSize: 11, background: "#e05050" }}
                              onClick={() => {
                                setConfirmDeactivateId(null);
                                void handleToggleActive(u);
                              }}
                            >
                              Yes
                            </button>
                            <button
                              className="btn secondary"
                              style={{ padding: "0.15rem 0.35rem", fontSize: 11 }}
                              onClick={() => setConfirmDeactivateId(null)}
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            className="btn secondary"
                            style={{ padding: "0.2rem 0.5rem", fontSize: 11 }}
                            onClick={() => {
                              if (u.is_active) {
                                setConfirmDeactivateId(u.id);
                              } else {
                                void handleToggleActive(u);
                              }
                            }}
                          >
                            {u.is_active ? "Deactivate" : "Activate"}
                          </button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      {/* Expanded Tile Focus Zoom Modal */}
      {expandedStreamId && tileMeta[expandedStreamId] && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9000,
            background: "rgba(0,0,0,0.85)",
            backdropFilter: "blur(8px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "2rem",
          }}
        >
          <div
            className="panel"
            style={{
              maxWidth: 900,
              width: "100%",
              background: "#181b26",
              borderRadius: 16,
              overflow: "hidden",
              boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.75rem 1rem", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
              <div>
                <strong style={{ fontSize: 16 }}>{tileMeta[expandedStreamId].identity}</strong>
                <span className="mono" style={{ marginLeft: "0.75rem", fontSize: 12, opacity: 0.6 }}>
                  seq {tileMeta[expandedStreamId].seq} · Unmuted
                </span>
              </div>
              <button
                className="btn secondary"
                style={{ padding: "0.3rem 0.75rem" }}
                onClick={() => handleExpandStream(null)}
              >
                Close Zoom ✕
              </button>
            </div>
            <div style={{ padding: "1rem" }}>
              <canvas
                className="video-frame"
                style={{ width: "100%", maxHeight: "65vh", objectFit: "contain" }}
                ref={(el) => {
                  onCanvas(expandedStreamId, el);
                }}
              />
            </div>
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: "0.75rem", margin: "1rem 0", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
          {!connected ? (
            <button className="btn" disabled={busy} onClick={() => void connect()}>
              {busy ? "Connecting…" : "Connect as Admin"}
            </button>
          ) : (
            <button
              className="btn secondary"
              onClick={() => {
                wsRef.current?.close();
                setConnected(false);
                for (const p of Object.values(players.current)) p.close();
                players.current = {};
                pending.current = {};
                setTileMeta({});
              }}
            >
              Disconnect
            </button>
          )}
          <span className="mono" style={{ fontSize: 12, opacity: 0.65 }}>
            {connected ? "WSS connected" : "disconnected"} · live API {streams.length} · tiles {Object.keys(tileMeta).length}
          </span>
        </div>

        {/* Search & Pagination Controls */}
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <input
            placeholder="Search streams…"
            value={streamSearch}
            onChange={(e) => {
              setStreamSearch(e.target.value);
              setGridPage(1);
            }}
            style={{ padding: "0.35rem 0.6rem", fontSize: 12, borderRadius: 6, border: "1px solid #ccd", width: 160 }}
          />
          {totalPages > 1 && (
            <div style={{ display: "flex", gap: "0.25rem", alignItems: "center", fontSize: 12 }}>
              <button
                className="btn secondary"
                disabled={gridPage <= 1}
                onClick={() => setGridPage((p) => Math.max(1, p - 1))}
                style={{ padding: "0.2rem 0.5rem", fontSize: 11 }}
              >
                ◀
              </button>
              <span>{gridPage}/{totalPages}</span>
              <button
                className="btn secondary"
                disabled={gridPage >= totalPages}
                onClick={() => setGridPage((p) => Math.min(totalPages, p + 1))}
                style={{ padding: "0.2rem 0.5rem", fontSize: 11 }}
              >
                ▶
              </button>
            </div>
          )}
        </div>
      </div>
      {error && <p style={{ color: "#a60" }}>{error}</p>}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
          gap: "1rem",
        }}
      >
        {paginatedTiles.map((t) => (
          <StreamTile
            key={t.streamId}
            meta={t}
            onCanvas={onCanvas}
            onToggleMute={toggleTileMute}
            onExpand={(id) => handleExpandStream(id)}
            isMuted={tileMutedState[t.streamId] ?? true}
            audioLevel={tileAudioLevels[t.streamId] ?? 0}
          />
        ))}
        {!Object.keys(tileMeta).length && (
          <div className="panel" style={{ opacity: 0.7 }}>
            Waiting for publisher frames…
          </div>
        )}
      </div>
    </main>
  );
}

export default AdminPage;
