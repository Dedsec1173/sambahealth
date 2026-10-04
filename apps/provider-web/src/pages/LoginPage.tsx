import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Logo } from "../brand/Logo";
import { useAuth } from "../auth";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const message = await login(identifier, pin);
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    navigate("/");
  }

  return (
    <div className="authStage">
      <aside className="authAside">
        <div className="authAsideGlow" />
        <div className="authAsideContent">
          <div className="authBrand">
            <Logo size={72} />
            <div>
              <p className="authEyebrow">Samba Health</p>
              <p className="authAsideLabel">Provider portal</p>
            </div>
          </div>
          <h1>Care starts with a named clinician.</h1>
          <p>
            Sign in to your registered profile, then open only the patient wallets
            linked to your care relationships.
          </p>
        </div>
      </aside>
      <main className="authMain">
        <form className="authCard" onSubmit={onSubmit}>
          <p className="kicker">Clinician access</p>
          <h2 className="pageTitle">Sign in</h2>
          <p className="muted">
            Use the username from your clinician profile. Seed clinic account: nkomo / PIN 123456.
          </p>
          <label>
            Username
            <input
              className="field"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="nkomo"
              required
            />
          </label>
          <label>
            PIN
            <input
              className="field"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
            />
          </label>
          {error ? <p className="chipAlert">{error}</p> : null}
          <button className="btn btnPrimary btnBlock" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Enter clinic workspace"}
          </button>
          <p className="authSwitch">
            New doctor? <Link to="/register">Create a deep clinician profile</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
