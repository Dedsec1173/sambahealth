import { FormEvent, useEffect, useMemo, useState } from "react";
import { events as demoEvents, patient as demoPatient } from "../data/demo";
import {
  api,
  type AppointmentRequest,
  type CarePatient,
  type DoctorAvailability,
} from "../api";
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
    const status = String(data.appointment?.status || "none").toLowerCase();
    const blank =
      !data.appointment?.when ||
      status === "none" ||
      status === "declined" ||
      String(data.appointment?.reason || "")
        .toLowerCase()
        .includes("no appointment");
    if (blank) {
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
    Promise.all([refreshRoster(), refreshAppointments()]).catch((err) => {
      setError(err instanceof Error ? err.message : "Could not load care roster.");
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
            Patients request visits from your open slots. You validate each request before it is confirmed.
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
          <span>Pending requests</span>
          <strong>{pendingRequests.length}</strong>
        </article>
        <article>
          <span>Confirmed visits</span>
          <strong>{upcomingConfirmed.length}</strong>
        </article>
      </div>

      <section className="card glassCard">
        <div className="cardHead">
          <div>
            <p className="kicker">Visit validation</p>
            <h3>Pending appointment requests</h3>
          </div>
        </div>
        <p className="muted">
          Approve only when the slot still fits your availability. Declined requests free the slot for other patients.
        </p>
        {pendingRequests.length === 0 ? (
          <p className="chip chipSoft">No pending requests right now.</p>
        ) : (
          <div className="requestList">
            {pendingRequests.map((item) => (
              <article className="requestRow" key={item.id}>
                <div>
                  <strong>{item.patientName}</strong>
                  <p className="muted">{formatWhen(item.when)}</p>
                  <p>{item.reason}</p>
                  <p className="muted">
                    {item.facility}
                    {item.patientSambaId ? ` · ${item.patientSambaId}` : ""}
                  </p>
                </div>
                <div className="requestActions">
                  <button
                    className="btn btnPrimary"
                    type="button"
                    disabled={decideBusy === item.id}
                    onClick={() => decideRequest(item.id, "approve")}
                  >
                    {decideBusy === item.id ? "Saving…" : "Approve"}
                  </button>
                  <button
                    className="btn btnGhost"
                    type="button"
                    disabled={decideBusy === item.id}
                    onClick={() => decideRequest(item.id, "decline")}
                  >
                    Decline
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="cardHead">
          <div>
            <p className="kicker">Your calendar</p>
            <h3>Weekly availability</h3>
          </div>
        </div>
        <p className="muted">
          Patients can only request open slots inside these windows. Updates apply to new requests immediately.
        </p>
        <form className="availabilityForm" onSubmit={saveAvailability}>
          <label>
            Slot length (minutes)
            <input
              className="field"
              type="number"
              min={15}
              step={5}
              value={availability.slotMinutes}
              onChange={(e) =>
                setAvailability((current) => ({
                  ...current,
                  slotMinutes: Number(e.target.value) || 30,
                }))
              }
            />
          </label>
          <div className="windowList">
            {availability.weekly.map((window, index) => (
              <div className="windowRow" key={`${window.day}-${window.start}-${index}`}>
                <label>
                  Day
                  <select
                    className="field"
                    value={window.day}
                    onChange={(e) => updateWindow(index, { day: Number(e.target.value) })}
                  >
                    {DAY_LABELS.map((label, day) => (
                      <option key={label} value={day}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Start
                  <input
                    className="field"
                    type="time"
                    value={window.start}
                    onChange={(e) => updateWindow(index, { start: e.target.value })}
                  />
                </label>
                <label>
                  End
                  <input
                    className="field"
                    type="time"
                    value={window.end}
                    onChange={(e) => updateWindow(index, { end: e.target.value })}
                  />
                </label>
                <button
                  className="btn btnGhost"
                  type="button"
                  onClick={() => removeWindow(index)}
                  disabled={availability.weekly.length <= 1}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <div className="availabilityActions">
            <button className="btn btnGhost" type="button" onClick={addWindow}>
              Add window
            </button>
            <button className="btn btnPrimary" type="submit" disabled={availBusy}>
              {availBusy ? "Saving…" : "Save availability"}
            </button>
          </div>
        </form>
        {availMessage ? <p className="chip chipInfo">{availMessage}</p> : null}
      </section>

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
                {patient.birthDate ? ` · Born ${String(patient.birthDate).slice(0, 10)}` : ""}
              </p>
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
          <p className="kicker">
            {appointment.status === "pending"
              ? "Pending validation"
              : appointment.status === "approved"
                ? "Confirmed visit"
                : "Next appointment"}
          </p>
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
