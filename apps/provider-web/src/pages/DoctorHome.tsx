import { FormEvent, useEffect, useMemo, useState } from "react";
import { events as demoEvents, patient as demoPatient } from "../data/demo";
import { api, type CarePatient } from "../api";
import { useAuth } from "../auth";

type RecordItem = (typeof demoEvents)[number];

export function DoctorHome() {
  const { user, profile } = useAuth();
  const [note, setNote] = useState("");
  const [savedHash, setSavedHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<RecordItem[]>([]);
  const [patient, setPatient] = useState(demoPatient);
  const [roster, setRoster] = useState<CarePatient[]>([]);
  const [selectedPhone, setSelectedPhone] = useState("");
  const [selectedLink, setSelectedLink] = useState<CarePatient | null>(null);
  const [appointment, setAppointment] = useState({
    when: "Not scheduled",
    reason: "No appointment",
    facility: "",
  });
  const [linkForm, setLinkForm] = useState({
    patientPhone: "",
    shareCode: "",
    relationship: "attending",
    notes: "",
  });
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkMessage, setLinkMessage] = useState<string | null>(null);
  const [certForm, setCertForm] = useState({
    bloodType: "O+",
    heightCm: "",
    weightKg: "",
  });
  const [certBusy, setCertBusy] = useState(false);
  const [certMessage, setCertMessage] = useState<string | null>(null);

  const initials = useMemo(() => {
    return patient.fullName
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("");
  }, [patient.fullName]);

  const doctorInitials = useMemo(() => {
    const source = profile?.fullName || user?.name || "DR";
    return source
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("");
  }, [profile?.fullName, user?.name]);

  async function refreshRoster(preferredPhone?: string) {
    const data = await api.myPatients();
    const list = (data.patients || []) as CarePatient[];
    setRoster(list);
    const nextPhone = preferredPhone || selectedPhone || list[0]?.patientPhone || "";
    if (nextPhone) {
      await loadPatient(nextPhone, list);
    } else {
      setSelectedPhone("");
      setSelectedLink(null);
      setHistory([]);
      setPatient(demoPatient);
    }
  }

  async function loadPatient(phone: string, list = roster) {
    if (!phone) return;
    const data = await api.patientByPhone(phone);
    setPatient(data.patient);
    setHistory(data.records || []);
    setSelectedPhone(phone);
    setSelectedLink(list.find((item) => item.patientPhone === phone) || null);
    setCertForm({
      bloodType: data.patient?.bloodType || "O+",
      heightCm:
        data.patient?.heightCm == null || data.patient?.heightCm === ""
          ? ""
          : String(data.patient.heightCm),
      weightKg:
        data.patient?.weightKg == null || data.patient?.weightKg === ""
          ? ""
          : String(data.patient.weightKg),
    });
    setCertMessage(null);
    if (data.appointment?.when) {
      const stamp = new Date(data.appointment.when);
      const when = stamp.toLocaleString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
      setAppointment({
        when,
        reason: data.appointment.reason || "Follow-up",
        facility: data.appointment.facility || "",
      });
    }
  }

  useEffect(() => {
    refreshRoster().catch((err) => {
      setError(err instanceof Error ? err.message : "Could not load care roster.");
    });
  }, []);

  async function onLinkPatient(event: FormEvent) {
    event.preventDefault();
    setLinkBusy(true);
    setLinkMessage(null);
    setError(null);
    try {
      await api.linkPatient({
        patientPhone: linkForm.patientPhone,
        shareCode: linkForm.shareCode,
        relationship: linkForm.relationship,
        notes: linkForm.notes,
      });
      setLinkMessage("Care relationship opened. Patient is on your roster.");
      setLinkForm((current) => ({ ...current, shareCode: "", notes: "" }));
      await refreshRoster(linkForm.patientPhone.replace(/\D/g, ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not link patient.");
    } finally {
      setLinkBusy(false);
    }
  }

  async function endLink() {
    if (!selectedLink) return;
    try {
      await api.endCareLink(selectedLink.linkId);
      setLinkMessage("Care relationship ended.");
      await refreshRoster();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not end relationship.");
    }
  }

  function isCertified(field: "bloodType" | "heightCm" | "weightKg") {
    const stamp = patient.certifications?.[field];
    if (!stamp) return false;
    const current =
      field === "bloodType"
        ? String(patient.bloodType || "")
        : field === "heightCm"
          ? patient.heightCm == null
            ? ""
            : String(patient.heightCm)
          : patient.weightKg == null
            ? ""
            : String(patient.weightKg);
    return current !== "" && String(stamp.value) === current;
  }

  async function certifyVitals(event: FormEvent) {
    event.preventDefault();
    if (!selectedPhone) {
      setError("Select a linked patient first.");
      return;
    }
    setCertBusy(true);
    setError(null);
    setCertMessage(null);
    try {
      const data = await api.certifyVitals({
        patientPhone: selectedPhone,
        bloodType: certForm.bloodType,
        heightCm: certForm.heightCm,
        weightKg: certForm.weightKg,
      });
      setPatient(data.patient);
      setCertMessage("Sensitive fields certified with your doctor badge.");
      setCertForm({
        bloodType: data.patient?.bloodType || certForm.bloodType,
        heightCm:
          data.patient?.heightCm == null ? "" : String(data.patient.heightCm),
        weightKg:
          data.patient?.weightKg == null ? "" : String(data.patient.weightKg),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not certify vitals.");
    } finally {
      setCertBusy(false);
    }
  }

  async function saveNote() {
    if (!note.trim()) return;
    if (!selectedPhone) {
      setError("Select a linked patient first.");
      return;
    }
    try {
      const event = await api.addVisit(
        note.trim(),
        user?.name || "Clinician",
        profile?.facility || user?.facility || "",
        selectedPhone,
      );
      setHistory((current) => [event, ...current]);
      setSavedHash(event.hash);
      setNote("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach the API.");
    }
  }

  return (
    <div className="grid workspace">
      <section className="heroBanner">
        <div>
          <p className="kicker">Clinic workspace</p>
          <h1 className="pageTitle">Your care panel</h1>
          <p className="muted">
            Patients appear only after a consent-backed care relationship. No open directory of wallets.
          </p>
        </div>
        <div className="doctorCard">
          <div className="avatar avatarGold">{doctorInitials}</div>
          <div>
            <strong>
              {profile?.title ? `${profile.title} ` : ""}
              {profile?.fullName || user?.name}
            </strong>
            <p className="muted">
              {profile?.specialty || "Doctor"} · {profile?.facility || user?.facility}
            </p>
            <p className="muted">
              License {profile?.licenseNumber || "—"} · {profile?.city || "Cameroon"}
            </p>
            {profile?.bio ? <p className="doctorBio">{profile.bio}</p> : null}
          </div>
        </div>
      </section>

      <div className="statStrip">
        <article>
          <span>Linked patients</span>
          <strong>{roster.length}</strong>
        </article>
        <article>
          <span>Active chart</span>
          <strong>{selectedPhone ? "1" : "0"}</strong>
        </article>
        <article>
          <span>Experience</span>
          <strong>{profile?.yearsExperience ?? "—"} yrs</strong>
        </article>
      </div>

      <section className="card glassCard">
        <div className="cardHead">
          <div>
            <p className="kicker">Care relationship</p>
            <h3>Link a patient with consent</h3>
          </div>
        </div>
        <p className="muted">
          Ask the patient to open Access and tap Share with doctor. Paste their share code here.
          Phone is optional when the code is unique.
        </p>
        <form className="linkForm" onSubmit={onLinkPatient}>
          <label className="span2">
            Patient share code
            <input
              className="field"
              required
              value={linkForm.shareCode}
              onChange={(e) => setLinkForm((c) => ({ ...c, shareCode: e.target.value }))}
              placeholder="SH-MYDO-A1B2"
            />
          </label>
          <label>
            Patient phone (optional)
            <input
              className="field"
              value={linkForm.patientPhone}
              onChange={(e) => setLinkForm((c) => ({ ...c, patientPhone: e.target.value }))}
              placeholder="699342134"
            />
          </label>
          <label>
            Relationship
            <select
              className="field"
              value={linkForm.relationship}
              onChange={(e) => setLinkForm((c) => ({ ...c, relationship: e.target.value }))}
            >
              <option value="attending">Attending</option>
              <option value="consultant">Consultant</option>
              <option value="followup">Follow-up</option>
              <option value="referring">Referring</option>
            </select>
          </label>
          <label className="span2">
            Clinical note on the link
            <input
              className="field"
              value={linkForm.notes}
              onChange={(e) => setLinkForm((c) => ({ ...c, notes: e.target.value }))}
              placeholder="Hypertension follow-up panel"
            />
          </label>
          <button className="btn btnPrimary span2" type="submit" disabled={linkBusy}>
            {linkBusy ? "Linking…" : "Open care relationship"}
          </button>
        </form>
        {linkMessage ? <p className="chip chipInfo">{linkMessage}</p> : null}
      </section>

      <section className="card">
        <label className="kicker" htmlFor="patient-select">
          My care roster
        </label>
        <select
          id="patient-select"
          className="field"
          value={selectedPhone}
          onChange={(e) => {
            loadPatient(e.target.value).catch((err) => {
              setError(err instanceof Error ? err.message : "Could not load patient.");
            });
          }}
        >
          {roster.length === 0 ? (
            <option value="">No linked patients yet</option>
          ) : (
            roster.map((item) => (
              <option key={item.linkId} value={item.patientPhone}>
                {item.fullName} · {item.relationship} · {item.phone}
              </option>
            ))
          )}
        </select>
      </section>

      <div className="grid grid2">
        <section className="card patientPanel">
          <div className="heroPatient">
            <div className="avatar">{initials || "SH"}</div>
            <div>
              <h2 style={{ margin: 0 }}>{patient.fullName}</h2>
              <p className="muted">{patient.sambaId}</p>
              <p>
                {patient.city} · Blood group {patient.bloodType}
                {isCertified("bloodType") ? " ✓" : " (unverified)"}
                {patient.heightCm != null ? ` · ${patient.heightCm} cm` : ""}
                {isCertified("heightCm") && patient.heightCm != null ? " ✓" : ""}
                {patient.weightKg != null ? ` · ${patient.weightKg} kg` : ""}
                {isCertified("weightKg") && patient.weightKg != null ? " ✓" : ""}
                {patient.birthDate ? ` · Born ${String(patient.birthDate).slice(0, 10)}` : ""}
              </p>
              <div className="certBadges">
                <span className={isCertified("bloodType") ? "chip chipVerified" : "chip chipSoft"}>
                  Blood group {isCertified("bloodType") ? "certified" : "awaiting badge"}
                </span>
                <span className={isCertified("heightCm") ? "chip chipVerified" : "chip chipSoft"}>
                  Height {isCertified("heightCm") ? "certified" : "awaiting badge"}
                </span>
                <span className={isCertified("weightKg") ? "chip chipVerified" : "chip chipSoft"}>
                  Weight {isCertified("weightKg") ? "certified" : "awaiting badge"}
                </span>
              </div>
              {selectedLink ? (
                <p className="chip">Relationship: {selectedLink.relationship}</p>
              ) : null}
              <div>
                {patient.allergies.map((item) => (
                  <span className="chip chipAlert" key={item}>
                    Allergy: {item}
                  </span>
                ))}
                {patient.conditions.map((item) => (
                  <span className="chip" key={item}>
                    {item}
                  </span>
                ))}
              </div>
            </div>
          </div>
          {selectedLink ? (
            <button className="btn btnGhost btnBlock" type="button" onClick={endLink}>
              End care relationship
            </button>
          ) : null}
        </section>
        <section className="card rdvCard">
          <p className="kicker">Next appointment</p>
          <p>
            <strong>{appointment.when}</strong>
          </p>
          <p className="muted">{appointment.facility || user?.facility}</p>
          <p>{appointment.reason}</p>
        </section>
      </div>

      <section className="card">
        <div className="cardHead">
          <div>
            <p className="kicker">Doctor badge</p>
            <h3>Certify sensitive vitals</h3>
          </div>
        </div>
        <p className="muted">
          Blood group, height and weight stay unverified until a linked doctor certifies them.
        </p>
        <form className="linkForm" onSubmit={certifyVitals}>
          <label>
            Blood group
            <select
              className="field"
              value={certForm.bloodType}
              onChange={(e) => setCertForm((c) => ({ ...c, bloodType: e.target.value }))}
            >
              {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"].map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label>
            Height (cm)
            <input
              className="field"
              inputMode="decimal"
              value={certForm.heightCm}
              onChange={(e) => setCertForm((c) => ({ ...c, heightCm: e.target.value }))}
              placeholder="165"
              required
            />
          </label>
          <label>
            Weight (kg)
            <input
              className="field"
              inputMode="decimal"
              value={certForm.weightKg}
              onChange={(e) => setCertForm((c) => ({ ...c, weightKg: e.target.value }))}
              placeholder="71"
              required
            />
          </label>
          <button className="btn btnPrimary span2" type="submit" disabled={certBusy || !selectedPhone}>
            {certBusy ? "Certifying…" : "Certify with my doctor badge"}
          </button>
        </form>
        {certMessage ? <p className="chip chipVerified">{certMessage}</p> : null}
      </section>

      <section className="card">
        <h3>History</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Event</th>
              <th>Integrity</th>
            </tr>
          </thead>
          <tbody>
            {history.length === 0 ? (
              <tr>
                <td colSpan={3}>No clinical events yet for this linked wallet.</td>
              </tr>
            ) : (
              history.map((event) => (
                <tr key={event.id}>
                  <td data-label="Date">{String(event.date).slice(0, 10)}</td>
                  <td data-label="Event">
                    <strong>{event.title}</strong>
                    <div className="muted">{event.summary}</div>
                  </td>
                  <td data-label="Integrity">
                    <span className="chip chipInfo">{event.hash}</span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3>Add a visit note</h3>
        <textarea
          className="field"
          rows={4}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Visit summary, hashed on the API"
        />
        <button className="btn btnPrimary btnBlock" type="button" onClick={saveNote}>
          Save summary
        </button>
        {error ? <p className="chipAlert">{error}</p> : null}
        {savedHash ? (
          <p className="chip" style={{ marginTop: 12 }}>
            Summary saved. Integrity {savedHash}
          </p>
        ) : null}
      </section>
    </div>
  );
}
