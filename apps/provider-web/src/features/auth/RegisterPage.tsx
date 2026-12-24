import { FormEvent, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Logo } from "../../brand/Logo";
import { useAuth } from "../../shared/auth";

const specialties = [
  "General practice",
  "Internal medicine",
  "Cardiology",
  "Pediatrics",
  "Obstetrics & gynecology",
  "Emergency medicine",
  "Family medicine",
  "Other",
];

function suggestUsername(fullName: string) {
  return fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s._-]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join(".")
    .slice(0, 32);
}

type AccountRole = "doctor" | "lab" | "pharmacist";

const roleChoices: { value: AccountRole; label: string; hint: string }[] = [
  { value: "doctor", label: "Doctor", hint: "Clinician who follows patients" },
  { value: "lab", label: "Laboratory", hint: "Takes samples and posts results" },
  { value: "pharmacist", label: "Pharmacy", hint: "Prepares refills and deliveries" },
];

const ROLE_DEFAULTS: Record<AccountRole, { title: string; specialty: string; facility: string }> = {
  doctor: { title: "Dr.", specialty: "General practice", facility: "Deido Health Centre" },
  lab: { title: "", specialty: "Medical laboratory", facility: "" },
  pharmacist: { title: "", specialty: "Community pharmacy", facility: "" },
};

