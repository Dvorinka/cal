import { CalendarDays } from "lucide-react";
import { useEffect, useState } from "react";
import type { AuthConfig } from "@cal/api-client";
import { usePlanner } from "../stores/planner";

type Mode = "login" | "register";

export function AuthPanel() {
  const login = usePlanner((state) => state.login);
  const register = usePlanner((state) => state.register);
  const api = usePlanner((state) => state.api);
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [authCfg, setAuthCfg] = useState<AuthConfig>();

  // First-run bootstrap: an instance with zero users opens on the register
  // form (that account becomes admin). When the admin closes registration
  // the sign-up link is hidden; the server still enforces it either way.
  useEffect(() => {
    let live = true;
    api.authConfig()
      .then((cfg) => {
        if (!live) return;
        setAuthCfg(cfg);
        if (!cfg.hasUsers) setMode((m) => (m === "login" ? "register" : m));
      })
      .catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signupHidden = !!authCfg && authCfg.hasUsers && !authCfg.registrationOpen;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") await login(email, password);
      else await register(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  }

  const title = mode === "login" ? "Sign in to Cal" : "Create your account";

  return (
    <main className="auth-shell">
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-head">
          <div className="mark">
            <CalendarDays size={21} strokeWidth={2.2} />
          </div>
          <h1 id="auth-title">{title}</h1>
          <p>
            {mode === "register" && authCfg && !authCfg.hasUsers
              ? "The first account becomes the administrator."
              : "Your self-hosted planner. Tasks, notes, links and holidays in one quiet calendar."}
          </p>
        </div>
        <form onSubmit={submit} className="auth-form">
          <label className="field">
            <span>Email</span>
            <input
              className="input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              className="input"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error && <p className="auth-error">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy} style={{ minHeight: 36 }}>
            {mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
        <p className="auth-swap">
          {mode === "login" ? "New here? " : "Already have an account? "}
          {(!signupHidden || mode === "register") && (
            <button type="button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          )}
          {signupHidden && mode === "login" && <span>Sign-up is closed on this server</span>}
        </p>
      </section>
    </main>
  );
}
