import { FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { events, patient as demoPatient } from "../../data/demo";
import type { HealthEvent, Patient } from "../../data/demo";
import { api } from "../../shared/api";
import { ApprovalBanner } from "../../shared/ApprovalBanner";
import { ScanCode } from "../scan/ScanCode";
import { PharmacyProfileEditor } from "./PharmacyProfileEditor";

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
  /** The pharmacy the patient chose near them (empty: no preference). */
  pharmacyId?: string | null;
  pharmacyName?: string;
  delivery?: boolean;
};

export function PharmacyHome() {
  const { t } = useTranslation();
  const [view, setView] = useState<"desk" | "profile">("desk");
  const [code, setCode] = useState("");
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
  const [confirmDeclineId, setConfirmDeclineId] = useState<string | null>(null);
  const [confirmFulfillId, setConfirmFulfillId] = useState<string | null>(null);
  const [declineReasons, setDeclineReasons] = useState<Record<string, string>>({});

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
    const reason = (declineReasons[id] || "").trim();
    if (action === "decline" && !reason) {
      setError(t("doctor.declineReasonRequired"));
      return;
    }
    setRefillBusy(id);
    setError(null);
    try {
      if (action === "fulfill") {
        await api.fulfillRefill(id);
      } else {
        await api.declineRefill(id, reason);
      }
      setDeclineReasons((current) => ({ ...current, [id]: "" }));
      setConfirmFulfillId(null);
      setConfirmDeclineId(null);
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
        <ApprovalBanner />
      </div>
      <div className="tabBar" role="tablist" aria-label={t("pharmacyDesk.tabs")}>
        <button
          type="button"
          role="tab"
          aria-selected={view === "desk"}
          className={`tabButton${view === "desk" ? " isActive" : ""}`}
          onClick={() => setView("desk")}
        >
          {t("pharmacyDesk.tabDesk")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "profile"}
          className={`tabButton${view === "profile" ? " isActive" : ""}`}
          onClick={() => setView("profile")}
        >
          {t("pharmacyDesk.tabProfile")}
        </button>
      </div>
      {view === "profile" ? <PharmacyProfileEditor /> : null}
      {view === "desk" ? (
      <>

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
                  <p>
                    {item.pharmacyId ? (
                      <span className="chip chipInfo">{t("pharmacyDesk.sentToYou")}</span>
                    ) : (
                      <span className="chip">{t("pharmacyDesk.noPreference")}</span>
                    )}
                    {item.delivery ? <span className="chip chipInfo"> {t("pharmacyDesk.deliveryRequested")}</span> : null}
                  </p>
                </div>
                <div className="requestActions">
                  {confirmFulfillId === item.id ? (
                    <>
                      <button
                        className="btn btnPrimary"
                        type="button"
                        disabled={refillBusy === item.id}
                        onClick={() => decideRefill(item.id, "fulfill")}
                      >
                        {t("common.confirmYes")}
                      </button>
                      <button
                        className="btn btnGhost"
                        type="button"
                        onClick={() => setConfirmFulfillId(null)}
                      >
                        {t("common.cancel")}
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn btnPrimary"
                      type="button"
                      disabled={refillBusy === item.id}
                      onClick={() => {
                        setConfirmDeclineId(null);
                        setConfirmFulfillId(item.id);
                      }}
                    >
                      {refillBusy === item.id ? "Saving…" : "Fulfill"}
                    </button>
                  )}
                  {confirmDeclineId === item.id ? (
                    <>
                      <input
                        className="field"
                        aria-label={t("doctor.declineReason")}
                        placeholder={t("doctor.declineReasonPlaceholder")}
                        value={declineReasons[item.id] || ""}
                        onChange={(e) =>
                          setDeclineReasons((c) => ({ ...c, [item.id]: e.target.value }))
                        }
                      />
                      <button
                        className="btn btnDanger"
                        type="button"
                        disabled={refillBusy === item.id || !(declineReasons[item.id] || "").trim()}
                        onClick={() => {
                          setConfirmDeclineId(null);
                          decideRefill(item.id, "decline");
                        }}
                      >
                        {t("common.confirmDecline")}
                      </button>
                      <button
                        className="btn btnGhost"
                        type="button"
                        onClick={() => setConfirmDeclineId(null)}
                      >
                        {t("common.cancel")}
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn btnGhost"
                      type="button"
                      disabled={refillBusy === item.id}
                      onClick={() => {
                        setConfirmFulfillId(null);
                        setConfirmDeclineId(item.id);
                      }}
                    >
                      Decline
                    </button>
                  )}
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
      </>
      ) : null}
    </div>
  );
}
