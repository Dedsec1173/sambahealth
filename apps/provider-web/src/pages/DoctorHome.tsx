import { FormEvent, useEffect, useMemo, useState } from "react";
import { events as demoEvents, patient as demoPatient } from "../data/demo";
import { api, type CarePatient } from "../api";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth";

type RecordItem = (typeof demoEvents)[number];

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const defaultAvailability = (): DoctorAvailability => ({
  slotMinutes: 30,
  weekly: [
    { day: 1, start: "09:00", end: "12:00" },
    { day: 1, start: "14:00", end: "17:00" },
    { day: 2, start: "09:00", end: "12:00" },
    { day: 2, start: "14:00", end: "17:00" },
    { day: 3, start: "09:00", end: "12:00" },
    { day: 3, start: "14:00", end: "17:00" },
    { day: 4, start: "09:00", end: "12:00" },
    { day: 4, start: "14:00", end: "17:00" },
    { day: 5, start: "09:00", end: "12:00" },
  ],
});

function formatWhen(value?: string) {
  if (!value) return "Not scheduled";
  const stamp = new Date(value);
  if (Number.isNaN(stamp.getTime())) return value;
  return stamp.toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DoctorHome() {
  const { user, profile } = useAuth();
  const { t, i18n } = useTranslation();
  const [note, setNote] = useState("");
  const [rxForm, setRxForm] = useState({
    medication: "",
    dose: "",
    duration: "30 days",
    instructions: "",
  });
  const [rxBusy, setRxBusy] = useState(false);
  const [rxMessage, setRxMessage] = useState<string | null>(null);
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
    status: "none",
  });
  const [requests, setRequests] = useState<AppointmentRequest[]>([]);
  const [availability, setAvailability] = useState<DoctorAvailability>(defaultAvailability);
  const [availBusy, setAvailBusy] = useState(false);
  const [availMessage, setAvailMessage] = useState<string | null>(null);
  const [decideBusy, setDecideBusy] = useState<string | null>(null);
  const [linkForm, setLinkForm] = useState({
    patientPhone: "",
    shareCode: "",
    relationship: "attending",
    notes: "",
  });
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkMessage, setLinkMessage] = useState<string | null>(null);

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

  const pendingRequests = useMemo(
    () => requests.filter((item) => item.status === "pending"),
    [requests],
  );
  const upcomingConfirmed = useMemo(
    () =>
      requests.filter(
        (item) =>
          item.status === "approved" && new Date(item.when).getTime() >= Date.now() - 60 * 60 * 1000,
      ),
    [requests],
  );

  async function refreshAppointments() {
    const data = await api.providerAppointments();
    setRequests((data.appointments || []) as AppointmentRequest[]);
    if (data.availability) {
      setAvailability(data.availability as DoctorAvailability);
    }
  }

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
      setAppointment({
        when: "Not scheduled",
        reason: "No appointment",
        facility: "",
        status: "none",
      });
    }
  }

  async function loadPatient(phone: string, list = roster) {
    if (!phone) return;
    const data = await api.patientByPhone(phone);
    setPatient(data.patient);
    setHistory(data.records || []);
    setSelectedPhone(phone);
    setSelectedLink(list.find((item) => item.patientPhone === phone) || null);
    if (data.appointment?.when) {
      const stamp = new Date(data.appointment.when);
      const when = stamp.toLocaleString(i18n.language?.startsWith("fr") ? "fr-FR" : "en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
      setAppointment({
        when: "Not scheduled",
        reason: "No appointment",
        facility: "",
        status: "none",
      });
      return;
    }
    setAppointment({
      when: formatWhen(data.appointment.when),
      reason: data.appointment.reason || "Follow-up",
      facility: data.appointment.facility || "",
      status,
    });
  }

  useEffect(() => {
    refreshRoster().catch((err) => {
      setError(err instanceof Error ? err.message : t("doctor.loadRosterError"));
    });
  }, []);

  async function decideRequest(id: string, action: "approve" | "decline") {
    setDecideBusy(id);
    setError(null);
    try {
      if (action === "approve") {
        await api.approveAppointment(id);
      } else {
        await api.declineAppointment(id);
      }
      await refreshAppointments();
      if (selectedPhone) {
        await loadPatient(selectedPhone);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update appointment.");
    } finally {
      setDecideBusy(null);
    }
  }

  async function saveAvailability(event: FormEvent) {
    event.preventDefault();
    setAvailBusy(true);
    setAvailMessage(null);
    setError(null);
    try {
      const data = await api.saveAvailability(availability);
      setAvailability((data.availability as DoctorAvailability) || availability);
      setAvailMessage("Availability saved. Patients only see open slots inside these hours.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save availability.");
    } finally {
      setAvailBusy(false);
    }
  }

  function updateWindow(index: number, patch: Partial<{ day: number; start: string; end: string }>) {
    setAvailability((current) => ({
      ...current,
      weekly: current.weekly.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  }

  function addWindow() {
    setAvailability((current) => ({
      ...current,
      weekly: [...current.weekly, { day: 1, start: "09:00", end: "12:00" }],
    }));
  }

  function removeWindow(index: number) {
    setAvailability((current) => ({
      ...current,
      weekly: current.weekly.filter((_, i) => i !== index),
    }));
  }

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
      setLinkMessage(t("doctor.relationshipOpened"));
      setLinkForm((current) => ({ ...current, shareCode: "", notes: "" }));
      await refreshRoster(linkForm.patientPhone.replace(/\D/g, ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.linkError"));
    } finally {
      setLinkBusy(false);
    }
  }

  async function endLink() {
    if (!selectedLink) return;
    try {
      await api.endCareLink(selectedLink.linkId);
      setLinkMessage(t("doctor.relationshipEnded"));
      await refreshRoster();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.endError"));
    }
  }

  async function saveNote() {
    if (!note.trim()) return;
    if (!selectedPhone) {
      setError(t("doctor.selectPatientFirst"));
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
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    }
  }

  async function savePrescription() {
    if (!selectedPhone) {
      setError(t("doctor.selectPatientFirst"));
      return;
    }
    if (!rxForm.medication.trim()) {
      setError("Enter the medication name.");
      return;
    }
    setRxBusy(true);
    setRxMessage(null);
    setError(null);
    try {
      const data = await api.addPrescription({
        phone: selectedPhone,
        medication: rxForm.medication.trim(),
        dose: rxForm.dose.trim(),
        duration: rxForm.duration.trim(),
        instructions: rxForm.instructions.trim(),
        facility: profile?.facility || user?.facility || "",
        actor: profile?.fullName || user?.name || "Clinician",
      });
      const event = data.prescription || data;
      setHistory((current) => [event, ...current]);
      setSavedHash(event.hash || null);
      setRxForm({ medication: "", dose: "", duration: "30 days", instructions: "" });
      setRxMessage(`${event.title} added to the patient medication list.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setRxBusy(false);
    }
  }

  return (
    <div className="grid workspace">
      <section className="heroBanner">
        <div>
          <p className="kicker">{t("doctor.workspaceKicker")}</p>
          <h1 className="pageTitle">{t("doctor.workspaceTitle")}</h1>
          <p className="muted">{t("doctor.workspaceIntro")}</p>
        </div>
        <div className="doctorCard">
          <div className="avatar avatarGold">{doctorInitials}</div>
          <div>
            <strong>
              {profile?.title ? `${profile.title} ` : ""}
              {profile?.fullName || user?.name}
            </strong>
            <p className="muted">
              {profile?.specialty || t("roles.doctor")} · {profile?.facility || user?.facility}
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
          <span>{t("doctor.linkedPatients")}</span>
          <strong>{roster.length}</strong>
        </article>
        <article>
          <span>{t("doctor.activeChart")}</span>
          <strong>{selectedPhone ? "1" : "0"}</strong>
        </article>
        <article>
          <span>{t("doctor.experience")}</span>
          <strong>{profile?.yearsExperience != null ? t("doctor.years", { count: profile.yearsExperience }) : "—"}</strong>
        </article>
      </div>

      <section className="card glassCard">
        <div className="cardHead">
          <div>
            <p className="kicker">{t("doctor.careKicker")}</p>
            <h3>{t("doctor.careTitle")}</h3>
          </div>
        </div>
        <p className="muted">{t("doctor.careHint")}</p>
        <form className="linkForm" onSubmit={onLinkPatient}>
          <label className="span2">
            {t("doctor.shareCode")}
            <input
              className="field"
              required
              value={linkForm.shareCode}
              onChange={(e) => setLinkForm((c) => ({ ...c, shareCode: e.target.value }))}
              placeholder="SH-MYDO-A1B2"
            />
          </label>
          <label>
            {t("doctor.patientPhone")}
            <input
              className="field"
              value={linkForm.patientPhone}
              onChange={(e) => setLinkForm((c) => ({ ...c, patientPhone: e.target.value }))}
              placeholder="699342134"
            />
          </label>
          <label>
            {t("doctor.relationship")}
            <select
              className="field"
              value={linkForm.relationship}
              onChange={(e) => setLinkForm((c) => ({ ...c, relationship: e.target.value }))}
            >
              <option value="attending">{t("doctor.attending")}</option>
              <option value="consultant">{t("doctor.consultant")}</option>
              <option value="followup">{t("doctor.followup")}</option>
              <option value="referring">{t("doctor.referring")}</option>
            </select>
          </label>
          <label className="span2">
            {t("doctor.clinicalNote")}
            <input
              className="field"
              value={linkForm.notes}
              onChange={(e) => setLinkForm((c) => ({ ...c, notes: e.target.value }))}
              placeholder="Hypertension follow-up panel"
            />
          </label>
          <button className="btn btnPrimary span2" type="submit" disabled={linkBusy}>
            {linkBusy ? t("doctor.linking") : t("doctor.openRelationship")}
          </button>
        </form>
        {linkMessage ? <p className="chip chipInfo">{linkMessage}</p> : null}
      </section>

      <section className="card">
        <label className="kicker" htmlFor="patient-select">
          {t("doctor.roster")}
        </label>
        <select
          id="patient-select"
          className="field"
          value={selectedPhone}
          onChange={(e) => {
            loadPatient(e.target.value).catch((err) => {
              setError(err instanceof Error ? err.message : t("doctor.loadPatientError"));
            });
          }}
        >
          {roster.length === 0 ? (
            <option value="">{t("doctor.noLinked")}</option>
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
                {patient.city} · {t("doctor.bloodGroup", { type: patient.bloodType })}
                {patient.birthDate
                  ? ` · ${t("doctor.born", { date: String(patient.birthDate).slice(0, 10) })}`
                  : ""}
              </p>
              {selectedLink ? (
                <p className="chip">
                  {t("doctor.relationshipChip", { value: selectedLink.relationship })}
                </p>
              ) : null}
              <div>
                {patient.allergies.map((item) => (
                  <span className="chip chipAlert" key={item}>
                    {t("doctor.allergy", { item })}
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
              {t("doctor.endRelationship")}
            </button>
          ) : null}
        </section>
        <section className="card rdvCard">
          <p className="kicker">{t("doctor.nextAppointment")}</p>
          <p>
            <strong>{appointment.when}</strong>
          </p>
          <p className="muted">{appointment.facility || user?.facility}</p>
          <p>{appointment.reason}</p>
          {appointment.status === "pending" ? (
            <p className="chip chipSoft">Waiting for your approval</p>
          ) : null}
          {appointment.status === "approved" ? (
            <p className="chip chipSoft ok">Validated by you</p>
          ) : null}
        </section>
      </div>

      <section className="card">
        <h3>{t("doctor.history")}</h3>
        <table className="table">
          <thead>
            <tr>
              <th>{t("doctor.date")}</th>
              <th>{t("doctor.event")}</th>
              <th>{t("doctor.integrity")}</th>
            </tr>
          </thead>
          <tbody>
            {history.length === 0 ? (
              <tr>
                <td colSpan={3}>{t("doctor.noEvents")}</td>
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
        <h3>{t("doctor.addVisit")}</h3>
        <textarea
          className="field"
          rows={4}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("doctor.visitPlaceholder")}
        />
        <button className="btn btnPrimary btnBlock" type="button" onClick={saveNote}>
          {t("doctor.saveSummary")}
        </button>
        {error ? <p className="chipAlert">{error}</p> : null}
        {savedHash ? (
          <p className="chip" style={{ marginTop: 12 }}>
            {t("doctor.summarySaved", { hash: savedHash })}
          </p>
        ) : null}
      </section>

      <section className="card">
        <h3>Write prescription</h3>
        <p className="muted">
          Prescriptions appear on the patient Medication list and can be refilled from the wallet.
        </p>
        <label className="fieldLabel">Medication</label>
        <input
          className="field"
          value={rxForm.medication}
          onChange={(e) => setRxForm((current) => ({ ...current, medication: e.target.value }))}
          placeholder="Amlodipine 5 mg"
        />
        <label className="fieldLabel">Dose</label>
        <input
          className="field"
          value={rxForm.dose}
          onChange={(e) => setRxForm((current) => ({ ...current, dose: e.target.value }))}
          placeholder="1 tablet in the morning"
        />
        <label className="fieldLabel">Duration</label>
        <input
          className="field"
          value={rxForm.duration}
          onChange={(e) => setRxForm((current) => ({ ...current, duration: e.target.value }))}
          placeholder="30 days"
        />
        <label className="fieldLabel">Instructions</label>
        <textarea
          className="field"
          rows={3}
          value={rxForm.instructions}
          onChange={(e) =>
            setRxForm((current) => ({ ...current, instructions: e.target.value }))
          }
          placeholder="Take every morning with or without food."
        />
        <button
          className="btn btnPrimary btnBlock"
          type="button"
          disabled={rxBusy}
          onClick={savePrescription}
        >
          {rxBusy ? "Saving…" : "Save prescription to patient wallet"}
        </button>
        {rxMessage ? <p className="chip" style={{ marginTop: 12 }}>{rxMessage}</p> : null}
      </section>
    </div>
  );
}
