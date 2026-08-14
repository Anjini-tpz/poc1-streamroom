import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // If already logged in, redirect
  if (user) {
    const isAdmin = user.is_superuser || user.groups.includes("admin") || user.role === "admin";
    navigate(isAdmin ? "/admin" : "/", { replace: true });
    return null;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
    } catch (err) {
      let msg = "Login failed.";
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message);
          msg = parsed.detail || err.message;
        } catch {
          msg = err.message;
        }
      }
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "var(--clay-base)",
        padding: "1.5rem",
      }}
    >
      <div
        className="clay-card"
        style={{
          width: "100%",
          maxWidth: 420,
          padding: "2.5rem 2.25rem",
          background: "var(--clay-surface)",
          borderRadius: 28,
        }}
      >
        <p
          className="font-display"
          style={{
            color: "var(--signal-blue)",
            letterSpacing: "0.15em",
            fontSize: 12,
            fontWeight: 700,
            textAlign: "center",
            margin: "0 0 0.25rem",
          }}
        >
          POC1 STREAMING
        </p>
        <h1
          style={{
            textAlign: "center",
            margin: "0.25rem 0 0.5rem",
            fontSize: "1.8rem",
            fontWeight: 700,
            color: "var(--ink)",
          }}
        >
          Sign In
        </h1>
        <p
          style={{
            textAlign: "center",
            color: "var(--ink-muted)",
            fontSize: 14,
            marginTop: 0,
            marginBottom: "1.75rem",
          }}
        >
          Enter your credentials to continue
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div>
            <label
              htmlFor="login-username"
              style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink-muted)", marginBottom: "0.4rem" }}
            >
              Username or Employee ID
            </label>
            <input
              id="login-username"
              type="text"
              placeholder="e.g. admin or EMP001"
              autoComplete="username"
              autoFocus
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={busy}
              style={{ width: "100%" }}
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink-muted)", marginBottom: "0.4rem" }}
            >
              Password
            </label>
            <div style={{ position: "relative" }}>
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
                style={{ width: "100%", paddingRight: "4rem" }}
              />
              <button
                type="button"
                className="btn secondary"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: "absolute",
                  right: 6,
                  top: "50%",
                  transform: "translateY(-50%)",
                  padding: "0.25rem 0.6rem",
                  fontSize: 11,
                  borderRadius: 12,
                }}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          {error && (
            <div
              style={{
                color: "var(--alert-coral)",
                fontSize: 13,
                padding: "0.75rem 1rem",
                borderRadius: 16,
                background: "var(--clay-surface-sunken)",
                boxShadow: "var(--shadow-clay-sunken)",
                borderLeft: "4px solid var(--alert-coral)",
              }}
            >
              {error}
            </div>
          )}

          <button
            className="btn"
            type="submit"
            disabled={busy || !username.trim() || !password}
            style={{
              width: "100%",
              padding: "0.85rem",
              fontSize: 15,
              fontWeight: 700,
              marginTop: "0.5rem",
              background: "var(--signal-blue)",
            }}
          >
            {busy ? "Signing in…" : "Sign In"}
          </button>
        </form>

        <p
          style={{
            textAlign: "center",
            fontSize: 12,
            color: "var(--ink-muted)",
            marginTop: "1.75rem",
            marginBottom: 0,
          }}
        >
          Accounts are managed by administrators
        </p>
      </div>
    </main>
  );
}
