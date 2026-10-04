import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Logo } from "../brand/Logo";
import { useAuth } from "../auth";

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

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  function setField(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (form.pin !== form.confirm) {
      setError("PIN codes do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    const message = await register({
      fullName: form.fullName.trim(),
      title: form.title.trim(),
      username: form.username.trim().toLowerCase(),
      specialty: form.specialty.trim(),
      licenseNumber: form.licenseNumber.trim(),
      facility: form.facility.trim(),
      city: form.city.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      yearsExperience: Number(form.yearsExperience || 0),
      languages: form.languages,
      bio: form.bio.trim(),
      pin: form.pin.trim(),
      role: "doctor",
    });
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
        <form className="authCard deepCard" onSubmit={onSubmit}>
          <p className="kicker">Doctor onboarding</p>
          <h2 className="pageTitle">Create clinician profile</h2>
          <p className="muted">
            Deep profile for hospital use. Patients grant Access before you can open their wallet.
          </p>

          <div className="formSection">
            <h3>Identity</h3>
            <div className="fieldGrid">
              <label>
                Title
                <select
                  className="field"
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
              <label>
                Full name
                <input
                  className="field"
                  required
                  value={form.fullName}
                  onChange={(e) => setField("fullName", e.target.value)}
                  placeholder="Samuel Nkomo"
                />
              </label>
            </div>
            <label>
              Username
              <input
                className="field"
                required
                autoComplete="username"
                value={form.username}
                onChange={(e) => setField("username", e.target.value)}
                placeholder="nkomo.samuel"
              />
            </label>
          </div>

          <div className="formSection">
            <h3>Credentials</h3>
            <div className="fieldGrid">
              <label>
                Specialty
                <select
                  className="field"
                  value={form.specialty}
                  onChange={(e) => setField("specialty", e.target.value)}
                >
                  {specialties.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                License number
                <input
                  className="field"
                  required
                  value={form.licenseNumber}
                  onChange={(e) => setField("licenseNumber", e.target.value)}
                  placeholder="CM-MED-004821"
                />
              </label>
            </div>
            <div className="fieldGrid">
              <label>
                Facility
                <input
                  className="field"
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
                  value={form.languages}
                  onChange={(e) => setField("languages", e.target.value)}
                  placeholder="French, English"
                />
              </label>
            </div>
          </div>

          <div className="formSection">
            <h3>Contact</h3>
            <div className="fieldGrid">
              <label>
                Phone
                <input
                  className="field"
                  required
                  inputMode="tel"
                  value={form.phone}
                  onChange={(e) => setField("phone", e.target.value)}
                  placeholder="677000100"
                />
              </label>
              <label>
                Email
                <input
                  className="field"
                  type="email"
                  value={form.email}
                  onChange={(e) => setField("email", e.target.value)}
                  placeholder="doctor@clinic.cm"
                />
              </label>
            </div>
            <label>
              Short bio
              <textarea
                className="field"
                rows={3}
                value={form.bio}
                onChange={(e) => setField("bio", e.target.value)}
                placeholder="Focus areas, ward, or clinic hours"
              />
            </label>
          </div>

          <div className="formSection">
            <h3>Security</h3>
            <div className="fieldGrid">
              <label>
                6-digit PIN
                <input
                  className="field"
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

          {error ? <p className="chipAlert">{error}</p> : null}
          <button className="btn btnPrimary btnBlock" type="submit" disabled={busy}>
            {busy ? "Creating profile…" : "Create clinician profile"}
          </button>
          <p className="authSwitch">
            Already registered? <Link to="/login">Sign in</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
