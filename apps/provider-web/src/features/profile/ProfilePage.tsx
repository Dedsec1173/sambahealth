import { FormEvent, useMemo, useState } from "react";
import { api } from "../../shared/api";
import { useAuth } from "../../shared/auth";
import { mediaUrl } from "../../shared/format";

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read photo."));
    reader.readAsDataURL(file);
  });
}


export function ProfilePage() {
  const { user, profile, updateProfile, refreshProfile, token } = useAuth();
  const [form, setForm] = useState({
    fullName: profile?.fullName || user?.name || "",
    title: profile?.title || "",
    specialty: profile?.specialty || "",
    facility: profile?.facility || user?.facility || "",
    city: profile?.city || "",
    phone: profile?.phone || "",
    email: profile?.email || "",
    licenseNumber: profile?.licenseNumber || "",
    yearsExperience: String(profile?.yearsExperience ?? ""),
    languages: (profile?.languages || []).join(", "),
    bio: profile?.bio || "",
  });
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [clearPhoto, setClearPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyCode, setVerifyCode] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyHint, setVerifyHint] = useState<string | null>(null);

  const emailVerified = profile?.verification?.email?.verified === true;

  const preview = useMemo(() => {
    if (photoBase64) return photoBase64;
    if (clearPhoto) return "";
    return mediaUrl(profile?.photoUrl);
  }, [photoBase64, clearPhoto, profile?.photoUrl]);

  const initials = useMemo(() => {
    return (form.fullName || "DR")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("");
  }, [form.fullName]);

  async function onPickPhoto(file: File | null) {
    if (!file) return;
    if (file.size > 900 * 1024) {
      setError("Choose a photo under 900 KB.");
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setPhotoBase64(dataUrl);
      setClearPhoto(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read photo.");
    }
  }

  // Sends a verification code to the clinician's own email address.
  async function onRequestEmailCode() {
    if (!token) {
      setVerifyError("Sign in again to verify your email.");
      return;
    }
    setVerifyBusy(true);
    setVerifyError(null);
    setVerifyHint(null);
    try {
      const data = (await api.requestVerification("email")) as {
        maskedDest?: string;
        devOtp?: string;
      };
      setVerifyOpen(true);
      setVerifyHint(
        `Code sent to ${data.maskedDest || "your email"}.` +
          (data.devOtp ? ` Dev code: ${data.devOtp}` : ""),
      );
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : "Could not send the code.");
    } finally {
      setVerifyBusy(false);
    }
  }

  // Confirms the emailed code and refreshes the badge state.
  //
  // Deliberately not a <form>: this block sits inside the profile <form>, and a
  // nested form made the button a native GET submit, which cleared the page
  // instead of confirming the code.
  async function onConfirmEmailCode() {
    if (!/^\d{6}$/.test(verifyCode.trim())) {
      setVerifyError("Enter the 6-digit code you received.");
      return;
    }
    setVerifyBusy(true);
    setVerifyError(null);
    try {
      await api.confirmVerification("email", verifyCode.trim());
      await refreshProfile();
      setVerifyOpen(false);
      setVerifyCode("");
      setVerifyHint("Email verified.");
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : "Could not verify that code.");
    } finally {
      setVerifyBusy(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setHint(null);
    const message = await updateProfile({
      ...form,
      yearsExperience: Number(form.yearsExperience || 0),
      languages: form.languages
        .split(/[,;\n]/)
        .map((item) => item.trim())
        .filter(Boolean),
      ...(photoBase64 ? { photoBase64 } : {}),
      ...(clearPhoto ? { clearPhoto: true } : {}),
    });
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    setPhotoBase64(null);
    setClearPhoto(false);
    setHint("Profile saved.");
  }

  return (
    <div className="grid workspace">
      <section className="heroBanner">
        <div>
          <p className="kicker">Your account</p>
          <h1 className="pageTitle">Edit clinician profile</h1>
          <p className="muted">
            Update your name, clinic details and profile picture. Patients see this on the public directory.
          </p>
        </div>
        <div className="doctorCard">
          {preview ? (
            <img className="avatar avatarPhoto" src={preview} alt="" />
          ) : (
            <div className="avatar avatarGold">{initials}</div>
          )}
          <div>
            <strong>
              {form.title ? `${form.title} ` : ""}
              {form.fullName || user?.name}
            </strong>
            <p className="muted">
              {form.specialty || "Clinician"} · {form.facility || user?.facility}
            </p>
          </div>
        </div>
      </section>

      <section className="card">
        <form className="linkForm" onSubmit={onSubmit}>
          <div className="span2" style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 12 }}>
            {preview ? (
              <img
                src={preview}
                alt=""
                style={{ width: 72, height: 72, borderRadius: 18, objectFit: "cover", border: "2px solid rgba(21,101,192,0.15)" }}
              />
            ) : (
              <div
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: 18,
                  background: "linear-gradient(135deg, #1565c0, #42a5f5)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontSize: 22,
                  fontWeight: 800,
                }}
              >
                {initials}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={{ fontWeight: 700, fontSize: 13, color: "#6b7c8f", margin: 0 }}>
                Profile picture
                <input
                  className="field"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void onPickPhoto(e.target.files?.[0] || null)}
                />
              </label>
              {preview ? (
                <button
                  className="btn btnGhost btnSmall"
                  type="button"
                  style={{ padding: "6px 14px", minHeight: 34 }}
                  onClick={() => {
                    setPhotoBase64(null);
                    setClearPhoto(true);
                  }}
                >
                  Remove photo
                </button>
              ) : null}
            </div>
          </div>
          <label>
            Full name
            <input
              className="field"
              value={form.fullName}
              onChange={(e) => setForm((c) => ({ ...c, fullName: e.target.value }))}
              required
            />
          </label>
          <label>
            Title
            <input
              className="field"
              value={form.title}
              onChange={(e) => setForm((c) => ({ ...c, title: e.target.value }))}
              placeholder="Dr."
            />
          </label>
          <label>
            Specialty
            <input
              className="field"
              value={form.specialty}
              onChange={(e) => setForm((c) => ({ ...c, specialty: e.target.value }))}
              required
            />
          </label>
          <label>
            License number
            <input
              className="field"
              value={form.licenseNumber}
              onChange={(e) => setForm((c) => ({ ...c, licenseNumber: e.target.value }))}
            />
          </label>
          <label>
            Facility
            <input
              className="field"
              value={form.facility}
              onChange={(e) => setForm((c) => ({ ...c, facility: e.target.value }))}
              required
            />
          </label>
          <label>
            City
            <input
              className="field"
              value={form.city}
              onChange={(e) => setForm((c) => ({ ...c, city: e.target.value }))}
              required
            />
          </label>
          <label>
            Phone
            <input
              className="field"
              value={form.phone}
              onChange={(e) => setForm((c) => ({ ...c, phone: e.target.value }))}
              required
            />
          </label>
          <label>
            Email
            <input
              className="field"
              type="email"
              value={form.email}
              onChange={(e) => setForm((c) => ({ ...c, email: e.target.value }))}
            />
            <span className={`chip ${emailVerified ? "chipVerified" : ""}`}>
              {emailVerified ? "Email verified" : "Email not verified"}
            </span>
            {!emailVerified && token ? (
              <button
                className="btn"
                type="button"
                onClick={onRequestEmailCode}
                disabled={verifyBusy}
              >
                {verifyBusy ? "Sending…" : "Verify email"}
              </button>
            ) : null}
            {!emailVerified && !token ? (
              <span className="fieldHint">Sign in with the API to verify your email.</span>
            ) : null}
            {verifyOpen ? (
              <div className="row">
                <input
                  className="field"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                />
                <button
                  className="btn btnPrimary"
                  type="button"
                  onClick={() => void onConfirmEmailCode()}
                  disabled={verifyBusy}
                >
                  {verifyBusy ? "Checking…" : "Confirm code"}
                </button>
              </div>
            ) : null}
            {verifyHint ? <span className="fieldHint">{verifyHint}</span> : null}
            {verifyError ? <span className="chipAlert">{verifyError}</span> : null}
          </label>
          <label>
            Years experience
            <input
              className="field"
              inputMode="numeric"
              value={form.yearsExperience}
              onChange={(e) => setForm((c) => ({ ...c, yearsExperience: e.target.value }))}
            />
          </label>
          <label>
            Languages
            <input
              className="field"
              value={form.languages}
              onChange={(e) => setForm((c) => ({ ...c, languages: e.target.value }))}
              placeholder="French, English"
            />
          </label>
          <label className="span2">
            Bio
            <textarea
              className="field"
              rows={4}
              value={form.bio}
              onChange={(e) => setForm((c) => ({ ...c, bio: e.target.value }))}
            />
          </label>
          {error ? <p className="chipAlert span2">{error}</p> : null}
          {hint ? <p className="chip chipInfo span2">{hint}</p> : null}
          <button className="btn btnPrimary span2" type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save profile"}
          </button>
        </form>
      </section>
    </div>
  );
}
