import { useEffect, useMemo, useState } from "react";
import { events as demoEvents, patient as demoPatient } from "../data/demo";
import { api } from "../api";
import { useAuth } from "../auth";

type RecordItem = (typeof demoEvents)[number];
type ListedPatient = {
  sambaId: string;
  fullName: string;
  phone: string;
};

export function DoctorHome() {
  const { user } = useAuth();
  const [note, setNote] = useState("");
  const [savedHash, setSavedHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<RecordItem[]>([]);
  const [patient, setPatient] = useState(demoPatient);
  const [patients, setPatients] = useState<ListedPatient[]>([]);
  const [selectedPhone, setSelectedPhone] = useState("");
  const [appointment, setAppointment] = useState({
    when: "Not scheduled",
    reason: "No appointment",
    facility: "",
  });

  const initials = useMemo(() => {
    return patient.fullName
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("");
  }, [patient.fullName]);

  async function loadPatient(phone: string) {
    if (!phone) return;
    const data = await api.patientByPhone(phone);
    setPatient(data.patient);
    setHistory(data.records || []);
    setSelectedPhone(phone);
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
    api
      .ops()
      .then(async (data) => {
        const list = (data.patients || []) as ListedPatient[];
        setPatients(list);
        if (list[0]?.phone) {
          await loadPatient(list[0].phone);
        } else {
          setHistory([]);
          setPatient(demoPatient);
        }
      })
      .catch(() => {
        setHistory(demoEvents);
      });
  }, []);

  async function saveNote() {
    if (!note.trim()) return;
    if (!selectedPhone) {
      setError("Select a registered patient first.");
      return;
    }
    try {
      const event = await api.addVisit(
        note.trim(),
        user?.name || "Clinician",
        user?.facility || "",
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
    <div className="grid">
      <div>
        <p className="kicker">Clinic workspace</p>
        <h1 className="pageTitle">Doctor portal</h1>
        <p className="muted">
          Open a patient wallet registered on Samba Health, review history, and
          post a visit note with an integrity hash.
        </p>
      </div>
      <section className="card">
        <label className="kicker" htmlFor="patient-select">
          Registered patients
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
          {patients.length === 0 ? (
            <option value="">No wallets yet. Ask the patient to register.</option>
          ) : (
            patients.map((item) => (
              <option key={item.sambaId} value={item.phone}>
                {item.fullName} · {item.phone}
              </option>
            ))
          )}
        </select>
      </section>
      <div className="grid grid2">
        <section className="card">
          <div className="heroPatient">
            <div className="avatar">{initials || "SH"}</div>
            <div>
              <h2 style={{ margin: 0 }}>{patient.fullName}</h2>
              <p className="muted">{patient.sambaId}</p>
              <p>
                {patient.city} · Blood group {patient.bloodType}
                {patient.birthDate ? ` · Born ${String(patient.birthDate).slice(0, 10)}` : ""}
              </p>
              {patient.sex ? (
                <p className="muted">Sex: {patient.sex}</p>
              ) : null}
              {patient.emergencyContactName ? (
                <p className="muted">
                  Emergency: {patient.emergencyContactName}
                  {patient.emergencyContactPhone
                    ? ` · ${patient.emergencyContactPhone}`
                    : ""}
                </p>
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
                <td colSpan={3}>No clinical events yet for this wallet.</td>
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
        <button
          className="btn btnPrimary btnBlock"
          type="button"
          onClick={() => {
            if (!selectedPhone) return;
            loadPatient(selectedPhone).catch(() => undefined);
          }}
        >
          Refresh record
        </button>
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
