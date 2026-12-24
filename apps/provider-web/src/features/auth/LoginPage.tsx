import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Logo } from "../../brand/Logo";
import { useAuth } from "../../shared/auth";
import { LanguageSwitcher } from "../../i18n/LanguageSwitcher";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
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
              <p className="authEyebrow">{t("app.title")}</p>
              <p className="authAsideLabel">{t("login.asideLabel")}</p>
            </div>
          </div>
          <h1>{t("login.asideTitle")}</h1>
          <p>{t("login.asideBody")}</p>
        </div>
      </aside>
      <main className="authMain">
        <div className="authLangRow">
          <LanguageSwitcher />
        </div>
        <form className="authCard" onSubmit={onSubmit}>
          <p className="kicker">{t("login.kicker")}</p>
          <h2 className="pageTitle">{t("login.title")}</h2>
          <p className="muted">{t("login.hint")}</p>
          <label>
            {t("login.username")}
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
            {t("login.pin")}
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
            {busy ? t("login.submitting") : t("login.submit")}
          </button>
          <p className="authSwitch">
            {t("login.newDoctor")} <Link to="/register">{t("login.createProfile")}</Link>
          </p>
          <p className="authSwitch">
            <Link to="/lab/login">Laboratory sign in</Link> ·{" "}
            <Link to="/lab/register">Register a laboratory</Link>
          </p>
          <p className="authSwitch">
            <Link to="/pharmacy/login">Pharmacy sign in</Link> ·{" "}
            <Link to="/pharmacy/register">Register a pharmacy</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
