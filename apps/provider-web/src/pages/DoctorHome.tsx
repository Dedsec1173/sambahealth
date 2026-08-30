import { useEffect, useState } from "react";
import { events as demoEvents, patient as demoPatient } from "../data/demo";
import { api } from "../api";
import { useAuth } from "../auth";

type RecordItem = (typeof demoEvents)[number];

export function DoctorHome() {
  const { user } = useAuth();
  const [note, setNote] = useState("");
  const [savedHash, setSavedHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<RecordItem[]>(demoEvents);
  const [patient, setPatient] = useState(demoPatient);
  const [appointment, setAppointment] = useState({
    when: "26 August 2026  •  09:30",
    reason: "Blood pressure follow-up",
    facility: "",
  });

  useEffect(() => {
    api
      .wallet()
      .then((data) => {
        setPatient(data.patient);
        setHistory(data.records);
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
      })
      .catch(() => undefined);
  }, []);

  async function saveNote() {
    if (!note.trim()) return;
    try {
      const event = await api.addVisit(note.trim(), user?.name || "Clinician", user?.facility || "");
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
        <p className="kicker">Active consent</p>
        <h1 className="pageTitle">Authorised patient record</h1>
        <p className="muted">
          Access via SH-GRANT-NKOM. Data is stored off-chain. An integrity hash
          is shown on every entry.
        </p>
      </div>
      <div className="grid grid2">
        <section className="card">
          <div className="heroPatient">
            <div className="avatar">AF</div>
            <div>
              <h2 style={{ margin: 0 }}>{patient.fullName}</h2>
              <p className="muted">{patient.sambaId}</p>
              <p>
                {patient.city} • Blood group {patient.bloodType}
              </p>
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
            {history.map((event) => (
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
            ))}
          </tbody>
        </table>
          <button className="btn btnPrimary btnBlock" type="button" onClick={() => {
            api.wallet().then((data) => {
              setPatient(data.patient);
              setHistory(data.records);
            }).catch(() => undefined);
          }}>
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
