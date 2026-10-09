import { FormEvent, useEffect, useState } from "react";
import { events, patient as demoPatient } from "../../data/demo";
import type { HealthEvent, Patient } from "../../data/demo";
import { api } from "../../shared/api";
import { ScanCode } from "../scan/ScanCode";

type RefillRequest = {
  id: string;
  patientName: string;
  patientSambaId?: string;
  medication: string;
  dose: string;
  facility?: string;
  prescribedBy?: string;
  status: string;
  requestedAt: string;
  note?: string;
};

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
  const [refills, setRefills] = useState<RefillRequest[]>([]);
  const [refillBusy, setRefillBusy] = useState<string | null>(null);

  async function loadRefills() {
    try {
      const data = await api.providerRefills("pending");
      setRefills((data.refillRequests as RefillRequest[]) || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load refill queue.");
    }
  }

  useEffect(() => {
    loadRefills().catch(() => undefined);
  }, []);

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

  async function decideRefill(id: string, action: "fulfill" | "decline") {
    setRefillBusy(id);
    setError(null);
    try {
      if (action === "fulfill") {
        await api.fulfillRefill(id);
      } else {
        await api.declineRefill(id);
      }
      await loadRefills();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update refill request.");
    } finally {
      setRefillBusy(null);
    }
  }

  return (
    <div className="grid">
      <div>
        <p className="kicker">Pharmacy</p>
        <h1 className="pageTitle">Prescription and refill desk</h1>
        <p className="muted">
          Open a consent-backed prescription at the counter, and fulfill patient
          refill requests from the Samba Health care ecosystem.
        </p>
      </div>

      <section className="card">
        <p className="kicker">Refill queue</p>
        <h3>Pending medication renewals</h3>
        {refills.length === 0 ? (
          <p className="muted">No pending refill requests.</p>
        ) : (
          <div className="requestList">
            {refills.map((item) => (
              <article className="requestRow" key={item.id}>
                <div>
                  <strong>{item.medication}</strong>
                  <p className="muted">
                    {item.patientName}
                    {item.patientSambaId ? ` · ${item.patientSambaId}` : ""}
                  </p>
                  <p>{item.dose || "Dose as prescribed"}</p>
                  <p className="muted">
                    {item.prescribedBy || "Prescriber"} · {item.facility || "Clinic"}
                  </p>
                </div>
                <div className="requestActions">
                  <button
                    className="btn btnPrimary"
                    type="button"
                    disabled={refillBusy === item.id}
                    onClick={() => decideRefill(item.id, "fulfill")}
                  >
                    {refillBusy === item.id ? "Saving…" : "Fulfill"}
                  </button>
                  <button
                    className="btn btnGhost"
                    type="button"
                    disabled={refillBusy === item.id}
                    onClick={() => decideRefill(item.id, "decline")}
                  >
                    Decline
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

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
