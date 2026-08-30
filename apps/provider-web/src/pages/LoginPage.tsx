import { FormEvent, useState } from "react";
import { Logo } from "../brand/Logo";
import { useAuth } from "../auth";

const demos = [
  { id: "nkomo", label: "Doctor", name: "Nkomo" },
  { id: "deido", label: "Pharmacy", name: "Deido" },
  { id: "bonanjo", label: "Laboratory", name: "Bonanjo" },
  { id: "admin", label: "Operations", name: "Admin" },
];

export function LoginPage() {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState("nkomo");
  const [pin, setPin] = useState("123456");
  const [error, setError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(await login(identifier, pin));
    setBusy(false);
  }

  return (
    <div className="login">
      <section className="loginHero">
        <div className="loginHeroBrand">
          <Logo size={76} />
          <p className="loginEyebrow">Samba Health</p>
        </div>
        <h1>I am because we are</h1>
        <p>
          A patient record that clinicians, pharmacists and laboratories can
          open only with consent.
        </p>
      </section>
      <div className="loginPanel">
        <form className="loginCard" onSubmit={onSubmit}>
          <p className="kicker">Provider portal</p>
          <h2 className="pageTitle">Sign in</h2>
          <p className="muted">Clinic, pharmacy or lab. Demo PIN 123456.</p>
          <div className="accountsHint">
            {demos.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`accountChip${identifier === item.id ? " isOn" : ""}`}
                onClick={() => {
                  setIdentifier(item.id);
                  setPin("123456");
                  setError(null);
                }}
              >
                <strong>{item.name}</strong>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <label>
            Username
            <input
              className="field"
              autoComplete="username"
              inputMode="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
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
            />
          </label>
          {error ? <p className="chipAlert">{error}</p> : null}
          <button className="btn btnPrimary btnBlock" type="submit" disabled={busy}>
            {busy ? "Signing in" : "Enter Samba"}
          </button>
        </form>
      </div>
    </div>
  );
}