export function RegisterPage() {
  const [role, setRole] = useState<AccountRole>("doctor");
  const isDoctor = role === "doctor";
  const { register } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState({
    fullName: "",
    title: "Dr.",
    username: "",
    specialty: "General practice",
    licenseNumber: "",
    facility: "",
    city: "Douala",
    phone: "",
    email: "",
    yearsExperience: "5",
    languages: "French, English",
    bio: "",
    pin: "",
    confirm: "",
  });

  const missing = useMemo(() => {
    const items: string[] = [];
    if (form.fullName.trim().length < 3) items.push("Full name");
    if (!/^[a-z0-9._-]{3,32}$/.test(form.username.trim().toLowerCase())) {
      items.push("Username");
    }
    if (form.licenseNumber.trim().length < 4) {
      items.push(isDoctor ? "License number" : "Registration number");
    }
    if (form.facility.trim().length < 2) items.push("Facility");
    if (form.city.trim().length < 2) items.push("City");
    if (form.phone.replace(/\D/g, "").length < 8) items.push("Phone");
    if (!/^\d{6}$/.test(form.pin.trim())) items.push("6-digit PIN");
    if (form.pin && form.confirm && form.pin !== form.confirm) {
      items.push("Matching PIN");
    }
    return items;
  }, [form, isDoctor]);

  function setField(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function chooseRole(next: AccountRole) {
    setRole(next);
    setError(null);
    setForm((current) => ({
      ...current,
      title: ROLE_DEFAULTS[next].title,
      specialty: ROLE_DEFAULTS[next].specialty,
      facility:
        current.facility && current.facility !== ROLE_DEFAULTS[role].facility
          ? current.facility
          : ROLE_DEFAULTS[next].facility,
    }));
  }

  function scrollToField(name: string) {
    const root = formRef.current;
    if (!root) return;
    const el = root.querySelector(`[name="${name}"]`) as HTMLElement | null;
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus();
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (form.pin !== form.confirm) {
      setError("PIN codes do not match.");
      scrollToField("confirm");
      return;
    }
    if (missing.length > 0) {
      setError(`Still needed: ${missing.join(", ")}.`);
      if (missing.includes("Full name")) scrollToField("fullName");
      else if (missing.includes("Username")) scrollToField("username");
      else if (missing.includes("License number") || missing.includes("Registration number")) {
        scrollToField("licenseNumber");
      }
      else if (missing.includes("Facility")) scrollToField("facility");
      else if (missing.includes("City")) scrollToField("city");
      else if (missing.includes("Phone")) scrollToField("phone");
      else if (missing.includes("6-digit PIN")) scrollToField("pin");
      return;
    }

    setBusy(true);
    setError(null);
    const result = await register({
      fullName: form.fullName.trim(),
      title: isDoctor ? form.title.trim() || "Dr." : "",
      username: form.username.trim().toLowerCase(),
      specialty: form.specialty.trim() || ROLE_DEFAULTS[role].specialty,
      licenseNumber: form.licenseNumber.trim(),
      facility: form.facility.trim(),
      city: form.city.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      yearsExperience: Number(form.yearsExperience || 0),
      languages: form.languages,
      bio: form.bio.trim(),
      pin: form.pin.trim(),
      role,
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.pending) {
      setError(result.message);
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
              <p className="authAsideLabel">Clinician registry</p>
            </div>
          </div>
          <h1>Build a trusted care identity.</h1>
          <p>
            Register your license, facility and specialty. Then link patients only
            with their consent code.
          </p>
          <ul className="authPoints">
            <li>Verified clinician profile</li>
            <li>Consent-bound care relationships</li>
            <li>Visit notes with integrity hashes</li>
          </ul>
        </div>
      </aside>
      <main className="authMain">
        <form className="authCard deepCard" onSubmit={onSubmit} ref={formRef}>
          <p className="kicker">
            {isDoctor ? "Doctor onboarding" : role === "lab" ? "Laboratory onboarding" : "Pharmacy onboarding"}
          </p>
          <h2 className="pageTitle">{isDoctor ? "Create clinician profile" : "Create facility account"}</h2>
          <div className="formSection" id="accountType">
            <h3>Account type</h3>
            <div className="fieldGrid" role="radiogroup" aria-label="Account type">
              {roleChoices.map((choice) => (
                <label key={choice.value} className="radioCard">
                  <input
                    type="radio"
                    name="role"
                    value={choice.value}
                    checked={role === choice.value}
                    onChange={() => chooseRole(choice.value)}
                  />{" "}
                  <strong>{choice.label}</strong>
                  <span className="fieldHint">{choice.hint}</span>
                </label>
              ))}
            </div>
            {!isDoctor ? (
              <p className="chipSoft">
                Laboratory and pharmacy accounts are checked by the Samba Health team before
                patients can find them. You can sign in and prepare your profile meanwhile.
              </p>
            ) : null}
          </div>
          <p className="muted">
            Fill Identity, Credentials, Contact and Security. Scroll up if the
            button says fields are missing.
          </p>

          <div className="formSection" id="identity">
            <h3>Identity</h3>
            <div className="fieldGrid">
              {isDoctor ? (
              <label>
                Title
                <select
                  className="field"
                  name="title"
                  value={form.title}
                  onChange={(e) => setField("title", e.target.value)}
                >
                  <option>Dr.</option>
                  <option>Prof.</option>
                  <option>Mr.</option>
                  <option>Mrs.</option>
                  <option>Ms.</option>
                </select>
              </label>
              ) : null}
              <label>
                Full name
                <input
                  className="field"
                  name="fullName"
                  required
                  value={form.fullName}
                  onChange={(e) => {
                    const value = e.target.value;
                    setForm((current) => ({
                      ...current,
                      fullName: value,
                      username:
                        current.username &&
                        current.username !== suggestUsername(current.fullName)
                          ? current.username
                          : suggestUsername(value),
                    }));
                  }}
                  placeholder="Samuel Nkomo"
                />
              </label>
            </div>
            <label>
              Username
              <input
                className="field"
                name="username"
                required
                autoComplete="username"
                value={form.username}
                onChange={(e) => setField("username", e.target.value.toLowerCase())}
                placeholder="nkomo.samuel"
              />
              <span className="fieldHint">
                Letters, numbers, dots or underscores. No spaces or @.
              </span>
            </label>
          </div>

          <div className="formSection" id="credentials">
            <h3>Credentials</h3>
            <div className="fieldGrid">
              {isDoctor ? (
              <label>
                Specialty
                <select
                  className="field"
                  name="specialty"
                  value={form.specialty}
                  onChange={(e) => setField("specialty", e.target.value)}
                >
                  {specialties.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              ) : null}
              <label>
                {isDoctor ? "License number" : "Registration number"}
                <input
                  className="field"
                  name="licenseNumber"
                  required
                  value={form.licenseNumber}
                  onChange={(e) => setField("licenseNumber", e.target.value)}
                  placeholder={isDoctor ? "CM-MED-004821" : "CM-LAB-000123"}
                />
              </label>
            </div>
            <div className="fieldGrid">
              <label>
                Facility
                <input
                  className="field"
                  name="facility"
                  required
                  value={form.facility}
                  onChange={(e) => setField("facility", e.target.value)}
                  placeholder="Deido Health Centre"
                />
              </label>
              <label>
                City
                <input
                  className="field"
                  name="city"
                  required
                  value={form.city}
                  onChange={(e) => setField("city", e.target.value)}
                />
              </label>
            </div>
            <div className="fieldGrid">
              <label>
                Years of experience
                <input
                  className="field"
                  name="yearsExperience"
                  type="number"
                  min={0}
                  max={60}
                  value={form.yearsExperience}
                  onChange={(e) => setField("yearsExperience", e.target.value)}
                />
              </label>
              <label>
                Languages
                <input
                  className="field"
                  name="languages"
                  value={form.languages}
                  onChange={(e) => setField("languages", e.target.value)}
                  placeholder="French, English"
                />
              </label>
            </div>
          </div>

          <div className="formSection" id="contact">
            <h3>Contact</h3>
            <div className="fieldGrid">
              <label>
                Phone
                <input
                  className="field"
                  name="phone"
                  required
                  inputMode="tel"
                  value={form.phone}
                  onChange={(e) => setField("phone", e.target.value)}
                  placeholder="677000100"
                />
                <span className="fieldHint">Cameroon mobile, for example 677000100</span>
              </label>
              <label>
                Email
                <input
                  className="field"
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setField("email", e.target.value)}
                  placeholder={isDoctor ? "doctor@clinic.cm" : "facility@example.com"}
                />
              </label>
            </div>
            <label>
              Short bio
              <textarea
                className="field"
                name="bio"
                rows={3}
                value={form.bio}
                onChange={(e) => setField("bio", e.target.value)}
                placeholder="Focus areas, ward, or clinic hours"
              />
            </label>
          </div>

          <div className="formSection" id="security">
            <h3>Security</h3>
            <div className="fieldGrid">
              <label>
                6-digit PIN
                <input
                  className="field"
                  name="pin"
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={form.pin}
                  onChange={(e) => setField("pin", e.target.value)}
                />
              </label>
              <label>
                Confirm PIN
                <input
                  className="field"
                  name="confirm"
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={form.confirm}
                  onChange={(e) => setField("confirm", e.target.value)}
                />
              </label>
            </div>
          </div>

          {missing.length > 0 ? (
            <p className="chipSoft">
              Still needed before create: {missing.join(", ")}.
            </p>
          ) : (
            <p className="chipSoft ok">All required fields look ready.</p>
          )}
          {error ? <p className="chipAlert">{error}</p> : null}
          <button className="btn btnPrimary btnBlock" type="submit" disabled={busy}>
            {busy ? "Creating profile…" : isDoctor ? "Create clinician profile" : "Create facility account"}
          </button>
          <p className="authSwitch">
            Already registered? <Link to="/login">Sign in</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
