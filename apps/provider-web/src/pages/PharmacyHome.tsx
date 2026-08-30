import { FormEvent, useState } from "react";
import { events, patient as demoPatient } from "../data/demo";
import type { HealthEvent, Patient } from "../data/demo";
import { api } from "../api";
import { ScanCode } from "./ScanCode";

export function PharmacyHome() {
  const [code, setCode] = useState("SH-GRANT-DEID");
  const [ok, setOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dispensed, setDispensed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [patient, setPatient] = useState<Patient>(demoPatient);
  const [prescription, setPrescription] = useState<HealthEvent | null>(
    events.find((event) => event.kind === "prescription") ?? null,
  );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setDispensed(false);
    setBusy(true);
    try {
      const data = await api.pharmacy(code.trim().toUpperCase());
      setPatient(data.patient);
      setPrescription(data.prescription);
      setError(null);
      setOk(true);
    } catch (err) {
      setOk(false);
      setError(err instanceof Error ? err.message : "Invalid, expired, or outside pharmacy scope.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDispense() {
    setBusy(true);
    try {
      const data = await api.dispense(code.trim().toUpperCase());
      setPrescription(data.prescription);
      setDispensed(true);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log dispensing.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid">
      <div>
        <p className="kicker">Pharmacy</p>
        <h1 className="pageTitle">Prescription check</h1>
        <p className="muted">
          The patient presents a consent code or the QR from the wallet. Without
          it, the record stays closed. Dispensing is written to the access log.
        </p>
      </div>
      <form className="card" onSubmit={onSubmit}>
        <label>
          Patient access code
          <input
            className="field"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <button className="btn btnPrimary btnBlock" type="submit" disabled={busy}>
          Open prescription
        </button>
        <ScanCode onCode={setCode} />
        {error ? <p className="chipAlert">{error}</p> : null}
      </form>
      {ok && prescription ? (
        <section className="card">
          <h2>{patient.fullName}</h2>
          <p className="muted">{patient.sambaId}</p>
          <p>
            <strong>{prescription.title}</strong>
          </p>
          <p>{prescription.subtitle}</p>
          <p className="muted">{prescription.summary}</p>
          <p>
            <span className="chip chipInfo">Integrity {prescription.hash}</span>
          </p>
          <button
            className="btn btnPrimary btnBlock"
            type="button"
            onClick={confirmDispense}
            disabled={busy || dispensed}
          >
            Confirm dispensing
          </button>
          {dispensed ? (
            <p className="chip" style={{ marginTop: 12 }}>
              Dispensing logged. The patient can see this in the access journal.
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
