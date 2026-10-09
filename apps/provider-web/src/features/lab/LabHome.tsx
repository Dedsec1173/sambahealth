import { FormEvent, useState } from "react";
import type { Patient } from "../../data/demo";
import { patient as demoPatient } from "../../data/demo";
import { api } from "../../shared/api";
import { useAuth } from "../../shared/auth";
import { ScanCode } from "../scan/ScanCode";

export function LabHome() {
  const { user } = useAuth();
  const [code, setCode] = useState("SH-GRANT-BONA");
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [patient, setPatient] = useState<Patient>(demoPatient);
  const [requestTitle, setRequestTitle] = useState("Renal panel follow-up");
  const [creatinine, setCreatinine] = useState("81");
  const [potassium, setPotassium] = useState("4.0");
  const [sodium, setSodium] = useState("140");
  const [savedHash, setSavedHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSavedHash(null);
    setBusy(true);
    try {
      const data = await api.lab(code.trim().toUpperCase());
      setPatient(data.patient);
      setRequestTitle(data.request?.title || "Laboratory report");
      setError(null);
      setOpened(true);
    } catch (err) {
      setOpened(false);
      setError(err instanceof Error ? err.message : "Could not check consent.");
    } finally {
      setBusy(false);
    }
  }

  async function upload() {
    setBusy(true);
    try {
      const event = await api.addLab({
        code: code.trim().toUpperCase(),
        title: requestTitle,
        subtitle: "Posted by laboratory",
        summary: `Creatinine ${creatinine} umol/L, potassium ${potassium} mmol/L, sodium ${sodium} mmol/L.`,
        facility: user?.facility,
        actor: user?.name,
        details: {
          Creatinine: `${creatinine} umol/L`,
          Potassium: `${potassium} mmol/L`,
          Sodium: `${sodium} mmol/L`,
        },
      });
      setSavedHash(event.hash);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid">
      <div>
        <p className="kicker">Laboratory</p>
        <h1 className="pageTitle">Upload results</h1>
        <p className="muted">
          A laboratory can post a result only with active consent. Ask the
          patient to show the QR or code. If it is expired, they renew it in
          the wallet.
        </p>
      </div>
      <form className="card" onSubmit={onSubmit}>
        <label>
          Access code
          <input
            className="field"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <button className="btn btnPrimary btnBlock" type="submit" disabled={busy}>
          Check consent
        </button>
        <ScanCode onCode={setCode} />
        {error ? <p className="chipAlert">{error}</p> : null}
      </form>
      {opened ? (
        <section className="card">
          <h2>{patient.fullName}</h2>
          <p className="muted">{patient.sambaId}</p>
          <p>Request: {requestTitle}</p>
          <div className="grid grid3" style={{ marginTop: 12 }}>
            <label>
              Creatinine (umol/L)
              <input
                className="field"
                value={creatinine}
                onChange={(e) => setCreatinine(e.target.value)}
              />
            </label>
            <label>
              Potassium (mmol/L)
              <input
                className="field"
                value={potassium}
                onChange={(e) => setPotassium(e.target.value)}
              />
            </label>
            <label>
              Sodium (mmol/L)
              <input
                className="field"
                value={sodium}
                onChange={(e) => setSodium(e.target.value)}
              />
            </label>
          </div>
          <button className="btn btnPrimary btnBlock" type="button" onClick={upload} disabled={busy}>
            Upload report
          </button>
          {savedHash ? (
            <p className="chip" style={{ marginTop: 12 }}>
              Result posted to the patient wallet. Integrity {savedHash}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
